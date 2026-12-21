self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('Ledgerly', {
    body: 'New group activity. Open your inbox to review it.',
    tag: 'ledgerly-group'
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/#notifications'));
});
