// Match the endpoint fingerprint returned by the signed-in device API.
async function endpointId(subscription) {
  const bytes = new TextEncoder().encode(subscription.endpoint);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}

export async function ensurePush(device, request) {
  await navigator.serviceWorker.register('/notifications-sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  let subscription = await pushManager.getSubscription();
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
