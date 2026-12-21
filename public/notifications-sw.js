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
