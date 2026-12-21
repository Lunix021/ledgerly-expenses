import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const digest = value => createHash('sha256').update(value).digest('hex');
// Browsers cap persistent cookies. Renew on each authenticated session check.
const cookieLifetime = 400 * 24 * 60 * 60 * 1000;
const production = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);
const cookie = production ? '__Host-ledgerly' : 'ledgerly';
const options = { httpOnly: true, secure: production, sameSite: 'strict', path: '/' };
const failure = (status, message) => Object.assign(new Error(message), { status, publicMessage: message });
const key = (password, salt) => derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
const dummySalt = randomBytes(16).toString('hex');
const dummyHash = Buffer.alloc(64);
function cookieValue(req) {
  const value = (req.get('cookie') || '').split(';').map(c => c.trim()).find(c => c.startsWith(cookie+'='))?.slice(cookie.length+1);
  return /^[a-f0-9]{64}$/.test(value || '') ? value : null;
}
export function configureAuth(app, store) {
  const frontend = process.env.APP_ORIGIN;
  if (production && (!frontend || !frontend.startsWith('https://') || new URL(frontend).origin !== frontend)) throw Error('Set APP_ORIGIN to the exact HTTPS frontend origin.');
  app.use('/api', (req,res,next) => {
    res.set('Cache-Control','private, no-store');
    if (!['GET','HEAD'].includes(req.method)) {
      const origin = req.get('origin');
      const local = !production && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || '') && new URL(origin).host === req.get('host');
      if (!(local || (frontend && origin === frontend)) || req.get('x-ledgerly-request') !== '1' || !req.is('application/json')) return res.status(403).json({error:'Request origin or format rejected.'});
    }
    next();
  });
  let hashing = 0;
  for (const action of ['signup','login']) {
    app.post('/api/auth/'+action, async (req,res) => {
      const {email:input,password} = req.body || {};
      const email = typeof input === 'string' ? input.trim().toLowerCase() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || typeof password !== 'string' || !password.length || password.length > 128) throw failure(400,'Enter a valid email and password (up to 128 characters).');
      if (action === 'signup' && password.length < 15) throw failure(400,'Use a password of at least 15 characters.');
      const window = 15*60*1000;
      const bucket = Math.floor(Date.now()/window);
      const expiry = (bucket+1)*window;
      // Bound total expensive operations behind proxies without trusting client-supplied IPs.
      for (const [scope,max] of [['service',300],[action+':'+digest(email),12]]) {
        if (await store.countAttempt(bucket+':'+scope,expiry)>max) {
          res.set('Retry-After',String(Math.ceil((expiry-Date.now())/1000)));
          throw failure(429,'Too many attempts. Please try again later.');
        }
      }
      if (hashing>=3) throw failure(429,'Sign-in is busy. Please try again shortly.');
      hashing++;
      try {
        const raw = randomBytes(32).toString('hex');
        const token = digest(raw);
        let id;
        if (action==='signup') {
          const salt = randomBytes(16).toString('hex');
          const hash = salt+':'+(await key(password,salt)).toString('hex');
          id = randomUUID();
          if (!await store.register({_id:id,email,hash,token})) throw failure(409,'Unable to create an account with those details.');
        } else {
          const user = await store.byEmail(email);
          const [salt,hash] = user?.hash.split(':') || [];
          const actual = await key(password,salt || dummySalt);
          if (!timingSafeEqual(actual,hash ? Buffer.from(hash,'hex') : dummyHash) || !user) throw failure(401,'Incorrect email or password.');
          id = user._id;
          await store.login(id,token);
        }
        res.cookie(cookie,raw,{...options,maxAge:cookieLifetime}).status(action==='signup'?201:200).json({id,email});
      } finally { hashing--; }
    });
  }
  app.use('/api', async (req,res,next)=>{
    const raw = cookieValue(req);
    const token = raw && digest(raw);
    const user = token && await store.session(token);
    if (!user) return res.status(401).json({error:'Please sign in.'});
    if ((req.method!=='GET' || req.get('x-ledgerly-account')) && req.get('x-ledgerly-account') !== user._id) return res.status(409).json({error:'Your account changed. Reload this page.'});
    req.owner = user._id;
    req.account = {id:user._id,email:user.email};
    req.sessionToken = token;
    next();
  });
  app.get('/api/auth/session', (req, res) => {
    res.cookie(cookie, cookieValue(req), { ...options, maxAge: cookieLifetime }).json(req.account);
  });
  app.post('/api/auth/logout',async(req,res)=>{
    await store.logout(req.sessionToken);
    await store.unsubscribe(req.sessionToken);
    res.clearCookie(cookie,options).sendStatus(204);
  });
}
