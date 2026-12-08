import 'dotenv/config';
import express from 'express';
import { openStore } from './store.js';
import { randomUUID } from 'node:crypto';
import { configureAuth } from './auth.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { balance } from '../shared/ledger.js';
const root=fileURLToPath(new URL('../',import.meta.url));
const dir=process.env.LEDGER_DATA_DIR || path.join(root,'.data');
const app=express();
app.disable('x-powered-by');
app.use((req,res,next)=>{
  res.set('X-Content-Type-Options','nosniff');
  res.set('X-Frame-Options','DENY');
  res.set('Referrer-Policy','no-referrer');
  if (!process.argv.includes('--dev')) res.set('Content-Security-Policy',"default-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  if (process.env.NODE_ENV==='production') res.set('Strict-Transport-Security','max-age=31536000');
  next();
});
const store=await openStore(dir);
app.get('/healthz',async(req,res)=>{
  res.set('Cache-Control','no-store');
  try {await store.ping();res.json({status:'ready'});}
  catch {res.status(503).json({status:'unavailable'});}
});
app.use('/api',express.json({limit:'64kb'}));
configureAuth(app,store);
async function mutate(owner,change){
  for(let attempt=0;attempt<8;attempt++){
    const doc=await store.ledger(owner);
    change(doc.state);
    if(await store.write(owner,doc.version,doc.state)) return doc.state;
  }
  throw Object.assign(new Error('Ledger changed. Try again.'),{status:409});
}
function check(ok,msg){if(!ok)throw Object.assign(new Error(msg),{status:400});}
const validText=(s,max)=>typeof s==='string' && !!s.trim() && s.trim().length<=max;
app.get('/api/ledger',async(req,res)=>res.json((await store.ledger(req.owner)).state));
app.post('/api/friends',async(req,res)=>res.status(201).json(await mutate(req.owner,s=>{
  const name=req.body?.name;check(validText(name,60),'Enter a name of up to 60 characters.');
  check(!s.friends.some(f=>f.name.toLowerCase()===name.trim().toLowerCase()),'This friend already exists.');
  s.friends.push({id:randomUUID(),name:name.trim(),color:s.friends.length%6});
})));
app.post('/api/entries',async(req,res)=>res.status(201).json(await mutate(req.owner,s=>{
  const {id,title,date,kind,category,shares,total,note=''}=req.body||{};
  check(validText(id,64),'Invalid entry ID.'); if(s.entries.some(e=>e.id===id))return;
  check(validText(title,100) && validText(category,40) && typeof note==='string' && note.length<=1000,'Check the description and notes.');
  check(/^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date,'Choose a valid date.');
  check(['Expense','Payment'].includes(kind),'Invalid entry type.');
  check(shares && typeof shares==='object' && !Array.isArray(shares),'Select participants.');
  const amounts=Object.entries(shares);
  check(amounts.some(([key])=>key!=='me') && amounts.every(([key,n])=>(key==='me' || s.friends.some(f=>f.id===key)) && Number.isSafeInteger(n) && n>0),'Each participant needs a positive share.');
  check(Number.isSafeInteger(total) && total<=99999999999 && amounts.reduce((a,[,n])=>a+n,0)===total,'Shares must add up to the bill total.');
  if(kind==='Payment'){const [key,n]=amounts[0];check(amounts.length===1 && key!=='me' && n<=balance(s,key),'Payment exceeds the outstanding balance.');}
  s.entries.unshift({id,title:title.trim(),date,kind,category,shares,total,note:note.trim()});
})));
app.use('/api',(req,res)=>res.sendStatus(404));
app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.type ? 'Invalid request body.' : err.status ? err.message : 'Unable to save or load your ledger.'}));
if(process.argv.includes('--dev')){
  const {createServer}=await import('vite');
  const vite=await createServer({root,server:{middlewareMode:true,hmr:false,fs:{deny:['.env','.env.*','**/.git/**','**/.data/**','**/*.sqlite*','**/server/**','**/*.pem','**/*.key']}}});
  app.use(vite.middlewares);
}else if(!process.env.RENDER){app.use(express.static(path.join(root,'dist')));app.get('/{*path}',(req,res)=>res.sendFile(path.join(root,'dist/index.html')));}
const server=app.listen(Number(process.env.PORT||5173),process.env.RENDER?'0.0.0.0':'127.0.0.1',()=>console.log('Ledgerly ready at http://127.0.0.1:'+server.address().port));


