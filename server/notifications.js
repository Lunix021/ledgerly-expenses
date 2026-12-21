import * as webpush from 'web-push';
import { createHash } from 'node:crypto';

function allowedEndpoint(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password &&
      (['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(u.hostname)
       || u.hostname.endsWith('.notify.windows.com') || u.hostname.endsWith('.push.apple.com'));
  } catch { return false; }
}

export function configureNotifications(app, store) {
  let signing;
  async function keys() {
    if (!signing) signing = await store.pushKeys(webpush.generateVAPIDKeys());
    return signing;
  }
  app.get('/api/notifications', async (req, res) => {
    const groups = await store.inbox(req.owner);
    const items = groups.flatMap(g => (g.alerts || [])
      .filter(a => a.account === req.owner)
      .map(({ account, ...item }) => ({ ...item, group: g._id, name: g.name })));
    res.json(items.sort((a, b) => b.created - a.created));
  });
  app.post('/api/notifications/read', async (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids) || ids.length > 500 || !ids.every(id => typeof id === 'string'))
      return res.status(400).json({ error: 'Choose valid notifications.' });
    await store.markRead(req.owner, ids);
    res.sendStatus(204);
  });
  app.get('/api/notifications/key', async (req, res) => {
    res.json({ publicKey: (await keys()).publicKey, enabled: Boolean(await store.hasDevice(req.sessionToken)) });
  });
  app.post('/api/notifications/device', async (req, res) => {
    const { endpoint, keys: client } = req.body || {};
    if (!allowedEndpoint(endpoint) || typeof client?.auth !== 'string' || typeof client?.p256dh !== 'string'
      || !/^[\w-]{22}$/.test(client.auth) || !/^[\w-]{87}$/.test(client.p256dh))
      return res.status(400).json({ error: 'Push is unavailable for this browser.' });
    await store.unsubscribe(req.sessionToken);
    await store.subscribe({
      _id: createHash('sha256').update(endpoint).digest('hex'),
      endpoint, keys: { auth: client.auth, p256dh: client.p256dh },
      account: req.owner, session: req.sessionToken, expires: new Date(Date.now() + 7 * 86400000)
    });
    res.sendStatus(204);
  });
  app.post('/api/notifications/disable', async (req, res) => {
    await store.unsubscribe(req.sessionToken);
    res.sendStatus(204);
  });
  return async accounts => {
    const devices = await store.devicesFor(accounts);
    if (!devices.length) return;
    const { publicKey, privateKey } = await keys();
    const vapidDetails = { publicKey, privateKey, subject: process.env.APP_ORIGIN || 'https://ledgerly-roan-chi.vercel.app' };
    for (const device of devices) {
      const user = await store.session(device.session);
      if (user?._id !== device.account) {
        await store.unsubscribe(device.session);
        continue;
      }
      try {
        await webpush.sendNotification({ endpoint: device.endpoint, keys: device.keys },
          'Group activity', { vapidDetails, TTL: 3600, timeout: 8000 });
      } catch (e) {
        if ([404, 410].includes(e.statusCode)) await store.unsubscribe(device.session);
        else console.warn('Browser notification delivery failed', e.statusCode);
      }
    }
  };
}
