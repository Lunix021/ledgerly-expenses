import test from 'node:test';
import assert from 'node:assert/strict';
import { ensurePush } from '../src/push.js';

test('repair missing, rotated and rejected subscriptions without replacing healthy ones', async t => {
  let current = null;
  let subscriptions = 0;
  const writes = [];
  const request = async (path, body) => writes.push({ path, ...body });
  const pushManager = {
    getSubscription: async () => current,
    subscribe: async () => {
      const endpoint = 'https://example.test/' + ++subscriptions;
      current = { endpoint, toJSON: () => ({ endpoint }), unsubscribe: async () => { current = null; } };
      return current;
    }
  };
  const previous = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true, value: { register: async () => {}, ready: Promise.resolve({ pushManager }) }
  });
  t.after(() => {
    if (previous) Object.defineProperty(navigator, 'serviceWorker', previous);
    else delete navigator.serviceWorker;
  });
  const device = await ensurePush({ enabled: true, endpointId: 'old' }, request);
  assert.equal(writes[0].replaces, 'old');
  await ensurePush(device, request);
  assert.equal(writes.length, 1);
  await pushManager.subscribe();
  const rotated = await ensurePush(device, request);
  assert.equal(subscriptions, 2);
  assert.equal(writes[1].replaces, device.endpointId);
  await ensurePush({ ...rotated, stale: true }, request);
  assert.equal(subscriptions, 3);
  assert.equal(writes[2].replaces, rotated.endpointId);
});

test('periodic recovery registers once, unregisters on opt-out and tolerates unavailable APIs', async () => {
  const { scheduleRecovery, recoveryTag } = await import('../src/push.js');
  const tags = new Set();
  const calls = [];
  const registration = { periodicSync: {
    getTags: async () => [...tags],
    register: async (tag, options) => { calls.push(options.minInterval); tags.add(tag); },
    unregister: async tag => tags.delete(tag)
  }};
  await scheduleRecovery(registration, true);
  await scheduleRecovery(registration, true);
  assert.deepEqual(calls, [86400000]);
  assert.ok(tags.has(recoveryTag));
  await scheduleRecovery(registration, false);
  assert.equal(tags.size, 0);
  await scheduleRecovery({}, true);
  registration.periodicSync.register = async () => { throw new Error('Not permitted'); };
  await scheduleRecovery(registration, true);
});

test('background handlers require permission, a session and an active opt-in', async t => {
  const events = {};
  const removed = [];
  const tag = 'ledgerly-push-recovery';
  let signedIn = false, enabled = false, writes = 0, calls = 0;
  globalThis.self = {
    Notification: { permission: 'denied' },
    registration: {
      periodicSync: { getTags: async () => [tag], unregister: async key => removed.push(key) },
      pushManager: { getSubscription: async () => null, subscribe: async () => {
        throw Error('Expected the browser-provided replacement');
      }}
    },
    addEventListener: (name, fn) => { events[name] = fn; }
  };
  t.after(() => { delete globalThis.self; });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++;
    if (url === '/api/auth/session') return signedIn ? Response.json({ id:'owner' }) : new Response(null,{status:401});
    assert.equal(options.headers['X-Ledgerly-Account'], 'owner');
    if (url === '/api/notifications/key') return Response.json({ enabled, endpointId: 'old' });
    assert.equal(url, '/api/notifications/device');
    assert.equal(JSON.parse(options.body).replaces, 'old');
    writes++;
    return new Response(null, {status:204});
  });
  await import('../notifications-sw.js');
  async function fire(type, extra = {}) {
    let work;
    events[type]({tag, waitUntil: p => { work = p; }, ...extra});
    await work;
  }
  await fire('periodicsync');
  self.Notification.permission = 'granted';
  await fire('periodicsync', {tag:'other'});
  assert.equal(calls,0);
  await fire('periodicsync');
  signedIn = true;
  await fire('pushsubscriptionchange');
  assert.deepEqual(removed,[tag,tag]);
  assert.equal(writes,0);
  enabled = true;
  const endpoint = 'https://example.test/replacement';
  await fire('pushsubscriptionchange',{ newSubscription: {endpoint, toJSON: () => ({endpoint})} });
  assert.equal(writes,1);
});

test('one push per device with failover only after a definitive rejection', async t => {
  const { deliverOne } = await import('../server/notifications.js');
  t.mock.method(console, 'warn', () => {});
  const device = { endpoint: 'chrome', backup: { endpoint: 'app' } };
  async function run(statusCode, target = device) {
    const sent = [], invalid = [];
    await deliverOne(target, async ({endpoint}) => {
      sent.push(endpoint);
      if (endpoint === 'chrome' && statusCode) throw { statusCode };
    }, async (_, backup) => invalid.push(backup));
    return {sent,invalid};
  }
  assert.deepEqual(await run(), {sent:['chrome'],invalid:[]});
  for (const code of [404,410])
    assert.deepEqual(await run(code), {sent:['chrome','app'],invalid:[false]});
  for (const code of [429,500,504])
    assert.deepEqual(await run(code), {sent:['chrome'],invalid:[]});
  assert.deepEqual(await run(null, {...device,stale:true}), {sent:['app'],invalid:[]});
  assert.deepEqual(await run(410, {endpoint:'chrome'}), {sent:['chrome'],invalid:[false]});
});
