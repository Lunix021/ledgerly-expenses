import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {split,balance} from '../shared/ledger.js';

test('equal split conserves paise',()=>assert.deepEqual(split(10000,['me','a','b']),{me:3334,a:3333,b:3333}));

test('ledger limits deductions and payments and preserves both after restart',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'ledgerly-test-'));
 let child;
 let url;
 let cookie='';
 let account='';
 async function start(){
   child=spawn(process.execPath,['server/index.js'],{env:{
     ...process.env, NODE_ENV:'test', RENDER:'', APP_ORIGIN:'', MONGODB_URI:'',
     DOTENV_CONFIG_PATH:path.join(dir,'.env'), LEDGER_DATA_DIR:dir, PORT:'0'
   },stdio:['ignore','pipe','inherit']});
   const [data]=await once(child.stdout,'data');
   url=String(data).trim().split(' ').pop();
 }
 async function stop(){if(child && child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}}
 async function post(endpoint,body){return fetch(url+'/api/'+endpoint,{method:'POST',headers:{'content-type':'application/json','origin':url,'x-ledgerly-request':'1','x-ledgerly-account':account,cookie},body:JSON.stringify(body)});}
 try{
   await start();
   assert.equal((await fetch(url)).status,200);
   assert.equal((await fetch(url+'/healthz')).status,200);
   assert.equal((await fetch(url+'/api/ledger')).status,401);
   assert.equal((await post('friends',{name:'Signed out'})).status,401);
   const credentials={email:'owner@example.test',password:'a long test-only passphrase'};
   const signup=await post('auth/signup',credentials);
   assert.equal(signup.status,201);
   assert.match(signup.headers.get('set-cookie'),/HttpOnly/);
   assert.match(signup.headers.get('set-cookie'),/Max-Age=34560000/);
   cookie=signup.headers.get('set-cookie').split(';')[0];
   account=(await signup.json()).id;
   assert.equal((await fetch(url+'/api/friends',{method:'POST',headers:{cookie,'content-type':'application/json',origin:'https://elsewhere.example'},body:'{}'})).status,403);
   const result=await post('friends',{name:'Test Friend'});assert.equal(result.status,201);
   const id=(await result.json()).friends.at(-1).id;
   const bill={id:'testbill',kind:'Expense',title:'Lunch',category:'Food & drinks',total:10001,shares:split(10001,['me',id]),date:'2026-01-03'};
   assert.equal((await post('entries',bill)).status,201);
   assert.equal((await post('entries',bill)).status,201);
   const payment={...bill,id:'testpayment',kind:'Payment',category:'Payment',total:5001,shares:{[id]:5001}};
   assert.equal((await post('entries',payment)).status,400);
   const deduction={...payment,id:'samosa',category:'Deduction',title:'Samosa',total:2000,shares:{[id]:2000}};
   const updated=await (await post('entries',deduction)).json();
   assert.equal(balance(updated,id),3000);
   assert.equal(updated.entries.find(e=>e.id===bill.id).shares[id],5000);
   assert.equal((await post('entries',{...deduction,id:'tooMuch',total:3001,shares:{[id]:3001}})).status,400);
   payment.total=1750;payment.shares[id]=1750;
   assert.equal((await post('entries',payment)).status,201);
   await stop();
   const file=path.join(dir,'accounts.sqlite');
   const legacy=new DatabaseSync(file);
   assert.equal(legacy.prepare('SELECT expires FROM users').get().expires,null);
   legacy.prepare('UPDATE users SET expires=?').run(Date.now()+600000);
   legacy.prepare('INSERT INTO devices VALUES(?,?,?)').run('active',account,Date.now()+600000);
   legacy.prepare('INSERT INTO devices VALUES(?,?,?)').run('expired',account,Date.now()-600000);
   legacy.close();
   await start();
   const migrated=new DatabaseSync(file);
   assert.equal(migrated.prepare('SELECT expires FROM users').get().expires,null);
   assert.equal(migrated.prepare("SELECT expires FROM devices WHERE token='active'").get().expires,null);
   assert.ok(migrated.prepare("SELECT expires FROM devices WHERE token='expired'").get().expires<Date.now());
   migrated.close();
   const refreshed=await fetch(url+'/api/auth/session',{headers:{cookie}});
   assert.equal(refreshed.status,200);
   assert.match(refreshed.headers.get('set-cookie'),/Max-Age=34560000/);
   const state=await (await fetch(url+'/api/ledger',{headers:{cookie}})).json();
   assert.equal(balance(state,id),1250);
   assert.equal(state.entries.find(e=>e.id==='samosa').category,'Deduction');
   const poll=await (await fetch(url+'/api/ledger?since=-1',{headers:{cookie}})).json();
   assert.deepEqual(poll.state,state);
   assert.equal((await fetch(url+'/api/ledger?since='+poll.version,{headers:{cookie}})).status,204);
   const ownerCookie=cookie, ownerId=account;
   const sharing=async()=> (await fetch(url+'/api/sharing',{headers:{cookie}})).json();
   const invite=await post('sharing/invite',{friend:id,name:'Owner'});
   assert.equal(invite.status,201);
   const {code}=await invite.json();
   assert.equal((await post('sharing/join',{code,name:'Owner'})).status,400);
   const other=await post('auth/signup',{...credentials,email:'second@example.test'});
   const secondCookie=other.headers.get('set-cookie').split(';')[0];
   const secondAccount=(await other.json()).id;
   assert.deepEqual(await (await fetch(url+'/api/ledger?owner='+account,{headers:{cookie:secondCookie}})).json(),{friends:[],entries:[]});
   cookie=secondCookie;
   assert.equal((await post('friends',{name:'Wrong tab'})).status,409);
   account=secondAccount;
   assert.equal((await post('entries',bill)).status,400);
   await testGroups(url,ownerCookie,ownerId,secondCookie,secondAccount);
   assert.equal((await post('sharing/join',{code,name:'Guest'})).status,204);
   assert.equal((await post('sharing/join',{code,name:'Guest'})).status,400);
   const [view]=(await sharing()).incoming;
   assert.equal(view.balance,1250);
   assert.equal(view.rows.length,3);
   assert.deepEqual(Object.keys(view.rows[0]).sort(),['amount','date','title','type']);
   const response={id:view.id,snapshot:view.snapshot,review:'Question',message:'Was lunch split equally?'};
   assert.equal((await post('sharing/review',response)).status,204);
   cookie=ownerCookie;account=ownerId;
   assert.equal((await sharing()).outgoing[0].message,response.message);
   assert.equal((await post('sharing/review',response)).status,403);
   const concurrent=await Promise.all(['a','b'].map(key=>post('entries',{...payment,id:key,total:1000,shares:{[id]:1000}})));
   assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,400]);
   assert.equal((await sharing()).outgoing[0].review,null);
   cookie=secondCookie;account=secondAccount;
   assert.equal((await post('sharing/review',response)).status,409);
   const [latest]=(await sharing()).incoming;
   assert.equal(latest.balance,250);
   assert.equal((await post('sharing/review',{id:view.id,snapshot:latest.snapshot,review:'Confirmed'})).status,204);
   cookie=ownerCookie;account=ownerId;
   assert.equal((await sharing()).outgoing[0].review,'Confirmed');
   assert.equal((await post('sharing/revoke',{id:view.id})).status,204);
   cookie=secondCookie;account=secondAccount;
   assert.deepEqual((await sharing()).incoming,[]);
   assert.equal((await post('sharing/review',response)).status,403);
   assert.equal((await post('auth/logout',{})).status,204);
   assert.equal((await fetch(url+'/api/ledger',{headers:{cookie}})).status,401);
   assert.equal((await post('auth/login',{...credentials,password:'incorrect password'})).status,401);
   const login=await post('auth/login',credentials);
   assert.equal(login.status,200);
   assert.match(login.headers.get('set-cookie'),/Max-Age=34560000/);
   cookie=login.headers.get('set-cookie').split(';')[0];
   assert.equal(balance(await (await fetch(url+'/api/ledger',{headers:{cookie}})).json(),id),250);
   assert.equal((await fetch(url+'/api/ledger',{headers:{cookie:ownerCookie}})).status,200);
   account=ownerId;
   const device={endpoint:'https://fcm.googleapis.com/fcm/send/persistence',keys:{auth:'a'.repeat(22),p256dh:'b'.repeat(87)}};
   assert.equal((await post('notifications/device',device)).status,204);
   const stored=new DatabaseSync(file);
   assert.equal(JSON.parse(stored.prepare('SELECT data FROM push_devices').get().data).expires,undefined);
   assert.equal(stored.prepare('SELECT expires FROM devices ORDER BY rowid DESC LIMIT 1').get().expires,null);
   assert.equal((await post('auth/logout',{})).status,204);
   assert.equal(stored.prepare('SELECT count(*) AS n FROM push_devices').get().n,0);
   stored.close();
   assert.equal((await fetch(url+'/api/ledger',{headers:{cookie}})).status,401);
   assert.equal((await fetch(url+'/api/ledger',{headers:{cookie:ownerCookie}})).status,200);
   await testInstalledSession(url,ownerCookie,ownerId,device);
   for(let attempt=0;attempt<12;attempt++){
     await post('auth/login',{...credentials,password:'incorrect password'});
   }
   assert.equal((await post('auth/login',credentials)).status,429);
   assert.equal(state.entries.filter(e=>e.id==='testbill').length,1);
 }finally{await stop();await rm(dir,{recursive:true,force:true});}
});


