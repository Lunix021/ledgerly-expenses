import InstallApp from './InstallApp';
import Notifications from './Notifications';
import React, { useEffect, useRef, useState } from 'react';
import {
  Layers,
  Share2,
  UsersRound,
  LayoutDashboard,
  Users,
  ArrowLeftRight,
  CirclePlus,
  CircleMinus,
  HandCoins,
  CalendarDays,
  ChevronRight,
  Plus,
  Wallet,
  ArrowDownLeft,
  Utensils,
  CarFront,
  Film,
  ShoppingBag,
  ReceiptText,
  SlidersHorizontal,
  Menu,
  X,
  Search,
  Copy,
  Check,
  BookOpen,
  Landmark,
} from 'lucide-react';
import Groups from './Groups';
import Sharing from './Sharing';
import ReceiptArt from './ReceiptArt';
import Dialog from './Dialog';
import LedgerForm from './LedgerForm';
import { money, formatDate, categories } from './presentation';
import { api, installedApp } from './api';
import { balance } from '../shared/ledger';

const initials = (name) =>
  name
    .trim()
    .split(/\s+/)
    .map((n) => n[0])
    .filter((_, i, a) => i === 0 || i === a.length - 1)
    .join('')
    .toUpperCase();
const symbols = {
  'Food & drinks': Utensils,
  Transport: CarFront,
  Entertainment: Film,
  Shopping: ShoppingBag,
  Payment: HandCoins,
  Deduction: CircleMinus,
  Loan: Landmark,
  Other: ReceiptText,
};
const entryType = (e) =>
  e.kind === 'Payment' && e.category === 'Deduction' ? 'Deduction' : e.kind;
