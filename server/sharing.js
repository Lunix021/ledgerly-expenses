import { createHash, randomBytes } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');
function requireValid(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
function displayName(value) {
  requireValid(typeof value === 'string' && value.trim() && value.length <= 50, 'Enter your display name.');
  return value.trim();
}

// Only the recipient's portion is visible. Keep notes and other participants private.
function statement(state, link) {
  const rows = state.entries.filter(e => e.shares[link.friend]).map(e => ({
    date: e.date, title: e.title,
    type: e.kind === 'Expense' ? 'Expense' : e.category === 'Deduction' ? 'Deduction' : 'Payment',
    amount: e.shares[link.friend] * (e.kind === 'Expense' ? 1 : -1)
  }));
  const snapshot = digest(JSON.stringify(rows));
  return {
    id: link._id, sender: link.sender, rows, snapshot,
    balance: rows.reduce((n, row) => n + row.amount, 0),
    review: snapshot === link.snapshot ? link.review : null,
    message: snapshot === link.snapshot ? link.message : ''
  };
}

export function configureSharing(app, store) {
  app.get('/api/sharing', async (req, res) => {
    const links = await store.sharesFor(req.owner);
    const incoming = [], outgoing = [];
    const ledgers = await store.statesFor([...new Set(links.map(link => link.owner))]);
    for (const link of links) {
      const state = ledgers.get(link.owner);
      const view = statement(state, link);
      if (link.owner === req.owner) {
        outgoing.push({ id: link._id, friend: link.friend, recipient: link.recipient,
          expires: link.expires, review: view.review, message: view.message });
      } else incoming.push(view);
    }
    res.json({ incoming, outgoing });
  });

  app.post('/api/sharing/invite', async (req, res) => {
    const { friend, name } = req.body || {};
    const { state } = await store.ledger(req.owner);
    requireValid(state.friends.some(f => f.id === friend), 'Choose a friend.');
    const code = randomBytes(18).toString('base64url');
    const expires = Date.now() + 86400000;
    try {
      await store.invite({ _id: digest(req.owner + ':' + friend), owner: req.owner, friend,
        sender: displayName(name), code: digest(code), expires });
    } catch (error) {
      if (error.code === 11000 || error.errcode === 1555)
        requireValid(false, 'Remove the existing invite before creating another.', 409);
      throw error;
    }
    res.status(201).json({ code, expires });
  });

  app.post('/api/sharing/join', async (req, res) => {
    const { code, name } = req.body || {};
    requireValid(typeof code === 'string' && code.length === 24, 'Enter the full invitation code.');
    const link = await store.claim(digest(code), req.owner, displayName(name));
    requireValid(link, 'This code is invalid, expired, already used or belongs to you.');
    res.sendStatus(204);
  });

  app.post('/api/sharing/revoke', async (req, res) => {
    const { id } = req.body || {};
    requireValid(typeof id === 'string', 'Choose a statement.');
    await store.revoke(id, req.owner);
    res.sendStatus(204);
  });

  app.post('/api/sharing/review', async (req, res) => {
    const { id, review, message = '', snapshot } = req.body || {};
    const link = (await store.sharesFor(req.owner)).find(l => l._id === id && l.guest === req.owner);
    requireValid(link, 'Statement unavailable.', 403);
    requireValid(['Confirmed', 'Question'].includes(review) && typeof message === 'string'
      && message.length <= 300 && (review !== 'Question' || message.trim()), 'Enter a question of up to 300 characters.');
    const { state } = await store.ledger(link.owner);
    requireValid(statement(state, link).snapshot === snapshot, 'Balance changed. Refresh and review again.', 409);
    requireValid(await store.review(id, req.owner, { review, message: review === 'Question' ? message.trim() : '', snapshot }),
      'Statement unavailable.', 403);
    res.sendStatus(204);
  });
}
