import { randomUUID } from 'node:crypto';
import { balance } from '../shared/ledger.js';

function check(ok, msg) {
  if (!ok) throw Object.assign(new Error(msg), { status: 400 });
}
const validText = (s, max) => typeof s === 'string' && !!s.trim() && s.trim().length <= max;

/** @param {import('../shared/ledger.js').Ledger} ledger */
export function addFriend(ledger, body) {
  const name = body?.name;
  check(validText(name, 60), 'Enter a name of up to 60 characters.');
  check(
    !ledger.friends.some((f) => f.name.toLowerCase() === name.trim().toLowerCase()),
    'This friend already exists.',
  );
  ledger.friends.push({ id: randomUUID(), name: name.trim(), color: ledger.friends.length % 6 });
}

/** @param {import('../shared/ledger.js').Ledger} ledger */
export function addEntry(ledger, body) {
  const { id, title, date, kind, category, shares, total, note = '' } = body || {};
  check(validText(id, 64), 'Invalid entry ID.');
  if (ledger.entries.some((e) => e.id === id)) return;
  check(
    validText(title, 100) &&
      validText(category, 40) &&
      typeof note === 'string' &&
      note.length <= 1000,
    'Check the description and notes.',
  );
  check(
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      !isNaN(Date.parse(date)) &&
      new Date(date).toISOString().slice(0, 10) === date,
    'Choose a valid date.',
  );
  check(['Expense', 'Payment'].includes(kind), 'Invalid entry type.');
  check(shares && typeof shares === 'object' && !Array.isArray(shares), 'Select participants.');
  const amounts = Object.entries(shares);
  check(
    amounts.some(([key]) => key !== 'me') &&
      amounts.every(
        ([key, n]) =>
          (key === 'me' || ledger.friends.some((f) => f.id === key)) &&
          Number.isSafeInteger(n) &&
          n > 0,
      ),
    'Each participant needs a positive share.',
  );
  check(
    Number.isSafeInteger(total) &&
      total <= 99999999999 &&
      amounts.reduce((a, [, n]) => a + n, 0) === total,
    'Shares must add up to the bill total.',
  );
  if (kind === 'Payment') {
    const [key, n] = amounts[0];
    check(
      amounts.length === 1 && key !== 'me' && n <= balance(ledger, key),
      'Payment exceeds the outstanding balance.',
    );
  }
  ledger.entries.unshift({
    id,
    title: title.trim(),
    date,
    kind,
    category,
    shares,
    total,
    note: note.trim(),
  });
}
