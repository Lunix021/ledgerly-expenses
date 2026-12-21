import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { balances } from '../shared/groups.js';

const digest = code => createHash('sha256').update(code).digest('hex');
const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 99999999999;
const member = (group, account) => group.members.some(m => m.account === account);
function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
function label(value, max = 50) {
  check(typeof value === 'string' && value.trim() && value.length <= max, 'Check the name or description.');
  return value.trim();
}
function publicGroup({ _id, name, members, entries, version }) {
  return { id: _id, name, members, entries, version };
}

function record(group, account, body) {
  const { id, total, date, shares, recipient } = body;
  check(typeof id === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(id), 'Invalid entry ID.');
  const existing = group.entries.find(e => e.id === id);
  if (existing) {
    check(existing.payer === account, 'Entry ID in use.', 409);
    return;
  }
  check(positive(total), 'Enter a positive amount.');
  check(typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date, 'Choose a valid date.');
  const entry = { id, payer: account, total, date };
  if (recipient !== undefined) {
    check(recipient !== account && member(group, recipient), 'Select another member.');
    check(-balances(group, account)[recipient] >= total, 'Payment exceeds your balance.');
    check(!group.entries.some(e => e.payer === account && e.recipient === recipient && e.status === 'pending'),
      'A payment is already waiting for confirmation.', 409);
    group.entries.unshift({ ...entry, recipient, status: 'pending', title: 'Payment' });
  } else {
    check(shares && typeof shares === 'object' && !Array.isArray(shares), 'Choose who shared the bill.');
    const parts = Object.entries(shares);
    check(parts.every(([key, n]) => member(group, key) && positive(n)) &&
      parts.reduce((sum, [, n]) => sum + n, 0) === total, 'Use positive member shares that add up to the bill.');
    group.entries.unshift({ ...entry, shares, title: label(body.title, 100) });
  }
}

function respond(group, account, { id, status }) {
  const e = group.entries.find(row => row.id === id);
  check(e?.status === 'pending', 'Payment is no longer pending.', 409);
  check((account === e.recipient && ['confirmed', 'declined'].includes(status)) ||
    (account === e.payer && status === 'cancelled'), 'You cannot change this payment.', 403);
  if (status === 'confirmed') {
    check(balances(group, account)[e.payer] >= e.total, 'Balance changed. Decline and record the corrected amount.', 409);
  }
  e.status = status;
}

export function configureGroups(app, store) {
  app.get('/api/groups', async (req, res) => {
    const groups = await store.groupsFor(req.owner);
    res.json(groups.map(publicGroup));
  });
  app.post('/api/groups', async (req, res) => {
    const { name, display } = req.body || {};
    const group = { _id: randomUUID(), name: label(name), version: 0,
      members: [{ account: req.owner, name: label(display) }], invites: [], entries: [] };
    await store.createGroup(group);
    res.status(201).json(publicGroup(group));
  });

  app.post('/api/groups/:action', async (req, res) => {
    const { action } = req.params;
    const body = req.body || {};
    const account = req.owner;
    const joining = action === 'join';
    if (joining) check(typeof body.code === 'string' && body.code.length === 24, 'Enter the full group code.');
    else check(typeof body.group === 'string', 'Choose a group.');
    const hash = joining && digest(body.code);
    for (let attempt = 0; attempt < 8; attempt++) {
      const group = joining ? await store.groupByCode(hash) : await store.groupById(body.group);
      let code;
      if (joining) {
        check(group?.invites.some(i => i.hash === hash && i.expires > Date.now()), 'Invalid, used or expired group code.');
        check(!member(group, account), 'You are already in this group.');
        const name = label(body.display);
        check(!group.members.some(m => m.name.toLowerCase() === name.toLowerCase()), 'Choose a different display name.');
        group.members.push({ account, name });
        group.invites = group.invites.filter(i => i.hash !== hash);
      } else {
        check(group && member(group, account), 'Group unavailable.', 403);
        if (action === 'invite') {
          group.invites = group.invites.filter(i => i.expires > Date.now());
          check(group.invites.length < 50, 'This group already has 50 active invitations.');
          code = randomBytes(18).toString('base64url');
          group.invites.push({ hash: digest(code), expires: Date.now() + 86400000 });
        } else if (action === 'record') record(group, account, body);
        else if (action === 'respond') respond(group, account, body);
        else check(false, 'Unknown action.', 404);
      }
      if (await store.saveGroup(group)) {
        group.version++;
        return res.json({ ...publicGroup(group), code });
      }
    }
    res.status(409).json({ error: 'Group changed. Please try again.' });
  });
}
