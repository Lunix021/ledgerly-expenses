import { api } from './src/api.js';
import { reconcilePush, recoveryTag, scheduleRecovery, withPushLock } from './src/push.js';

async function recover(replacement) {
  const registration = self.registration;
  if (self.Notification?.permission !== 'granted') return;
  const account = await api('auth/session', { allowSignedOut: true });
  if (!account) return scheduleRecovery(registration, false);
  const request = (path, body) => api('notifications' + path, { accountId: account.id, body });
  const device = await request('/key');
  if (!device.enabled || !device.endpointId) return scheduleRecovery(registration, false);
  await reconcilePush(registration.pushManager, device, request, replacement);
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
