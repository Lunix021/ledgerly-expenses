import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, HandCoins, ReceiptText } from 'lucide-react';
import { ensurePush, stopRecovery, withPushLock } from './push';
import { api, installedApp } from './api';
import { money } from './presentation';
import Dialog from './Dialog';
import './notifications.css';

const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function message(item) {
  const amount = money(item.amount);
  if (item.type === 'expense') return item.actor + ' added “' + item.title + '”. Your share is ' + amount + '.';
  if (item.type === 'pending') return item.actor + ' asked you to confirm receipt of ' + amount + '.';
  return item.actor + ' ' + item.type + ' the ' + amount + ' payment.';
}

export default function Notifications({ accountId, expired, onGroup }) {
  const [open, setOpen] = useState(location.hash === '#notifications');
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [device, setDevice] = useState(null);
  const [scheduled, setScheduled] = useState(false);
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const syncing = useRef(false);
  const [checking, setChecking] = useState(false);
  const unread = items.filter(item => !item.read);
  const request = (path, body) => api('notifications' + path, { accountId, body });
  async function syncPush() {
    if (!supported || syncing.current) return;
    syncing.current = true;
    setChecking(true);
    try {
      const current = await request('/key');
      if (current.enabled && Notification.permission === 'granted') {
        const repair = () => ensurePush(current, request);
        setDevice(await withPushLock(repair));
      } else {
        setDevice({ ...current, enabled: false });
      }
    } catch {
      setError('Could not refresh browser alerts. Reopen the inbox to retry.');
    } finally {
      syncing.current = false;
      setChecking(false);
    }
  }
  useEffect(() => {
    if (!supported) return;
    const restore = () => {
      if (!document.hidden && Notification.permission === 'granted') syncPush();
    };
    restore();
    document.addEventListener('visibilitychange', restore);
    window.addEventListener('pageshow', restore);
    window.addEventListener('online', restore);
    return () => {
      document.removeEventListener('visibilitychange', restore);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('online', restore);
    };
  }, []);
  async function refresh() {
    const run = ++sequence.current;
    try {
      const next = await request('');
      if (run === sequence.current) setItems(next);
    } catch (e) {
      if (run !== sequence.current) return;
      if (e.status === 401) expired();
      else setError('Could not refresh your inbox. Reopen it to retry.');
    }
  }
  useEffect(() => {
    refresh();
    const tick = () => { if (!document.hidden) refresh(); };
    const timer = setInterval(tick, 15000);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      sequence.current++;
      clearInterval(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    setError('');
    refresh();
    if (location.hash === '#notifications') history.replaceState(null, '', location.pathname);
    setScheduled(false);
    syncPush();
  }, [open]);

  async function testPush() {
    setBusy(true);
    setError('');
    try {
      await request('/test', {});
      setScheduled(true);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function togglePush() {
    if (syncing.current) return;
    syncing.current = true;
    setBusy(true);
    setError('');
    try {
      if (device.enabled) {
        await withPushLock(async () => {
          await request('/disable', {});
          await stopRecovery();
        });
        setDevice({ publicKey: device.publicKey, enabled: false });
      } else {
        if (await Notification.requestPermission() !== 'granted') {
          setError('Allow notifications in your browser settings to get device alerts.');
          return;
        }
        setDevice(await withPushLock(() => ensurePush(device, request)));
      }
    } catch {
      setError('Could not update browser alerts. Your in-app inbox still works.');
    } finally { syncing.current = false; setBusy(false); }
  }
  async function read(list, target) {
    setBusy(true);
    setError('');
    try {
      const ids = list.filter(i => !i.read).map(i => i.id);
      for (let i = 0; i < ids.length; i += 500) await request('/read', { ids: ids.slice(i, i + 500) });
      sequence.current++;
      setItems(prev => prev.map(item => ids.includes(item.id) ? {...item, read:true} : item));
      if (target) {
        setOpen(false);
        onGroup(target);
      }
    } catch { setError('Could not mark notifications as read. Please retry.'); }
    finally { setBusy(false); }
  }
  return <>
    <button className="iconbtn inboxbell" aria-label={'Notifications, ' + unread.length + ' unread'} onClick={() => setOpen(true)}>
      <Bell size={20}/>
      {unread.length > 0 && <span aria-live="polite">{unread.length > 99 ? '99+' : unread.length}</span>}
    </button>
    {open && <Dialog title="Notifications" close={() => setOpen(false)}>
      <div className="inbox">
        <div className="inboxbar">
          <b>{unread.length} unread</b>
          {unread.length > 0 && <button className="textbtn" disabled={busy} onClick={() => read(unread)}><CheckCheck size={16}/> Mark all read</button>}
        </div>
        {error && <p role="alert" className="error">{error}</p>}
        {!items.length && !error && <p>New expense shares and payment updates will appear here.</p>}
        {items.map(item => (
          <button className={'inboxitem' + (item.read ? '' : ' unread')} key={item.id} disabled={busy} onClick={() => read([item], item.group)}>
            {item.type === 'expense' ? <ReceiptText size={19}/> : <HandCoins size={19}/>}
            <span><b>{item.name}</b>{message(item)}
              <small>{new Date(item.created).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}</small>
            </span>
            {!item.read && <i aria-label="Unread"/>}
          </button>
        ))}
        {!supported && <p>For alerts on iPhone or iPad, use Safari → Share → Add to Home Screen, then open Ledgerly from its icon. On Android, use Chrome.</p>}
        {supported && device && <div className="pushopt">
          <button className="secondary" disabled={busy || checking} onClick={togglePush}>{device.enabled ? 'Disable browser alerts' : 'Enable browser alerts'}</button>
          {device.enabled && <button className="primary" disabled={busy || checking || scheduled} onClick={testPush}>Test in 1 minute</button>}
          {device.enabled && scheduled && <p role="status">Test scheduled. You can close Ledgerly and lock your phone now. Look for a notification in about 1 minute.</p>}
          {installedApp && device.enabled && <small>
            {device.backupUnavailable ? 'Browser alerts are active. The app backup is unavailable.' :
              device.appEndpointId && 'Browser alerts and app backup are active. Each update is sent once.'}
          </small>}
          <small>Get private alerts on this device while signed in. Amounts and names stay in Ledgerly.</small>
        </div>}
      </div>
    </Dialog>}
  </>;
}