async function testGroups(url,ownerCookie,ownerId,secondCookie,secondId) {
  const client = (cookie,account) => async (action='',body) => {
    const headers = {cookie, origin:url, 'x-ledgerly-account':account,
      'x-ledgerly-request':'1','content-type':'application/json'};
    return fetch(url+'/api'+(action.startsWith('/notifications') ? '' : '/groups')+action,{headers,method:body?'POST':'GET',body:JSON.stringify(body)});
  };
  const a=client(ownerCookie,ownerId), b=client(secondCookie,secondId);
  const signup=await fetch(url+'/api/auth/signup',{method:'POST',headers:{origin:url,
    'x-ledgerly-request':'1','content-type':'application/json'},
    body:JSON.stringify({email:'third@example.test',password:'test-only passphrase for C'})});
  const thirdId=(await signup.json()).id;
  const c=client(signup.headers.get('set-cookie').split(';')[0],thirdId);
  const group=(await (await a('',{name:'Trip',display:'A'})).json()).id;
  assert.ok(group);
  assert.equal((await b('/invite',{group})).status,403);
  const {code}=await (await a('/invite',{group})).json();
  assert.equal((await b('/join',{display:'B',code})).status,200);
  assert.equal((await c('/join',{display:'C',code})).status,400);
  assert.deepEqual(await (await c()).json(),[]);
  const next=await (await b('/invite',{group})).json();
  assert.equal((await c('/join',{display:'C',code:next.code})).status,200);
  const base={group,date:'2026-12-21',total:30000,title:'Lunch',id:'lunch'};
  assert.equal((await c('/record',{...base,shares:{other:30000}})).status,400);
  const bill={...base,shares:{[ownerId]:10000,[secondId]:10000,[thirdId]:10000}};
  const ride={...base,id:'ride',title:'Taxi',total:6000,shares:{[ownerId]:4000,[thirdId]:2000}};
  const results=await Promise.all([a('/record',bill),b('/record',ride)]);
  assert.deepEqual(results.map(r=>r.status),[200,200]);
  await a('/record',bill);
  const inbox=async user=> (await user('/notifications')).json();
  const key=await (await a('/notifications/key')).json();
  assert.ok(key.publicKey);
  assert.equal(key.privateKey,undefined);
  assert.equal((await a('/notifications/device',{endpoint:'https://example.test/'})).status,400);
  assert.equal((await a('/notifications/device',{endpoint:'https://fcm.googleapis.com/fcm/send/example',keys:{auth:'a'.repeat(22),p256dh:'b'.repeat(87)}})).status,204);
  const registered=await (await a('/notifications/key')).json();
  assert.equal(registered.enabled,true);
  assert.equal(registered.stale,false);
  const replacement={endpoint:'https://fcm.googleapis.com/fcm/send/new',keys:{auth:'a'.repeat(22),p256dh:'b'.repeat(87)},replaces:registered.endpointId};
  assert.equal((await b('/notifications/device',replacement)).status,409);
  assert.equal((await a('/notifications/device',replacement)).status,204);
  const renewed=await (await a('/notifications/key')).json();
  assert.notEqual(renewed.endpointId,registered.endpointId);
  assert.equal((await a('/notifications/device',replacement)).status,409);
  assert.equal((await a('/notifications/disable',{})).status,204);
  assert.equal((await a('/notifications/device',{...replacement,replaces:renewed.endpointId})).status,409);
  assert.equal((await (await a('/notifications/key')).json()).enabled,false);
  assert.equal((await inbox(a)).length,1);
  assert.equal((await inbox(b)).length,1);
  assert.equal((await inbox(c)).length,2);
  const [charge]=await inbox(b);
  assert.equal(charge.amount,10000);
  assert.equal(charge.actor,'A');
  await a('/notifications/read',{ids:[charge.id]});
  assert.equal((await inbox(b))[0].read,false);
  await b('/notifications/read',{ids:[charge.id]});
  assert.equal((await inbox(b))[0].read,true);
  const read=async()=> (await (await c()).json())[0];
  const state=await read();
  assert.equal(state.entries.length,2);
  assert.equal(state.invites,undefined);
  assert.equal(state.alerts,undefined);
  const {balances}=await import('../shared/groups.js');
  assert.equal(balances(state,ownerId)[secondId],6000);
  assert.equal(balances(state,thirdId)[secondId],-2000);
  const payment={...base,id:'pay',recipient:ownerId,total:6001};
  assert.equal((await b('/record',payment)).status,400);
  payment.total=4500;
  assert.equal((await b('/record',payment)).status,200);
  assert.equal(balances(await read(),ownerId)[secondId],6000);
  assert.equal((await inbox(a)).filter(n=>n.type==='pending').length,1);
  assert.equal((await inbox(b)).length,1);
  assert.equal((await inbox(c)).length,2);
  const confirm={group,id:'pay',status:'confirmed'};
  assert.equal((await b('/respond',confirm)).status,403);
  assert.equal((await c('/respond',confirm)).status,403);
  assert.equal((await a('/respond',confirm)).status,200);
  assert.equal((await a('/respond',confirm)).status,409);
  assert.equal((await inbox(b)).some(n=>n.type==='confirmed'),true);
  assert.equal((await inbox(a)).some(n=>n.type==='pending'),false);
  assert.equal(balances(await read(),secondId)[ownerId],-1500);
  assert.equal((await b('/record',{...payment,total:1500,id:'final'})).status,200);
  assert.equal((await a('/respond',{...confirm,id:'final'})).status,200);
  assert.equal(balances(await read(),secondId)[ownerId],0);
}

