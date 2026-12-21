import React, { useState } from 'react';
import { split } from '../shared/ledger';
import { money } from './presentation';

export default function GroupForm({ mode, group, recipient, due, save, busy }) {
  const [id] = useState(() => crypto.randomUUID());
  const [ids, setIds] = useState(() => group?.members.map(m => m.account) || []);
  const [custom, setCustom] = useState(false);
  const [amount, setAmount] = useState(recipient ? String(due / 100) : '');
  const [parts, setParts] = useState({});
  const [date, setDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const paise = value => Math.round(Number(value || 0) * 100);
  const total = paise(amount);
  const shares = custom ? Object.fromEntries(ids.map(k => [k, paise(parts[k])])) : split(total, ids);
  const remaining = total - Object.values(shares).reduce((sum, n) => sum + n, 0);
  const expense = mode === 'expense';
  const setup = mode === 'create' || mode === 'join';
  function submit(e) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    if (setup) return save(mode, { ...values, code: values.code?.trim() });
    save('record', { id, group: group.id, date, total, ...(expense ? { title: values.title, shares } : { recipient }) });
  }
  return (
    <form onSubmit={submit}>
      {setup ? <>
        {mode === 'create'
          ? <label>Group name<input name="name" required maxLength={50} placeholder="e.g. Goa trip"/></label>
          : <label>Group invitation code<input name="code" required autoComplete="off"/></label>}
        <label>Your name in this group<input required name="display" maxLength={50} placeholder="e.g. Gautam"/></label>
        <small>Members can invite others and see the full group history. Your personal ledger stays private.</small>
      </> : <>
        {expense ? <label>What did you pay for?<input name="title" required maxLength={100} placeholder="e.g. Dinner"/></label>
          : <p>Record money you already sent to <b>{group.members.find(m => m.account === recipient).name}</b>.
            They must confirm receipt. Ledgerly doesn’t transfer money.</p>}
        <div className="pair">
          <label>{expense ? 'Bill total' : 'Paid'} (₹)
            <input type="number" min=".01" step=".01" max={expense ? 999999999.99 : due / 100}
              required value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00"/>
          </label>
          <label>Date<input type="date" required value={date} onChange={e => setDate(e.target.value)}/></label>
        </div>
        {expense ? <>
          <label>Split method<select value={custom ? 'custom' : 'equal'} onChange={e => setCustom(e.target.value === 'custom')}>
            <option value="equal">Equal shares</option><option value="custom">Custom amounts</option>
          </select></label>
          <fieldset><legend>Who shared this bill?</legend>
            <div className="chips">{group.members.map(({ account, name }) =>
              <button type="button" key={account} aria-pressed={ids.includes(account)}
                onClick={() => setIds(ids.includes(account) ? ids.filter(k => k !== account) : [...ids, account])}>{name}</button>)}
            </div>
          </fieldset>
          <div className="breakdown">
            {group.members.filter(m => ids.includes(m.account)).map(({account, name}) =>
              <div key={account}><span>{name}</span>{custom ?
                <input type="number" min=".01" step=".01" required aria-label={name + ' share'} placeholder="0.00"
                  value={parts[account] || ''} onChange={e => setParts({...parts, [account]:e.target.value})}/>
                : <b>{money(shares[account])}</b>}</div>)}
            {!ids.length && <p>Select at least one member.</p>}
            {custom && <div aria-live="polite">{remaining < 0 ? 'Over by' : 'Left to assign'} <b>{money(Math.abs(remaining))}</b></div>}
          </div>
        </> : <small>Outstanding {money(due)} · After confirmation {money(due - total)}</small>}
      </>}
      <button className="primary" disabled={busy || (expense && (!ids.length || remaining !== 0 || total < ids.length))}>
        {busy ? 'Saving…' : {create:'Create group',join:'Join group',expense:'Save expense',payment:'Request confirmation'}[mode]}
      </button>
    </form>
  );
}
