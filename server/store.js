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
    const { users, attempts, shares, groups, devices, signing } = models(connection);
    await Promise.all([users.init(), attempts.init(), shares.init(), groups.init(), devices.init(), signing.init()]);
    // Upgrade only unexpired legacy sessions. Never revive an expired credential.
    const now = Date.now();
    await Promise.all([
      users.updateMany({ expires: { $gt: now } }, { $unset: { expires: 1 } }),
      users.updateMany({ 'devices.expires': { $gt: now } },
        { $unset: { 'devices.$[active].expires': 1 } },
        { arrayFilters: [{ 'active.expires': { $gt: now } }] }),
      // The legacy TTL index ignores registrations without an expiry field.
      devices.updateMany({ expires: { $gt: new Date(now) } }, { $unset: { expires: 1 } })
    ]);
    return {
      pushKeys: keys => signing.findOneAndUpdate({ _id: 'vapid' }, { $setOnInsert: keys },
        { upsert: true, returnDocument: 'after' }).lean(),
      transferPush: (account, from, to) =>
        devices.updateMany({ account, session: from }, { $set: { session: to } }),
      pushDevice: session => devices.findOne({ session }).select('_id stale backup').lean(),
      setBackup: async (session, id, backup) => (await devices.updateOne(
        { _id: id, session }, { $set: { backup } }
      )).matchedCount,
      invalidate: (d, backup) => devices.updateOne(
        { _id: d._id, session: d.session, ...(backup && { 'backup.id': d.backup.id }) },
        { $set: { [backup ? 'backup.stale' : 'stale']: true } }
      ),
      subscribe: doc => devices.replaceOne({ _id: doc._id }, doc, { upsert: true }),
      removeOtherDevices: (session, id) => devices.deleteMany({ session, _id: { $ne: id } }),
      unsubscribe: session => devices.deleteMany({ session }),
      devicesFor: accounts => devices.find({ account: { $in: accounts } }).lean(),
      inbox: account => groups.aggregate([
        { $match: { 'members.account': account } },
        { $project: { name: 1, alerts: { $filter: { input: '$alerts', as: 'a', cond: { $eq: ['$a.account', account] } } } } }
      ]),
      markRead: (account, ids) => groups.updateMany(
        { 'members.account': account, alerts: { $elemMatch: { account, id: { $in: ids }, read: false } } },
        { $set: { 'alerts.$[item].read': true }, $inc: { version: 1 } },
        { arrayFilters: [{ 'item.account': account, 'item.id': { $in: ids } }] }
      ),
      createGroup: group => groups.create(group),
      groupsFor: account => groups.find({ 'members.account': account }).select('-invites -alerts').lean(),
      groupByCode: hash => groups.findOne({ 'invites.hash': hash }).lean(),
      groupById: id => groups.findById(id).lean(),
      async saveGroup({ _id, version, ...data }) {
        const result = await groups.updateOne({ _id, version },
          { $set: data, $inc: { version: 1 } }, { runValidators: true });
        return result.modifiedCount === 1;
      },
      statesFor: async ids => new Map((await users.find({ _id: { $in: ids } })
        .select('state').lean()).map(user => [user._id, user.state])),
      current: (id, version) => users.exists({ _id: id, version }),
      sharesFor: id => shares.find({ $or: [{ owner: id }, { guest: id }] }).lean(),
      invite: doc => shares.create(doc),
      claim: (code, guest, recipient) => shares.findOneAndUpdate(
        { code, guest: null, owner: { $ne: guest }, expires: { $gt: Date.now() } },
        { $set: { guest, recipient }, $unset: { code: 1 } }
      ).lean(),
      revoke: (id, owner) => shares.deleteOne({ _id: id, owner }),
      review: async (id, guest, data) =>
        (await shares.updateOne({ _id: id, guest }, { $set: data })).matchedCount,
      ping: () => connection.db.command({ ping: 1 }),
      async register(user) {
        try { await users.create({ ...user, state: empty(), version: 0 }); return true; }
        catch (e) { if (e.code === 11000) return false; throw e; }
      },
      byEmail: email => users.findOne({ email }).select('email +hash').lean(),
      session: token => users.findOne({ $or: [
        { token, expires: null },
        { devices: { $elemMatch: { token, expires: null } } }
      ] }).select('email').lean(),
      login: (id, token) => users.updateOne({ _id: id }, { $push: { devices: { token } } }),
      logout: token => Promise.all([
        users.updateOne({ token }, { $unset: { token: '', expires: '' } }),
        users.updateOne({ 'devices.token': token }, { $pull: { devices: { token } } })
      ]),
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
    CREATE TABLE IF NOT EXISTS devices (token TEXT PRIMARY KEY,id TEXT,expires INTEGER);
    CREATE TABLE IF NOT EXISTS push_keys (id INTEGER PRIMARY KEY,data TEXT);
    CREATE TABLE IF NOT EXISTS push_devices (id TEXT PRIMARY KEY,session TEXT,data TEXT);
    CREATE TABLE IF NOT EXISTS ledger_groups (id TEXT PRIMARY KEY,version INTEGER,data TEXT);
    CREATE TABLE IF NOT EXISTS shares (_id TEXT PRIMARY KEY,owner TEXT,friend TEXT,guest TEXT,code TEXT,expires INTEGER,sender TEXT,recipient TEXT,review TEXT,message TEXT,snapshot TEXT);
    CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, count INTEGER, expires INTEGER);`);
  const now = Date.now();
  db.prepare('UPDATE users SET expires=NULL WHERE expires>?').run(now);
  db.prepare('UPDATE devices SET expires=NULL WHERE expires>?').run(now);
  return {
    pushKeys(keys) {
      db.prepare('INSERT OR IGNORE INTO push_keys VALUES(1,?)').run(JSON.stringify(keys));
      return JSON.parse(db.prepare('SELECT data FROM push_keys WHERE id=1').get().data);
    },
    transferPush: (account, from, to) => db.prepare(
      "UPDATE push_devices SET session=?,data=json_set(data,'$.session',?) WHERE session=? AND json_extract(data,'$.account')=?"
    ).run(to,to,from,account),
    pushDevice: session => JSON.parse(db.prepare('SELECT data FROM push_devices WHERE session=?').get(session)?.data || 'null'),
    setBackup: (session, id, backup) => db.prepare(
      "UPDATE push_devices SET data=json_set(data,'$.backup',json(?)) WHERE id=? AND session=?"
    ).run(JSON.stringify(backup),id,session).changes,
    invalidate: (d, backup) => db.prepare(
      "UPDATE push_devices SET data=json_set(data,?,json('true')) WHERE id=? AND session=? AND (? IS NULL OR json_extract(data,'$.backup.id')=?)"
    ).run(backup ? '$.backup.stale' : '$.stale', d._id, d.session, backup ? d.backup.id : null, d.backup?.id || null),
    subscribe: d => db.prepare('INSERT OR REPLACE INTO push_devices VALUES(?,?,?)').run(d._id,d.session,JSON.stringify(d)),
    removeOtherDevices: (session, id) => db.prepare('DELETE FROM push_devices WHERE session=? AND id<>?').run(session,id),
    unsubscribe: session => db.prepare('DELETE FROM push_devices WHERE session=?').run(session),
    devicesFor: accounts => db.prepare('SELECT data FROM push_devices').all().map(r => JSON.parse(r.data)).filter(d => accounts.includes(d.account)),
    inbox(account) { return this.groupsFor(account); },
    markRead(account, ids) {
      for (const g of this.groupsFor(account)) {
        const matches = (g.alerts || []).filter(a => a.account === account && ids.includes(a.id));
        for (const a of matches) a.read = true;
        if (matches.length) this.saveGroup(g);
      }
    },
    createGroup: g => db.prepare('INSERT INTO ledger_groups VALUES(?,?,?)').run(g._id,g.version,JSON.stringify(g)),
    groupsFor: account => db.prepare("SELECT data FROM ledger_groups WHERE EXISTS (SELECT 1 FROM json_each(data,'$.members') WHERE json_extract(value,'$.account')=?)").all(account).map(row => JSON.parse(row.data)),
    groupByCode: hash => JSON.parse(db.prepare("SELECT data FROM ledger_groups WHERE EXISTS (SELECT 1 FROM json_each(data,'$.invites') WHERE json_extract(value,'$.hash')=?)").get(hash)?.data || 'null'),
    groupById: id => JSON.parse(db.prepare('SELECT data FROM ledger_groups WHERE id=?').get(id)?.data || 'null'),
    saveGroup: g => db.prepare('UPDATE ledger_groups SET version=version+1,data=? WHERE id=? AND version=?').run(JSON.stringify({...g,version:g.version+1}),g._id,g.version).changes === 1,
    statesFor: ids => new Map(ids.map(id => [id, JSON.parse(db.prepare('SELECT state FROM users WHERE id=?').get(id).state)])),
    current: (id, version) => db.prepare('SELECT 1 FROM users WHERE id=? AND version=?').get(id, version),
    sharesFor: id => db.prepare('SELECT * FROM shares WHERE owner=? OR guest=?').all(id,id),
    invite: d => db.prepare('INSERT INTO shares(_id,owner,friend,code,expires,sender) VALUES(?,?,?,?,?,?)').run(d._id,d.owner,d.friend,d.code,d.expires,d.sender),
    claim: (code,guest,recipient) => db.prepare('UPDATE shares SET guest=?,recipient=?,code=NULL WHERE code=? AND guest IS NULL AND owner<>? AND expires>? RETURNING *').get(guest,recipient,code,guest,Date.now()),
    revoke: (id,owner) => db.prepare('DELETE FROM shares WHERE _id=? AND owner=?').run(id,owner),
    review: (id,guest,d) => db.prepare('UPDATE shares SET review=?,message=?,snapshot=? WHERE _id=? AND guest=?').run(d.review,d.message,d.snapshot,id,guest).changes,
    ping: () => db.prepare('SELECT 1').get(),
    register: u => db.prepare('INSERT OR IGNORE INTO users(id,email,hash,token,expires,state) VALUES(?,?,?,?,?,?)').run(u._id,u.email,u.hash,u.token,null,JSON.stringify(empty())).changes === 1,
    byEmail: email => db.prepare('SELECT id AS _id,email,hash FROM users WHERE email=?').get(email),
    session: token => db.prepare('SELECT id AS _id,email FROM users WHERE token=? AND expires IS NULL UNION SELECT users.id AS _id,email FROM devices JOIN users ON users.id=devices.id WHERE devices.token=? AND devices.expires IS NULL').get(token,token),
    login: (id,token) => db.prepare('INSERT INTO devices VALUES(?,?,NULL)').run(token,id),
    logout(token) {
      db.prepare('DELETE FROM devices WHERE token=?').run(token);
      db.prepare('UPDATE users SET token=NULL,expires=NULL WHERE token=?').run(token);
    },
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

