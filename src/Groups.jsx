import React, { useEffect, useRef, useState } from 'react';
import { CirclePlus, UserPlus, KeyRound, Copy, RefreshCw, Users } from 'lucide-react';
import { balances } from '../shared/groups';
import { api } from './api';
import { money, formatDate } from './presentation';
import GroupForm from './GroupForm';
import Dialog from './Dialog';
import './groups.css';

const titles = { create:'Create group', join:'Join group', invite:'Invite a member',
  expense:'Add group expense', payment:'Settle up' };

export default function Groups({ accountId, expired, initialGroup = '' }) {
  const [groups, setGroups] = useState(null);
  const [selected, setSelected] = useState(initialGroup);
  const [mode, setMode] = useState('');
  const [recipient, setRecipient] = useState('');
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const group = groups?.find(g => g.id === selected);
  const owed = group && balances(group, accountId);
  const name = id => id === accountId ? 'You' : group.members.find(m => m.account === id)?.name;
  function fail(e) {
    if (e.status === 401) expired();
    else setError(e.message);
  }
  async function refresh() {
    const run = ++generation.current;
    try {
      const next = await api('groups', { accountId });
      if (run === generation.current) setGroups(next);
    } catch (e) {
      if (run === generation.current) fail(e);
    }
  }
  useEffect(() => {
    refresh();
    const tick = () => { if (!document.hidden) refresh(); };
    const timer = setInterval(tick, 15000);
    window.addEventListener('focus', tick);
    return () => { generation.current++; clearInterval(timer); window.removeEventListener('focus', tick); };
  }, []);
  function open(next, member = '') {
    setError('');
    setMode(next);
    setRecipient(member);
    setCopied(false);
  }
  async function save(action, body) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const path = action === 'create' ? 'groups' : 'groups/' + action;
      const {code: invite, ...updated} = await api(path, { accountId, body });
      generation.current++;
      setGroups(prev => [updated, ...(prev || []).filter(g => g.id !== updated.id)]);
      setSelected(updated.id);
      setCode(invite || '');
      open(invite ? 'invite' : '');
    } catch (e) { fail(e); refresh(); }
    finally { setBusy(false); }
  }
  const warning = error && <p role="alert" className="error">{error}</p>;
  const respond = (id, status) => save('respond', {group:group.id, id, status});
  const pending = group?.entries.filter(e => e.status === 'pending') || [];
  return (
    <section className="groups">
      <div className="shareline">
        {group ? <>
          <button className="textbtn" disabled={busy} onClick={() => { setSelected(''); setError(''); }}>← All groups</button>
          <button className="secondary" disabled={busy} onClick={() => save('invite', {group:group.id})}><UserPlus size={16}/> Invite</button>
          <button className="primary" disabled={busy || group.members.length < 2} onClick={() => open('expense')}><CirclePlus size={16}/> Add expense</button>
        </> : <>
          <button className="primary" onClick={() => open('create')}><CirclePlus size={17}/> Create group</button>
          <button className="secondary" onClick={() => open('join')}><KeyRound size={17}/> Join group</button>
        </>}
        <button className="textbtn" aria-label="Refresh groups" onClick={() => { setError(''); refresh(); }}><RefreshCw size={16}/> Refresh</button>
      </div>
      {!mode && warning}
      {!groups && !error && <p>Loading groups…</p>}
      {groups?.length === 0 && <div className="sharecard"><Users size={24}/><h2>Split your next bill together</h2>
        <p>Create a group for a trip, flat or regular dinner crew. Everyone can add bills and see who owes whom.</p></div>}
      {!group && groups?.map(g => {
        const net = Object.values(balances(g,accountId)).reduce((sum,n) => sum+n,0);
        return <button key={g.id} className="sharecard shareline groupchoice" onClick={() => setSelected(g.id)}>
          <Users size={20}/><div><h3>{g.name}</h3><small>{g.members.length} members · {g.entries.length} entries</small></div>
          <b>Net {net > 0 ? '+' : ''}{money(net)}</b>
        </button>;
      })}
      {group && <>
        <div className="groupbanner">
          <h2>{group.name}</h2>
          <small>{group.members.length} members · Paid by the group</small>
          <strong>{money(group.entries.reduce((n,e) => n + (e.recipient ? 0 : e.total),0))}</strong>
        </div>
        {group.members.length === 1 && <p>Invite a friend to start splitting bills. Each code admits one member.</p>}
        {pending.map(e => <div className="sharecard shareline" key={e.id}>
          <div><b>{name(e.payer)} → {name(e.recipient)} · {money(e.total)}</b><small>{e.date} · Waiting for receipt confirmation</small></div>
          {e.recipient === accountId && <>
            <button className="secondary" disabled={busy} onClick={() => respond(e.id,'declined')}>Decline</button>
            <button className="primary" disabled={busy} onClick={() => respond(e.id,'confirmed')}>Confirm received</button>
          </>}
          {e.payer === accountId && <button className="secondary" disabled={busy} onClick={() => respond(e.id,'cancelled')}>Cancel payment</button>}
        </div>)}
        {group.members.length > 1 && <>
          <h2>Your balances</h2>
          <div className="sharecard">{group.members.filter(m => m.account !== accountId).map(({account, name}) =>
            <div className="shareline portion" key={account}>
              <div><b>{name}</b><small>{owed[account] < 0 ? 'You owe' : owed[account] > 0 ? 'Owes you' : 'Settled'}</small></div>
              <b className={owed[account] > 0 ? 'paid' : ''}>{money(Math.abs(owed[account]))}</b>
              {owed[account] < 0 && !pending.some(e => e.payer === accountId && e.recipient === account) &&
                <button className="secondary" disabled={busy} onClick={() => open('payment',account)}>Settle up</button>}
            </div>)}</div>
        </>}
        <h2>Group activity</h2>
        {!group.entries.length && <p>No expenses yet.</p>}
        {group.entries.map(e => <details key={e.id} className="sharecard">
          <summary><b>{e.title} · {money(e.total)}</b>
            <small>{formatDate(e.date,{day:'numeric',month:'short',year:'numeric'})} · {name(e.payer)}
              {e.recipient ? ' → ' + name(e.recipient) + ' · ' + e.status : ' paid · View split'}</small>
          </summary>
          {e.recipient ? <p>Payment from {name(e.payer)} to {name(e.recipient)} · {e.status}</p> :
            Object.entries(e.shares).map(([id,n]) => <div className="shareline portion" key={id}><div>{name(id)}</div><b>{money(n)}</b></div>)}
        </details>)}
      </>}
      {mode && <Dialog title={titles[mode]} close={() => { if (!busy) { setCode(''); open(''); } }}>
        {mode === 'invite' ? <>
          <p>Send this single-use code privately. It expires in 24 hours. Anyone who joins can see all past and future group entries and invite others.</p>
          <div className="shareline">
            <input readOnly aria-label="Group code" value={code} onFocus={e => e.target.select()}/>
            <button className="secondary" onClick={async () => {
              try { await navigator.clipboard.writeText(code); setCopied(true); }
              catch { setError('Select the code and copy it manually.'); }
            }}><Copy size={16}/>{copied ? 'Copied' : 'Copy code'}</button>
          </div>
          <p>Ask them to sign in and select Groups → Join group.</p>
        </> : <GroupForm mode={mode} group={group} recipient={recipient} due={recipient ? -owed[recipient] : 0} save={save} busy={busy}/>}
        {warning}
      </Dialog>}
    </section>
  );
}