async function testInstalledSession(url,browserCookie,account,device) {
  const call = (path, cookie, app, body) => fetch(url+'/api/'+path,{
    method:body?'POST':'GET',
    headers:{cookie,origin:url,'content-type':'application/json','x-ledgerly-request':'1',
      'x-ledgerly-account':account,...(app?{'x-ledgerly-client':'installed'}:{})},
    body:JSON.stringify(body)
  });
  assert.equal((await call('notifications/device',browserCookie,false,device)).status,204);
  assert.equal((await call('auth/installed',browserCookie,false,{})).status,400);
  assert.equal((await call('auth/session',browserCookie,true)).status,401);
  // Sign out of the installed app first. Only the browser retains this endpoint.
  const first=await call('auth/installed',browserCookie,true,{});
  const initialCookie=first.headers.get('set-cookie').split(';')[0];
  const pair=browserCookie+'; '+initialCookie;
  const original=await (await call('notifications/key',pair,true)).json();
  assert.ok(original.enabled);
  const backup={...device,endpoint:'https://fcm.googleapis.com/fcm/send/secondary',backupFor:original.endpointId};
  assert.equal((await call('notifications/device',pair,false,backup)).status,409);
  assert.equal((await call('notifications/device',pair,true,{...device,backupFor:original.endpointId})).status,409);
  assert.equal((await call('notifications/device',pair,true,backup)).status,204);
  const paired=await (await call('notifications/key',pair,true)).json();
  assert.ok(paired.appEndpointId && paired.appEndpointId!==paired.endpointId);
  assert.equal(paired.endpointId,original.endpointId);
  const rotated={...device,endpoint:'https://fcm.googleapis.com/fcm/send/rotated',replaces:original.endpointId};
  assert.equal((await call('notifications/device',pair,false,rotated)).status,204);
  const afterRotation=await (await call('notifications/key',pair,true)).json();
  assert.equal(afterRotation.appEndpointId,paired.appEndpointId);
  assert.equal((await call('notifications/device',pair,true,backup)).status,409);
  assert.equal((await call('notifications/device',pair,false,device)).status,204);
  // Removing the app can lose its cookie without sending any logout request.
  const chromeOnly = async () => (await call('notifications/key',browserCookie,false)).json();
  assert.equal((await chromeOnly()).endpointId,original.endpointId);
  assert.equal((await call('notifications/disable',pair,true,{})).status,204);
  assert.equal((await chromeOnly()).enabled,false);
  assert.equal((await call('notifications/device',pair,true,device)).status,204);
  assert.equal((await chromeOnly()).endpointId,original.endpointId);
  // Simulate an old app-owned endpoint, then check the upgrade in Chrome.
  assert.equal((await call('notifications/device',initialCookie,true,device)).status,204);
  assert.equal((await chromeOnly()).enabled,false);
  assert.equal((await (await call('notifications/key',pair,false)).json()).endpointId,original.endpointId);
  assert.equal((await chromeOnly()).endpointId,original.endpointId);
  const exitApp=await call('auth/logout',pair,true,{});
  assert.equal((await exitApp.json()).keepRecovery,true);
  assert.equal((await call('ledger',pair,true)).status,401);
  assert.equal((await call('ledger',browserCookie,false)).status,200);
  const browserKey=await (await call('notifications/key',browserCookie,false)).json();
  assert.equal(browserKey.endpointId,original.endpointId);
  const marker=exitApp.headers.get('set-cookie').split(';')[0];
  assert.equal((await call('auth/installed',browserCookie+'; '+marker,true,{})).status,401);

  // On a fresh installation, exercise the opposite logout order.
  const launch=await call('auth/installed',browserCookie,true,{});
  assert.equal((await launch.json()).id,account);
  const appCookie=launch.headers.get('set-cookie').split(';')[0];
  assert.match(appCookie,/^ledgerly-app=/);
  const both=browserCookie+'; '+appCookie;
  const relaunch=await call('auth/installed',both,true,{});
  assert.equal(relaunch.headers.get('set-cookie').split(';')[0],appCookie);
  const appKey=await (await call('notifications/key',both,true)).json();
  assert.ok(appKey.enabled);
  assert.equal((await (await call('notifications/key',both,false)).json()).endpointId,appKey.endpointId);
  const signedOut=await call('auth/logout',both,false,{});
  assert.equal((await signedOut.json()).keepRecovery,true);
  assert.equal((await call('ledger',both,false)).status,401);
  assert.equal((await call('ledger',appCookie,true)).status,200);
  assert.equal((await (await call('notifications/key',appCookie,true)).json()).endpointId,appKey.endpointId);
  const logout=await call('auth/logout',appCookie,true,{});
  assert.equal(logout.status,204);
  assert.equal((await call('auth/session',appCookie,true)).status,401);
  assert.equal((await call('auth/installed',logout.headers.get('set-cookie').split(';')[0],true,{})).status,401);
}
