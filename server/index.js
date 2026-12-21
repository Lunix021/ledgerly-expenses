import { configureNotifications } from './notifications.js';
import { configureGroups } from './groups.js';
import { configureSharing } from './sharing.js';
import 'dotenv/config';
import express from 'express';
import { openStore } from './store.js';
import { addEntry, addFriend } from './ledger.js';
import { configureAuth } from './auth.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const dir = process.env.LEDGER_DATA_DIR || path.join(root, '.data');
const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'no-referrer');
  if (!process.argv.includes('--dev'))
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
  if (process.env.NODE_ENV === 'production')
    res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});
const store = await openStore(dir);
app.get('/health', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ status: 'ok' });
});
app.get('/healthz', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    await store.ping();
    res.json({ status: 'ready' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});
app.use('/api', express.json({ limit: '64kb' }));
configureAuth(app, store);
configureSharing(app, store);
configureGroups(app, store, configureNotifications(app, store));
function saveChange(change) {
  return async (req, res) => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const { state, version } = await store.ledger(req.owner);
      change(state, req.body);
      if (await store.write(req.owner, version, state)) return res.status(201).json(state);
    }
    res.status(409).json({ error: 'Ledger changed. Try again.' });
  };
}
app.get('/api/ledger', async (req, res) => {
  const since = Number(req.query.since);
  if (Number.isSafeInteger(since) && await store.current(req.owner, since)) return res.sendStatus(204);
  const { state, version } = await store.ledger(req.owner);
  res.json(req.query.since === undefined ? state : { state, version });
});
app.post('/api/friends', saveChange(addFriend));
app.post('/api/entries', saveChange(addEntry));
app.use('/api', (req, res) => res.sendStatus(404));
app.use((err, req, res, next) =>
  res
    .status(err.status || 500)
    .json({
      error: err.type
        ? 'Invalid request body.'
        : err.status
          ? err.message
          : 'Unable to save or load your ledger.',
    }),
);
if (process.argv.includes('--dev')) {
  const { createServer } = await import('vite');
  const vite = await createServer({
    root,
    server: {
      middlewareMode: true,
      hmr: false,
      fs: {
        deny: [
          '.env',
          '.env.*',
          '**/.git/**',
          '**/.data/**',
          '**/*.sqlite*',
          '**/server/**',
          '**/*.pem',
          '**/*.key',
        ],
      },
    },
  });
  app.use(vite.middlewares);
} else if (!process.env.RENDER) {
  app.use(express.static(path.join(root, 'dist')));
  app.get('/{*path}', (req, res) => res.sendFile(path.join(root, 'dist/index.html')));
}
const server = app.listen(
  Number(process.env.PORT || 5173),
  process.env.RENDER ? '0.0.0.0' : '127.0.0.1',
  () => console.log('Ledgerly ready at http://127.0.0.1:' + server.address().port),
);

// Use the public route so the request reaches Render's ingress while the instance is running.
if (process.env.RENDER && process.env.RENDER_EXTERNAL_URL) {
  const healthUrl = new URL('/health', process.env.RENDER_EXTERNAL_URL);
  const timer = setInterval(async () => {
    try {
      const response = await fetch(healthUrl, { signal: AbortSignal.timeout(10_000) });
      await response.body?.cancel();
      if (!response.ok) console.warn('Health ping returned HTTP', response.status);
    } catch (error) {
      console.warn('Health ping failed:', error.message);
    }
  }, 60_000);
  timer.unref();
  server.once('close', () => clearInterval(timer));
}
