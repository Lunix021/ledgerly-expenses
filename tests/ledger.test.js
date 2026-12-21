import test from 'node:test';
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
   await stop();await start();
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
   cookie=login.headers.get('set-cookie').split(';')[0];
   assert.equal(balance(await (await fetch(url+'/api/ledger',{headers:{cookie}})).json(),id),250);
   assert.equal((await fetch(url+'/api/ledger',{headers:{cookie:ownerCookie}})).status,200);
   account=ownerId;
   assert.equal((await post('auth/logout',{})).status,204);
   assert.equal((await fetch(url+'/api/ledger',{headers:{cookie}})).status,401);
   assert.equal((await fetch(url+'/api/ledger',{headers:{cookie:ownerCookie}})).status,200);
   for(let attempt=0;attempt<12;attempt++){
     await post('auth/login',{...credentials,password:'incorrect password'});
   }
   assert.equal((await post('auth/login',credentials)).status,429);
   assert.equal(state.entries.filter(e=>e.id==='testbill').length,1);
 }finally{await stop();await rm(dir,{recursive:true,force:true});}
});


