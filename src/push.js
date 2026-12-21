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
  return result;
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
