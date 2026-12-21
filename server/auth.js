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
const appCookie = cookie + '-app';
const installed = req => req.get('x-ledgerly-client') === 'installed';
const cookieName = req => installed(req) ? appCookie : cookie;
const sessionDigest = (raw, name) => digest(name === appCookie ? 'app:' + raw : raw);
function cookieValue(req, name = cookieName(req)) {
  const value = (req.get('cookie') || '').split(';').map(c => c.trim()).find(c => c.startsWith(name+'='))?.slice(name.length+1);
  return value;
}
function sessionToken(req, name = cookieName(req)) {
  const value = cookieValue(req, name);
  return /^[a-f0-9]{64}$/.test(value || '') ? sessionDigest(value, name) : null;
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
  // Only a foreground launch can initialize an independent installed session.
  // An explicit app logout leaves a marker to prevent automatic sign-in on relaunch.
  app.post('/api/auth/installed', async (req, res) => {
    if (!installed(req)) return res.sendStatus(400);
    const existing = sessionToken(req);
    const user = existing && await store.session(existing);
    if (user) return res.cookie(appCookie, cookieValue(req), { ...options, maxAge: cookieLifetime })
      .json({ id: user._id, email: user.email });
    if (cookieValue(req, appCookie)) return res.sendStatus(401);
    const browser = sessionToken(req, cookie);
    const source = browser && await store.session(browser);
    if (!source) return res.sendStatus(401);
    const raw = randomBytes(32).toString('hex');
    const token = sessionDigest(raw, appCookie);
    await store.login(source._id, token);
    res.cookie(appCookie, raw, { ...options, maxAge: cookieLifetime })
      .json({ id: source._id, email: source.email });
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
        const token = sessionDigest(raw, cookieName(req));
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
        const appToken = !installed(req) && sessionToken(req, appCookie);
        if (appToken && (await store.session(appToken))?._id === id)
          await store.transferPush(id, appToken, token);
        res.cookie(cookieName(req),raw,{...options,maxAge:cookieLifetime}).status(action==='signup'?201:200).json({id,email});
      } finally { hashing--; }
    });
  }
  app.use('/api', async (req,res,next)=>{
    const token = sessionToken(req);
    const user = token && await store.session(token);
    if (!user) return res.status(401).json({error:'Please sign in.'});
    if ((req.method!=='GET' || req.get('x-ledgerly-account')) && req.get('x-ledgerly-account') !== user._id) return res.status(409).json({error:'Your account changed. Reload this page.'});
    req.owner = user._id;
    req.account = {id:user._id,email:user.email};
    req.sessionToken = token;
    // Uninstalling a PWA does not call logout. Keep the shared endpoint on
    // the browser session whenever both sessions belong to this account.
    req.pushSession = token;
    if (req.path.startsWith('/notifications/')) {
      const other = sessionToken(req, installed(req) ? cookie : appCookie);
      if (other && (await store.session(other))?._id === user._id) {
        req.pushSession = installed(req) ? other : token;
        // Upgrade existing app-owned registrations on the next device check.
        if (req.path === '/notifications/key') {
          const appToken = installed(req) ? token : other;
          await store.transferPush(req.owner, appToken, req.pushSession);
        }
      }
    }
    next();
  });
  app.get('/api/auth/session', (req, res) => {
    res.cookie(cookieName(req), cookieValue(req), { ...options, maxAge: cookieLifetime }).json(req.account);
  });
  app.post('/api/auth/logout',async(req,res)=>{
    const other = sessionToken(req, installed(req) ? cookie : appCookie);
    const remaining = other && await store.session(other);
    if (remaining?._id === req.owner) {
      await store.transferPush(req.owner, req.sessionToken, other);
    }
    await store.logout(req.sessionToken);
    await store.unsubscribe(req.sessionToken);
    if (installed(req)) res.cookie(appCookie, 'signed-out', { ...options, maxAge: cookieLifetime });
    else res.clearCookie(cookie, options);
    if (remaining && await store.pushDevice(other)) return res.json({ keepRecovery: true });
    res.sendStatus(204);
  });
}
