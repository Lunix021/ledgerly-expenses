import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { models } from './models.js';
import { empty } from '../shared/ledger.js';

export async function openStore(dir) {
  if (process.env.MONGODB_URI) {
    const connection = await mongoose.createConnection(process.env.MONGODB_URI, {
      dbName: process.env.MONGODB_DB || 'ledgerly',
      serverSelectionTimeoutMS: 3000, socketTimeoutMS: 4000, bufferCommands: false
    }).asPromise();
    const { users, attempts } = models(connection);
    await Promise.all([users.init(), attempts.init()]);
    return {
      ping: () => connection.db.command({ ping: 1 }),
      async register(user) {
        try { await users.create({ ...user, state: empty(), version: 0 }); return true; }
        catch (e) { if (e.code === 11000) return false; throw e; }
      },
      byEmail: email => users.findOne({ email }).select('email +hash').lean(),
      session: token => users.findOne({ token, expires: { $gt: Date.now() } }).select('email').lean(),
      login: (id, token, expires) => users.updateOne({ _id: id }, { $set: { token, expires } }),
      logout: token => users.updateOne({ token }, { $unset: { token: '', expires: '' } }),
      async countAttempt(key, expires) {
        const doc = await attempts.findOneAndUpdate({ _id: key }, { $inc: { count: 1 }, $setOnInsert: { expires: new Date(expires) } }, { upsert: true, returnDocument: 'after' });
        return doc.count;
      },
      async ledger(id) { return (await users.findById(id).select('state version').lean()); },
      async write(id, version, state) {
        return (await users.updateOne({ _id: id, version }, { $set: { state }, $inc: { version: 1 } }, {runValidators:true})).modifiedCount === 1;
      }
    };
  }
  if (process.env.NODE_ENV === 'production' || process.env.RENDER) throw Error('Production requires MONGODB_URI.');
  await mkdir(dir, { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'accounts.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY,email TEXT UNIQUE,hash TEXT,token TEXT,expires INTEGER,state TEXT,version INTEGER DEFAULT 0);
    CREATE INDEX IF NOT EXISTS session_token ON users(token);
    CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, count INTEGER, expires INTEGER);`);
  return {
    ping: () => db.prepare('SELECT 1').get(),
    register: u => db.prepare('INSERT OR IGNORE INTO users(id,email,hash,token,expires,state) VALUES(?,?,?,?,?,?)').run(u._id,u.email,u.hash,u.token,u.expires,JSON.stringify(empty())).changes === 1,
    byEmail: email => db.prepare('SELECT id AS _id,email,hash FROM users WHERE email=?').get(email),
    session: token => db.prepare('SELECT id AS _id,email FROM users WHERE token=? AND expires>?').get(token,Date.now()),
    login: (id,token,expires) => db.prepare('UPDATE users SET token=?,expires=? WHERE id=?').run(token,expires,id),
    logout: token => db.prepare('UPDATE users SET token=NULL,expires=NULL WHERE token=?').run(token),
    countAttempt(key, expires) {
      db.prepare('DELETE FROM attempts WHERE expires<=?').run(Date.now());
      return db.prepare('INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count').get(key,expires).count;
    },
    ledger(id) {
      const row = db.prepare('SELECT state,version FROM users WHERE id=?').get(id);
      return { version: row.version, state: JSON.parse(row.state) };
    },
    write: (id,version,state) => db.prepare('UPDATE users SET state=?,version=version+1 WHERE id=? AND version=?').run(JSON.stringify(state),id,version).changes === 1
  };
}

