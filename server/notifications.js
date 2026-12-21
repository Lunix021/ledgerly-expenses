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

// A successful or ambiguous send must never be retried on the other endpoint.
export async function deliverOne(device, send, invalidate) {
  for (const target of [device, device.backup]) {
    if (!target || target.stale) continue;
    try {
      await send({ endpoint: target.endpoint, keys: target.keys });
      return;
    } catch (error) {
      if (![404, 410].includes(error.statusCode)) {
        console.warn('Browser notification delivery failed', error.statusCode);
        return;
      }
      await invalidate(device, target === device.backup);
    }
  }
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
    const device = await store.pushDevice(req.pushSession);
    res.json({ publicKey: (await keys()).publicKey, enabled: Boolean(device),
      endpointId: device?._id, stale: Boolean(device?.stale),
      appEndpointId: device?.backup?.id, appStale: Boolean(device?.backup?.stale) });
  });
  app.post('/api/notifications/device', async (req, res) => {
    const { endpoint, keys: client } = req.body || {};
    if (!allowedEndpoint(endpoint) || typeof client?.auth !== 'string' || typeof client?.p256dh !== 'string'
      || !/^[\w-]{22}$/.test(client.auth) || !/^[\w-]{87}$/.test(client.p256dh))
      return res.status(400).json({ error: 'Push is unavailable for this browser.' });
    const current = await store.pushDevice(req.pushSession);
    if (req.body.replaces !== undefined && current?._id !== req.body.replaces)
      return res.status(409).json({ error: 'Notification settings changed. Reopen the inbox.' });
    const id = createHash('sha256').update(endpoint).digest('hex');
    const subscription = { endpoint, keys: { auth: client.auth, p256dh: client.p256dh } };
    if (req.body.backupFor !== undefined) {
      if (req.get('x-ledgerly-client') !== 'installed' || !current ||
          current._id !== req.body.backupFor || id === current._id ||
          !await store.setBackup(req.pushSession, current._id, { id, ...subscription }))
        return res.status(409).json({ error: 'Check the browser subscription before adding a backup.' });
      return res.sendStatus(204);
    }
    await store.subscribe({
      _id: id, ...subscription,
      backup: current?.backup?.id === id ? undefined : current?.backup,
      account: req.owner, session: req.pushSession
    });
    await store.removeOtherDevices(req.pushSession, id);
    res.sendStatus(204);
  });
  app.post('/api/notifications/disable', async (req, res) => {
    await store.unsubscribe(req.pushSession);
    res.sendStatus(204);
  });
  app.post('/api/notifications/test', async (req, res) => {
    const { owner, pushSession: sessionToken } = req;
    const device = await store.pushDevice(sessionToken);
    if (!device || (device.stale && (!device.backup || device.backup.stale)))
      return res.status(409).json({ error: 'Enable alerts on this device first.' });
    const minute = Math.floor(Date.now() / 60000);
    if (await store.countAttempt('push-test:' + owner + ':' + minute, (minute + 1) * 60000) > 2)
      return res.status(429).json({ error: 'Wait a minute before testing again.' });
    setTimeout(() => deliver([owner], device._id).catch(() => console.warn('Test push failed')), 60_000).unref();
    res.status(202).json({ scheduled: true });
  });
  return deliver;
  async function deliver(accounts, testDevice) {
    const devices = await store.devicesFor(accounts);
    if (!devices.length) return;
    const { publicKey, privateKey } = await keys();
    const vapidDetails = { publicKey, privateKey, subject: process.env.APP_ORIGIN || 'https://ledgerly-roan-chi.vercel.app' };
    for (const device of devices) {
      if (testDevice && testDevice !== device._id) continue;
      const user = await store.session(device.session);
      if (user?._id !== device.account) {
        await store.unsubscribe(device.session);
        continue;
      }
      await deliverOne(device, target => webpush.sendNotification(target,
        testDevice ? 'Test' : 'Group activity', { vapidDetails, TTL: testDevice ? 120 : 3600, timeout: 8000 }),
        store.invalidate);
    }
  };
}
