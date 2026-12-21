import { installedApp } from './api.js';

export const appPushScope = '/installed-push/';
// Match the endpoint fingerprint returned by the signed-in device API.
async function endpointId(subscription) {
  const bytes = new TextEncoder().encode(subscription.endpoint);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}

export const recoveryTag = 'ledgerly-push-recovery';

export function withPushLock(task) {
  return navigator.locks ? navigator.locks.request('ledgerly-push', task) : task();
}

// Periodic sync is optional. Chrome decides when an installed app is eligible.
export async function scheduleRecovery(registration, enabled) {
  const sync = registration?.periodicSync;
  if (!sync) return;
  try {
    const registered = (await sync.getTags()).includes(recoveryTag);
    if (enabled && !registered) {
      await sync.register(recoveryTag, { minInterval: 24 * 60 * 60 * 1000 });
    } else if (!enabled && registered) {
      await sync.unregister(recoveryTag);
    }
  } catch {
    // A denied or unsupported schedule must not block ordinary push.
  }
}

export async function stopRecovery() {
  if (!navigator.serviceWorker?.getRegistration) return;
  const registration = await navigator.serviceWorker.getRegistration().catch(() => null);
  await scheduleRecovery(registration, false);
}

export async function ensurePush(device, request) {
  await navigator.serviceWorker.register('/notifications-sw.js', { type: 'module', updateViaCache: 'none' });
  const registration = await navigator.serviceWorker.ready;
  const result = await reconcilePush(registration.pushManager, device, request);
  await scheduleRecovery(registration, true);
  if (installedApp) {
    try {
      const app = await navigator.serviceWorker.register('/notifications-sw.js', {
        type: 'module', scope: appPushScope, updateViaCache: 'none'
      });
      // serviceWorker.ready only covers the current page, which uses the root worker.
      if (!app.active) await waitForActivation(app.installing || app.waiting);
      return await reconcileAppPush(app.pushManager, result, request);
    } catch {
      // Some browsers support only the primary registration.
      return { ...result, backupUnavailable: true };
    }
  }
  return result;
}

function waitForActivation(worker) {
  return new Promise((resolve, reject) => {
    if (!worker) return reject(new Error('Missing push worker'));
    const timer = setTimeout(() => finish(false), 10000);
    function finish(active) {
      clearTimeout(timer);
      worker.removeEventListener('statechange', check);
      if (active) resolve();
      else reject(new Error('App push worker unavailable'));
    }
    function check() {
      if (worker.state === 'activated') finish(true);
      if (worker.state === 'redundant') finish(false);
    }
    worker.addEventListener('statechange', check);
    check();
  });
}

export async function reconcileAppPush(manager, device, request, replacement) {
  const backup = await reconcilePush(manager, {
    publicKey: device.publicKey, endpointId: device.appEndpointId, stale: device.appStale
  }, (path, body) => request(path, { ...body, backupFor: device.endpointId }), replacement);
  return { ...device, appEndpointId: backup.endpointId, appStale: false, backupUnavailable: false };
}

export async function reconcilePush(pushManager, device, request, replacement) {

  let subscription = replacement || await pushManager.getSubscription();
  if (subscription) {
    const matches = await endpointId(subscription) === device.endpointId;
    const expired = subscription.expirationTime && subscription.expirationTime <= Date.now();
    if (expired || (matches && device.stale)) {
      await subscription.unsubscribe();
      subscription = null;
    } else if (matches) return device;
  }
  subscription ||= await pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: device.publicKey
  });
  await request('/device', {
    ...subscription.toJSON(),
    replaces: device.enabled ? device.endpointId : undefined
  });
  return { ...device, enabled: true, stale: false, endpointId: await endpointId(subscription) };
}
