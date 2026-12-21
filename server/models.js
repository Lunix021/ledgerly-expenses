import { Schema } from 'mongoose';

const embedded = { _id: false, id: false, strict: 'throw' };
const paise = { type: Number, required: true, min: 1, validate: Number.isSafeInteger };
const friend = new Schema({
  id: { type: String, required: true },
  name: { type: String, required: true, maxlength: 60 },
  color: { type: Number, required: true }
}, embedded);
const entry = new Schema({
  id: { type: String, required: true, maxlength: 64 },
  title: { type: String, required: true, maxlength: 100 },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  kind: { type: String, required: true, enum: ['Expense','Payment'] },
  category: { type: String, required: true, maxlength: 40 },
  shares: { type: Map, of: paise, required: true },
  total: paise,
  note: { type: String, default: '', maxlength: 1000 }
}, embedded);
const ledger = new Schema({ friends: [friend], entries: [entry] }, embedded);
const account = new Schema({
  _id: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  hash: { type: String, required: true, select: false },
  token: { type: String, index: { sparse: true }, select: false },
  expires: Number,
  devices: { type: [new Schema({ token: String, expires: Number }, embedded)], select: false },
  state: { type: ledger, required: true },
  version: { type: Number, required: true, default: 0 }
}, { versionKey: false, strict: 'throw' });
const attempt = new Schema({
  _id: String,
  count: Number,
  expires: { type: Date, expires: 0 }
}, { versionKey: false, strict: 'throw' });

account.index({ 'devices.token': 1 }, { sparse: true });
const share = new Schema({
  _id: String, owner: { type: String, index: true }, friend: String,
  guest: { type: String, default: null, index: true },
  code: { type: String, index: true }, expires: Number,
  sender: String, recipient: String, review: String, message: String, snapshot: String
}, { versionKey: false, strict: 'throw' });

export function models(connection) {
  return {
    shares: connection.model('Share', share, 'shares'),
    users: connection.model('Account', account, 'accounts'),
    attempts: connection.model('AuthAttempt', attempt, 'auth_attempts')
  };
}
