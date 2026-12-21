import React, { useState, useEffect, useRef } from 'react';
import { Copy, RefreshCw, UserPlus, KeyRound } from 'lucide-react';
import { api } from './api';
import { money, formatDate } from './presentation';
import Dialog from './Dialog';
import './sharing.css';

function Statement({ view, save, busy }) {
  const [question, setQuestion] = useState('');
  const review = type => save('review', {
    id: view.id, snapshot: view.snapshot, review: type, message: question
  });
  return (
    <article className="sharecard">
      <div className="shareline">
        <h3>You owe {view.sender}</h3><strong>{money(view.balance)}</strong>
      </div>
      {view.rows.map((row, i) => (
        <div className="shareline portion" key={i}>
          <div>{row.title}<small>{formatDate(row.date, { day:'numeric', month:'short', year:'numeric' })} · {row.type}</small></div>
          <b className={row.amount < 0 ? 'paid' : ''}>{row.amount < 0 ? '−' : '+'}{money(Math.abs(row.amount))}</b>
        </div>
      ))}
      {view.review && <p className="review">{view.review} {view.message}</p>}
      <div className="shareline">
        <button className="primary" disabled={busy || view.review === 'Confirmed'} onClick={() => review('Confirmed')}>Confirm balance</button>
        <input aria-label="Question about this balance" placeholder="Which charge looks wrong?" maxLength={300}
          value={question} onChange={e => setQuestion(e.target.value)} />
        <button className="secondary" disabled={busy || !question.trim()} onClick={() => review('Question')}>Send question</button>
      </div>
      <small>Sending a new response replaces your previous one.</small>
    </article>
  );
}

export default function Sharing({ friends, accountId, initialFriend, expired }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(initialFriend ? 'invite' : '');
  const [friend, setFriend] = useState(initialFriend || '');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  function fail(e) {
    if (e.status === 401) expired();
    else setError(e.message);
  }
  async function refresh() {
    const run = ++sequence.current;
    try {
      const next = await api('sharing', { accountId });
      if (run === sequence.current) setData(next);
    } catch (e) {
      if (run === sequence.current) { setData(null); fail(e); }
    }
  }
  useEffect(() => {
    refresh();
    const tick = () => { if (!document.hidden) refresh(); };
    const timer = setInterval(tick, 15000);
    window.addEventListener('focus', tick);
    return () => { sequence.current++; clearInterval(timer); window.removeEventListener('focus', tick); };
  }, []);
  async function save(action, body) {
    setBusy(true);
    setError('');
    try {
      const result = await api('sharing/' + action, { body, accountId });
      if (action === 'invite') {
        setCode(result.code);
        setCopied(false);
        setDialog('code');
      } else { setDialog(''); setCode(''); }
      await refresh();
    } catch (e) { fail(e); await refresh(); }
    finally { setBusy(false); }
  }
  const available = friends.filter(f => !data?.outgoing.some(o => o.friend === f.id));
  const warning = error && <p role="alert" className="error">{error}</p>;
  return (
    <section className="sharing">
      <div className="shareline">
        <button className="primary" disabled={!available.length || !data} onClick={() => setDialog('invite')}><UserPlus size={17}/> Invite a friend</button>
        <button className="secondary" onClick={() => setDialog('join')}><KeyRound size={17}/> Enter code</button>
        <button className="textbtn" onClick={() => { setError(''); refresh(); }}><RefreshCw size={15}/> Refresh</button>
      </div>
      {!dialog && warning}
      {!data ? !error && <p>Loading statements…</p> : <>
        <h2>Shared with you</h2>
        {!data.incoming.length && <p className="sharecard">Got a code? Enter it above to review your share and flag any mistakes.</p>}
        {data.incoming.map(view => <Statement key={view.id + view.snapshot} view={view} save={save} busy={busy}/>)}
        <h2>Shared by you</h2>
        {!data.outgoing.length && <p className="sharecard">Add a friend under Friends, then invite them to review their balance here.</p>}
        {data.outgoing.map(o => (
          <article className="sharecard" key={o.id}>
            <div className="shareline">
              <div><h3>{friends.find(f => f.id === o.friend)?.name}</h3>
                <small>{o.recipient ? 'Connected as ' + o.recipient : o.expires <= Date.now() ? 'Invite expired' : 'Waiting for friend'}</small>
              </div>
              {o.recipient && <b className="review">{o.review || 'Awaiting review'}</b>}
              <button className="secondary" disabled={busy} onClick={() => {
                if (window.confirm('Remove access and invalidate the invite?')) save('revoke', { id:o.id });
              }}>{o.recipient ? 'Stop sharing' : 'Remove invite'}</button>
            </div>
            {o.message && <p>{o.message}</p>}
          </article>
        ))}
      </>}
      {dialog && <Dialog title={dialog === 'join' ? 'Enter invitation code' : 'Invite a friend'} close={() => {
        if (!busy) { setDialog(''); setCode(''); setError(''); }
      }}>
        {dialog === 'code' ? <>
          <p>Send this code privately. The first other account to use it gets access. It expires in 24 hours and is shown only once.</p>
          <div className="shareline"><input readOnly value={code} aria-label="One-time code" onFocus={e => e.target.select()}/>
            <button className="secondary" onClick={async () => {
              try { await navigator.clipboard.writeText(code); setCopied(true); }
              catch { setError('Select the code and copy it manually.'); }
            }}><Copy size={16}/>{copied ? 'Copied' : 'Copy code'}</button></div>
          <p>Ask your friend to sign in and open Shared → Enter code.</p>
        </> : <form onSubmit={e => { e.preventDefault(); save(dialog, { name, friend, code:code.trim() }); }}>
          {dialog === 'join' ?
            <label>Invitation code<input required value={code} onChange={e => setCode(e.target.value)}/></label> :
            <><label>Friend<select required value={friend} onChange={e => setFriend(e.target.value)}>
              <option value="">Select a friend</option>
              {available.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select></label>
            {friend && data && !available.some(f => f.id === friend) && <p>Already invited. Manage access under Shared by you.</p>}
            <p>They can see past and future titles, dates and their amounts. Notes and other shares stay private. Only you can change entries.</p></>}
          <label>Your display name<input required maxLength={50} value={name} onChange={e => setName(e.target.value)}/></label>
          <button className="primary" disabled={busy || (dialog === 'invite' && !available.some(f => f.id === friend))}>{dialog === 'invite' ? 'Create one-time code' : 'Join statement'}</button>
        </form>}
        {warning}
      </Dialog>}
    </section>
  );
}