const detailLabels = {
  Expense: { amount: 'Full bill total', people: 'Share breakdown' },
  Payment: { amount: 'Amount received', people: 'Received from' },
  Deduction: { amount: 'Amount deducted', people: 'Deducted from' },
};
const sortEntries = (ledger) => [...ledger.entries].sort((a, b) => b.date.localeCompare(a.date));
function Avatar({ f }) {
  return <span className={'avatar a' + f.color}>{initials(f.name)}</span>;
}
function IconBox({ category }) {
  const Icon = symbols[category] || ReceiptText;
  return (
    <span className={'iconbox c' + (['Payment', 'Deduction'].includes(category) ? 6 : categories.indexOf(category))}>
      <Icon size={19} />
    </span>
  );
}
export default function LedgerApp({ account, logout, expired }) {
  const [ledger, setLedger] = useState(null);
  const [error, setError] = useState('');
  const [groupTarget, setGroupTarget] = useState(null);
  const [page, setPage] = useState('Overview');
  const [modal, setModal] = useState(null);
  const [friend, setFriend] = useState(null);
  const [entry, setEntry] = useState(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All types');
  const [showFilter, setShowFilter] = useState(false);
  const [menu, setMenu] = useState(false);
  const [message, setMessage] = useState('');
  const generation = useRef(0);
  const version = useRef(-1);
  const [inviteFriend, setInviteFriend] = useState('');
  async function load() {
    const run = ++generation.current;
    setError('');
    try {
      const next = await api('ledger?since=' + version.current, { accountId: account.id });
      if (run === generation.current && next) {
        version.current = next.version ?? -1;
        setLedger(next.state || next);
      }
    } catch (error) {
      if (run !== generation.current) return;
      if (error.status === 401) expired();
      else setError('Your ledger could not be loaded.');
    }
  }
  useEffect(() => {
    load();
    const tick = () => { if (!document.hidden) load(); };
    const timer = setInterval(tick, 20000);
    window.addEventListener('focus', tick);
    return () => { generation.current++; clearInterval(timer); window.removeEventListener('focus', tick); };
  }, []);
  async function save(path, body) {
    try {
      const next = await api(path, { body, accountId: account.id });
      generation.current++;
      version.current = -1;
      setLedger(next);
      setError('');
    } catch (error) {
      if (error.status === 401) expired();
      throw error;
    }
    notify(path === 'friends' ? 'Friend added' : 'Entry saved');
  }
  function notify(m) {
    setMessage(m);
    setTimeout(() => setMessage((x) => (x === m ? '' : x)), 3000);
  }
  function nav(p) {
    setInviteFriend('');
    setGroupTarget(null);
    setPage(p);
    setFriend(null);
    setSearch('');
    setFilter('All types');
    setShowFilter(false);
    setMenu(false);
  }
  function open(t) {
    setMenu(false);
    if (t === 'Expense' && !ledger?.friends.length) {
      notify('Add a friend to start your first expense.');
      setModal('friend');
    } else if ((t === 'Payment' || t === 'Deduction') && !ledger?.friends.some((f) => balance(ledger, f.id) > 0)) {
      notify('There are no outstanding balances to repay.');
    } else setModal(t);
  }
  const friends = ledger?.friends || [],
    entries = ledger ? sortEntries(ledger) : [],
    findFriend = (k) => friends.find((f) => f.id === k),
    names = (e) =>
      Object.keys(e.shares)
        .filter((k) => k !== 'me')
        .map((k) => findFriend(k)?.name || 'Friend'),
    owed = (e) => e.total - (e.shares.me || 0);
  const total = friends.reduce((v, f) => v + balance(ledger, f.id), 0),
    active = friends.filter((f) => balance(ledger, f.id) > 0).length,
    paid = entries.filter((e) => e.kind === 'Payment').reduce((n, e) => n + e.total, 0);
  const shown = entries.filter(
    (e) =>
      (!friend || e.shares[friend.id]) &&
      (filter === 'All types' || entryType(e) === filter) &&
      [e.title, ...names(e), e.category].join(' ').toLowerCase().includes(search.toLowerCase()),
  );
  function card(f) {
    let count = entries.filter((e) => e.kind === 'Expense' && e.shares[f.id]).length;
    return (
      <button
        className="friendcard"
        key={f.id}
        onClick={() => {
          nav('Friends');
          setFriend(f);
        }}
      >
        <div className="cardtop">
          <Avatar f={f} />
          <ChevronRight size={15} />
        </div>
        <strong>{f.name}</strong>
        <span className="muted">
          {count} {count === 1 ? 'expense' : 'expenses'}
        </span>
        <div className="cardbalance">
          <span>Owes you</span>
          <b>{money(balance(ledger, f.id))}</b>
        </div>
      </button>
    );
  }
  function activity(list) {
    return (
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Transaction</th>
              <th>People</th>
              <th>Date</th>
              <th>Amount</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {list.map((e) => (
              <tr key={e.id} onClick={() => setEntry(e)}>
                <td>
                  <div className="tx">
                    <IconBox category={e.category} />
                    <div>
                      <button type="button" className="txname">
                        {e.title}
                      </button>
                      <small>{e.category === 'Payment' ? 'Repayment' : e.category}</small>
                    </div>
                  </div>
                </td>
                <td>
                  {names(e)
                    .map((n) => n.split(' ')[0])
                    .join(', ')}
                </td>
                <td>{formatDate(e.date, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                <td className={e.kind === 'Payment' ? 'paid' : 'amount'}>
                  {e.kind === 'Payment' ? '−' : '+'}
                  {money(friend ? e.shares[friend.id] : owed(e))}
                </td>
                <td>
                  <ChevronRight size={15} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && (
          <p className="empty">
            {entries.length
              ? 'No matching transactions.'
              : 'Your expenses and payments will appear here.'}
          </p>
        )}
      </div>
    );
  }
  async function copy() {
    const text = [
      friend.name + ' · Ledgerly statement',
      ...entries
        .filter((e) => e.shares[friend.id])
        .map(
          (e) =>
            formatDate(e.date, { day: 'numeric', month: 'short', year: 'numeric' }) +
            ' | ' +
            e.title +
            ' | ' +
            (e.kind === 'Payment' ? entryType(e) + ' −' : 'Share +') +
            money(e.shares[friend.id]) +
            ' | Total ' +
            money(e.total) +
            (e.note ? ' | ' + e.note : ''),
        ),
      'Outstanding: ' + money(balance(ledger, friend.id)),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      notify('Statement copied');
    } catch {
      notify('Clipboard unavailable. Select and copy the ledger details.');
    }
  }
  return (
    <div className="app">
      {menu && (
        <button className="scrim" aria-label="Close navigation" onClick={() => setMenu(false)} />
      )}
      <aside id="ledger-navigation" className={menu ? 'open' : ''}>
        <div className="brand">
          <span>
            <Layers size={24} strokeWidth={2.4} />
          </span>
          Ledgerly
          <button className="mobile iconbtn drawer-close" aria-label="Close menu" onClick={() => setMenu(false)}>
            <X size={20} />
          </button>
        </div>
        <div className="navlabel">Workspace</div>
        {[
          ['Overview', LayoutDashboard],
          ['Friends', Users],
          ['Activity', ArrowLeftRight],
          ['Groups', UsersRound],
          ['Shared', Share2],
        ].map(([p, I]) => (
          <button
            className={'nav ' + (page === p ? 'selected' : '')}
            key={p}
            onClick={() => nav(p)}
          >
            <I />
            {p}
          </button>
        ))}
        <div className="navlabel quick">Quick actions</div>
        <button className="nav" disabled={!ledger} onClick={() => open('Expense')}>
          <CirclePlus />
          Add expense
        </button>
        <button className="nav" disabled={!ledger} onClick={() => open('Payment')}>
          <HandCoins />
          Record payment
        </button>
        <button className="nav" disabled={!ledger} onClick={() => open('Deduction')}>
          <CircleMinus />
          Deduct amount
        </button>
        <div className="profile">
          <span className="profileicon">
            <Wallet size={20} />
          </span>
          <div>
            <b title={account.email}>{account.email}</b>
            <button className="textbtn" onClick={logout}>
              {installedApp ? 'Sign out of app' : 'Sign out'}
            </button>
          </div>
        </div>
      </aside>
      <div className="body">
        <header>
          <div>
            <button
              className="mobile iconbtn"
              aria-label="Open navigation"
              aria-expanded={menu}
              aria-controls="ledger-navigation"
              onClick={() => setMenu(true)}
            >
              <Menu />
            </button>
            <BookOpen size={16} />
            <span>Workspace</span>
            <ChevronRight size={13} />
            <b>{page}</b>
          </div>
          <div>
          <span className="headerdate">
            <CalendarDays size={15} />
            {new Date().toLocaleDateString('en-GB', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })}
          </span>
          <InstallApp/>
          <Notifications accountId={account.id} expired={expired} onGroup={id => {
            nav('Groups');
            setGroupTarget({ id, key: crypto.randomUUID() });
          }}/>
          </div>
        </header>
        <main>
          <div className="pagehead">
            <div>
              <h1>{friend ? friend.name : page}</h1>
              <p>
                {friend
                  ? 'Your shared expenses and repayments.'
                  : page === 'Groups' ? 'Split expenses and settle up with your group.'
                  : page === 'Shared' ? 'Review balances together. Statements refresh every 15 seconds.'
                  : page === 'Overview'
                    ? 'A clear picture of your shared expenses.'
                    : page === 'Friends'
                      ? 'Balances and expense histories for your circle.'
                      : 'Every expense and repayment in your ledger.'}
              </p>
            </div>
            {page !== 'Shared' && page !== 'Groups' && <button
              className="primary"
              disabled={!ledger}
              onClick={() => (page === 'Friends' && !friend ? open('friend') : open('Expense'))}
            >
              <Plus size={17} />
              {page === 'Friends' && !friend ? 'Add friend' : 'Add expense'}
            </button>}
          </div>
          {ledger && error && <p role="alert" className="error">Refresh failed. Balances may be outdated.</p>}
          {ledger && page === 'Groups' && <Groups key={groupTarget?.key} initialGroup={groupTarget?.id} accountId={account.id} expired={expired}/>}
          {ledger && page === 'Shared' && <Sharing friends={friends} accountId={account.id} initialFriend={inviteFriend} expired={expired}/>}
          {!ledger ? (
            <div className="empty">
              {error ? (
                <>
                  {error} <button onClick={load}>Retry</button>
                </>
              ) : (
                'Loading your ledger…'
              )}
            </div>
          ) : (
            <>
              {page === 'Overview' && (
                <>
                  <div className="summary">
                    <div className="hero">
                      <div className="herotext">
                        <span className="herolabel">
                          <Wallet size={17} />
                          Total owed to you
                        </span>
                        <strong>{money(total)}</strong>
                        <span className="herofoot">
                          <Users size={15} /> Across {active} {active === 1 ? 'friend' : 'friends'}
                        </span>
                      </div>
                      <ReceiptArt />
                    </div>
                    <div className="metrics">
                      <div>
                        <span className="metricicon mint">
                          <ArrowDownLeft />
                        </span>
                        <section>
                          <small>Total settled</small>
                          <b>{money(paid)}</b>
                        </section>
                      </div>
                      <div>
                        <span className="metricicon lilac">
                          <ReceiptText />
                        </span>
                        <section>
                          <small>Total expenses</small>
                          <b>{entries.filter((e) => e.kind === 'Expense').length}</b>
                        </section>
                      </div>
                    </div>
                  </div>
                  <div className="secthead">
                    <h2>
                      Your friends <i>{friends.length}</i>
                    </h2>
                    <button className="textbtn" onClick={() => nav('Friends')}>
                      View all <ChevronRight size={15} />
                    </button>
                  </div>
                  <div className="cards">
                    {friends.slice(0, 4).map(card)}
                    {!friends.length && (
                      <button className="secondary" onClick={() => open('friend')}>
                        Add your first friend
                      </button>
                    )}
                  </div>
                  <div className="secthead">
                    <h2>Recent activity</h2>
                    <button className="textbtn" onClick={() => nav('Activity')}>
                      View all <ChevronRight size={15} />
                    </button>
                  </div>
                  {activity(entries.slice(0, 5))}
                </>
              )}
              {page === 'Friends' && !friend && (
                <>
                  <div className="toolbar">
                    <label className="search">
                      <Search size={17} />
                      <input
                        aria-label="Search friends"
                        placeholder="Search friends"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="cards">
                    {friends
                      .filter((f) => f.name.toLowerCase().includes(search.toLowerCase()))
                      .map(card)}
                  </div>
                  {!friends.some((f) => f.name.toLowerCase().includes(search.toLowerCase())) && (
                    <p className="empty">No friends found.</p>
                  )}
                </>
              )}
              {friend && (
                <>
                  <button className="textbtn" onClick={() => nav('Friends')}>
                    All friends
                  </button>
                  <div className="detailbalance">
                    <Avatar f={friend} />
                    <div>
                      <small>Owes you</small>
                      <h2>{money(balance(ledger, friend.id))}</h2>
                    </div>
                    <button className="secondary" onClick={() => { nav('Shared'); setInviteFriend(friend.id); }}>
                      <Share2 size={16} /> Share balance
                    </button>
                    <button className="secondary" onClick={copy}>
                      <Copy size={16} />
                      Copy statement
                    </button>
                    {balance(ledger, friend.id) > 0 && (
                      <>
                        <button className="secondary" onClick={() => open('Payment')}>
                          Record payment
                        </button>
                        <button className="secondary" onClick={() => open('Deduction')}>
                          <CircleMinus size={16} />
                          Deduct amount
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
              {(page === 'Activity' || friend) && (
                <>
                  <div className="toolbar">
                    <label className="search">
                      <Search size={17} />
                      <input
                        aria-label="Search transactions"
                        placeholder="Search transactions"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </label>
                    <button
                      className="secondary"
                      aria-expanded={showFilter}
                      onClick={() => setShowFilter(!showFilter)}
                    >
                      <SlidersHorizontal size={16} />
                      {filter === 'All types' ? 'Filter' : filter}
                    </button>
                    {showFilter && (
                      <select
                        aria-label="Filter by type"
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                      >
                        {['All types', 'Expense', 'Payment', 'Deduction'].map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    )}
                  </div>
                  {activity(shown)}
                </>
              )}
            </>
          )}
        </main>
      </div>
      {modal && (
        <LedgerForm
          type={modal}
          state={ledger}
          initialId={friend?.id}
          close={() => setModal(null)}
          save={save}
        />
      )}
      {entry && (
        <Dialog
          title={entryType(entry) + ' details'}
          close={() => setEntry(null)}
        >
          <div className="detailtitle">
            <IconBox category={entry.category} />
            <div>
              <h3>{entry.title}</h3>
              <small>
                {entry.category} ·{' '}
                {formatDate(entry.date, { day: 'numeric', month: 'long', year: 'numeric' })}
              </small>
            </div>
          </div>
          <div className="billtotal">
            <span>{detailLabels[entryType(entry)].amount}</span>
            <b>{money(entry.total)}</b>
          </div>
          <h4>{detailLabels[entryType(entry)].people}</h4>
          <div className="breakdown">
            {Object.entries(entry.shares).map(([k, n]) => (
              <div key={k}>
                <span>{k === 'me' ? 'You' : findFriend(k)?.name}</span>
                <b>{money(n)}</b>
              </div>
            ))}
          </div>
          {entry.note && <p className="notes">{entry.note}</p>}
        </Dialog>
      )}
      {message && (
        <div role="status" className="toast">
          <Check size={16} />
          {message}
        </div>
      )}
    </div>
  );
}
