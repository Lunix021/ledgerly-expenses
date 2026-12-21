import InstallApp from './InstallApp';
import { stopRecovery, withPushLock } from './push';
import React, { useEffect, useState } from 'react';
import { Layers, LockKeyhole } from 'lucide-react';
import { api, installedApp } from './api';
import LedgerApp from './LedgerApp';
import ReceiptArt from './ReceiptArt';

const signalKey = installedApp ? 'ledgerly-app-session-change' : 'ledgerly-session-change';
export function Accounts() {
  const [account, setAccount] = useState(null);
  const [loading, setLoading] = useState(true);
  const [signup, setSignup] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    let generation = 0;
    async function sync() {
      const run = ++generation;
      try {
        const user = installedApp
          ? await withPushLock(() => api('auth/installed', { body: {}, allowSignedOut: true }))
          : await api('auth/session', { allowSignedOut: true });
        if (active && run === generation) {
          setAccount(user);
          setError('');
        }
      } catch {
        if (active && run === generation) {
          setAccount(null);
          setError('Could not reach the server. Please try again.');
        }
      } finally {
        if (active && run === generation) setLoading(false);
      }
    }
    const changed = (e) => {
      if (e.key === signalKey) sync();
    };
    const visible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    sync();
    window.addEventListener('storage', changed);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', visible);
    return () => {
      active = false;
      window.removeEventListener('storage', changed);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', visible);
    };
  }, []);
  function update(user) {
    setAccount(user);
    setPassword('');
    setError('');
    try {
      localStorage.setItem(signalKey, crypto.randomUUID());
    } catch {}
  }
  async function authenticate(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      update(await api(signup ? 'auth/signup' : 'auth/login', { body: { email, password } }));
    } catch (e) {
      setError(e.message || 'Unable to reach the server.');
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    try {
      await withPushLock(async () => {
        const result = await api('auth/logout', { body: {}, accountId: account.id, allowSignedOut: true });
        if (!result?.keepRecovery) await stopRecovery();
      });
      update(null);
      setSignup(false);
    } catch {
      setError('Sign-out failed. Please try again.');
    }
  }
  if (loading) return <main className="empty">Opening your ledger…</main>;
  if (account)
    return (
      <>
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
        <LedgerApp key={account.id} account={account} logout={logout} expired={() => update(null)} />
      </>
    );
  return (
    <main className="accountpage">
      <section className="accountcard">
        <div className="accountart">
          <div className="brand">
            <span>
              <Layers size={22} />
            </span>
            Ledgerly
          </div>
          <ReceiptArt />
        </div>
        <div className="accountbody">
          <h1>{signup ? 'Create your account' : 'Welcome back'}</h1>
          <p>
            {signup
              ? 'Start a private ledger for your shared expenses.'
              : 'Sign in to see your balances and shared expenses.'}
          </p>
          <form onSubmit={authenticate}>
            <label>
              Email address
              <input
                required
                type="email"
                autoComplete="username"
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label>
              Password
              <input
                required
                type="password"
                value={password}
                minLength={signup ? 15 : 1}
                maxLength={128}
                autoComplete={signup ? 'new-password' : 'current-password'}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {signup && <small>Use at least 15 characters. A passphrase works well.</small>}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              <LockKeyhole size={16} />
              {busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
            </button>
          </form>
          <button
            className="textbtn"
            disabled={busy}
            onClick={() => {
              setSignup(!signup);
              setError('');
              setPassword('');
            }}
          >
            {signup ? 'Already registered? Sign in' : 'New here? Create an account'}
          </button>
          <InstallApp/>
        </div>
      </section>
    </main>
  );
}
