import { api } from './src/api.js';
import { appPushScope, reconcileAppPush, reconcilePush, recoveryTag, scheduleRecovery, withPushLock } from './src/push.js';

async function recover(replacement) {
  const registration = self.registration;
  if (self.Notification?.permission !== 'granted') return;
  // Background work may reuse a live session but never creates an installed session.
  const backup = registration.scope && new URL(registration.scope).pathname === appPushScope;
  for (const installed of (backup ? [true] : [false, true])) {
    const account = await api('auth/session', { installed, allowSignedOut: true });
    if (!account) continue;
    const request = (path, body) => api('notifications' + path, { installed, accountId: account.id, body });
    const device = await request('/key');
    if (!device.enabled || !device.endpointId) continue;
    if (backup) await reconcileAppPush(registration.pushManager, device, request, replacement);
    else await reconcilePush(registration.pushManager, device, request, replacement);
    return;
  }
  await scheduleRecovery(registration, false);
}

self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil(withPushLock(() => recover(event.newSubscription)));
});
self.addEventListener('periodicsync', event => {
  if (event.tag === recoveryTag) event.waitUntil(withPushLock(() => recover()));
});

self.addEventListener('push', event => {
  const test = event.data?.text() === 'Test';
  event.waitUntil(self.registration.showNotification('Ledgerly', {
    body: test ? 'Test received. Background alerts are working.' : 'New group activity. Open your inbox to review it.',
    icon: '/ledgerly-192.png',
    tag: test ? 'ledgerly-test' : 'ledgerly-group'
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/#notifications'));
});
