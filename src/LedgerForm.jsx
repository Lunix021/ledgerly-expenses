import React, { useState } from 'react';
import Dialog from './Dialog';
import { balance, split } from '../shared/ledger';
import { money, categories } from './presentation';
const formLabels = {
  friend: {
    title: 'Add a friend',
    field: 'Friend’s name',
    example: 'e.g. Priya Patel',
    submit: 'Add friend',
  },
  Expense: {
    title: 'Add an expense',
    field: 'What was it for?',
    example: 'e.g. Dinner at Social',
    submit: 'Save expense',
  },
  Payment: {
    title: 'Record a payment',
    field: 'Payment description',
    example: 'e.g. UPI repayment',
    submit: 'Save payment',
  },
};
const today = () => new Date().toLocaleDateString('en-CA');
export default function LedgerForm({ type, state, save, close, initialId }) {
  const labels = formLabels[type];
  const isFriend = type === 'friend',
    pay = type === 'Payment';
  const [name, setName] = useState('');
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState(categories[0]);
  const [ids, setIds] = useState(initialId ? [initialId] : []);
  const [include, setInclude] = useState(!pay);
  const [mode, setMode] = useState('Equal');
  const [custom, setCustom] = useState({});
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [id] = useState(() => crypto.randomUUID());
  const total = Math.round(Number(amount) * 100),
    people = [...(include && !pay ? ['me'] : []), ...ids];
  const shares =
    mode === 'Equal' || pay
      ? split(total, people)
      : Object.fromEntries(people.map((k) => [k, Math.round(Number(custom[k] || 0) * 100)]));
  const person = (k) => (k === 'me' ? 'You' : state.friends.find((f) => f.id === k)?.name);
  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!isFriend && !ids.length) {
      setError('Choose at least one friend.');
      return;
    }
    setBusy(true);
    try {
      if (isFriend) await save('friends', { name });
      else
        await save('entries', {
          id,
          title: name.trim() || (pay ? 'Repayment' : ''),
          category: pay ? 'Payment' : category,
          date,
          total,
          kind: type,
          shares,
          note,
        });
      close();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={labels.title}
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <label>
          {labels.field}
          <input
            autoFocus
            required={!pay}
            maxLength={isFriend ? 60 : 100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={labels.example}
          />
        </label>
        {!isFriend && (
          <>
            <div className="pair">
              <label>
                {pay ? 'Payment' : 'Bill total'} (₹)
                <input
                  type="number"
                  min=".01"
                  max="999999999.99"
                  step=".01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                />
              </label>
              <label>
                Date
                <input
                  required
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
            </div>
            {pay ? (
              <label>
                Received from
                <select required value={ids[0] || ''} onChange={(e) => setIds([e.target.value])}>
                  <option value="">Select a friend</option>
                  {state.friends
                    .filter((f) => balance(state, f.id) > 0)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name} · {money(balance(state, f.id))} owed
                      </option>
                    ))}
                </select>
              </label>
            ) : (
              <>
                <div className="pair">
                  <label>
                    Category
                    <select value={category} onChange={(e) => setCategory(e.target.value)}>
                      {categories.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Split method
                    <select value={mode} onChange={(e) => setMode(e.target.value)}>
                      <option>Equal</option>
                      <option>Custom amounts</option>
                    </select>
                  </label>
                </div>
                <fieldset>
                  <legend>Who shared this bill?</legend>
                  <div className="chips">
                    <button
                      type="button"
                      aria-pressed={include}
                      onClick={() => setInclude(!include)}
                    >
                      You
                    </button>
                    {state.friends.map((f) => (
                      <button
                        type="button"
                        key={f.id}
                        aria-pressed={ids.includes(f.id)}
                        onClick={() =>
                          setIds((prev) =>
                            prev.includes(f.id) ? prev.filter((k) => k !== f.id) : [...prev, f.id],
                          )
                        }
                      >
                        {f.name}
                      </button>
                    ))}
                  </div>
                </fieldset>
                {people.length > 0 && (
                  <div className="breakdown">
                    {people.map((k) => (
                      <div key={k}>
                        <span>{person(k)}</span>
                        {mode === 'Equal' ? (
                          <b>{money(shares[k] || 0)}</b>
                        ) : (
                          <input
                            aria-label={person(k) + ' share in rupees'}
                            type="number"
                            required
                            step=".01"
                            min=".01"
                            value={custom[k] || ''}
                            onChange={(e) => setCustom({ ...custom, [k]: e.target.value })}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
            <label>
              Notes (optional)
              <textarea
                maxLength={1000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add details for later"
              />
            </label>
          </>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="secondary" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? 'Saving…' : labels.submit}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
