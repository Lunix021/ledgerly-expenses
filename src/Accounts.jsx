import React, { useEffect, useState } from 'react';
import { Layers, LockKeyhole } from 'lucide-react';
import ReceiptArt from './ReceiptArt';

const signalKey='ledgerly-session-change';
export function Accounts({children}) {
  const [account,setAccount]=useState(null);
  const [loading,setLoading]=useState(true);
  const [signup,setSignup]=useState(false);
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let active=true;
    let generation=0;
    async function sync(){
      const run=++generation;
      try {
        const res=await fetch('/api/auth/session',{cache:'no-store'});
        if(!res.ok && res.status!==401) throw Error('Unable to reach your ledger.');
        const user=res.ok ? await res.json() : null;
        if(active && run===generation) {setAccount(user);setError('');}
      } catch {if(active && run===generation){setAccount(null);setError('Could not reach the server. Please try again.');}}
      finally {if(active && run===generation)setLoading(false);}
    }
    const changed=e=>{if(e.key===signalKey)sync()};
    const visible=()=>{if(document.visibilityState==='visible')sync()};
    sync();window.addEventListener('storage',changed);window.addEventListener('focus',sync);
    document.addEventListener('visibilitychange',visible);
    return ()=>{active=false;window.removeEventListener('storage',changed);window.removeEventListener('focus',sync);document.removeEventListener('visibilitychange',visible);};
  },[]);
  function update(user){
    setAccount(user);setPassword('');setError('');
    try {localStorage.setItem(signalKey,crypto.randomUUID());} catch {}
  }
  async function authenticate(event){
    event.preventDefault();setBusy(true);setError('');
    try {
      const response=await fetch('/api/auth/'+(signup?'signup':'login'),{method:'POST',headers:{'Content-Type':'application/json','X-Ledgerly-Request':'1'},body:JSON.stringify({email,password})});
      const data=await response.json();
      if(!response.ok) throw Error(data.error);
      update(data);
    } catch(e){setError(e.message || 'Unable to reach the server.');}
    finally {setBusy(false);}
  }
  async function logout(){
    try {
      const res=await fetch('/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json','X-Ledgerly-Request':'1','X-Ledgerly-Account':account.id},body:'{}'});
      if(!res.ok && res.status!==401) throw Error();
      update(null);setSignup(false);
    } catch {setError('Sign-out failed. Please try again.');}
  }
  if(loading) return <main className="empty">Opening your ledger…</main>;
  if(account) return <>{error&&<div role="alert" className="error">{error}</div>}{children(account,logout,()=>update(null))}</>;
  return <main className="accountpage"><section className="accountcard"><div className="accountart"><div className="brand"><span><Layers size={22}/></span>Ledgerly</div><ReceiptArt/></div><div className="accountbody">
    <h1>{signup?'Create your account':'Welcome back'}</h1><p>{signup?'Start a private ledger for your shared expenses.':'Sign in to see your balances and shared expenses.'}</p>
    <form onSubmit={authenticate}><label>Email address<input required type="email" autoComplete="username" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label>
    <label>Password<input required type="password" value={password} minLength={signup?15:1} maxLength={128} autoComplete={signup?'new-password':'current-password'} onChange={e=>setPassword(e.target.value)}/></label>
    {signup&&<small>Use at least 15 characters. A passphrase works well.</small>}{error&&<p className="error" role="alert">{error}</p>}
    <button className="primary" disabled={busy}><LockKeyhole size={16}/>{busy?'Please wait…':signup?'Create account':'Sign in'}</button></form>
    <button className="textbtn" disabled={busy} onClick={()=>{setSignup(!signup);setError('');setPassword('')}}>{signup?'Already registered? Sign in':'New here? Create an account'}</button>
  </div></section></main>;
}
