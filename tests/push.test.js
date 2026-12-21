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
