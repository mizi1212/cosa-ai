// ═══════════════════════════════════════════════════════════
// COSA AI — قاعدة بيانات MongoDB سحابية متوافقة مع Vercel
// ═══════════════════════════════════════════════════════════
const mongoose = require('mongoose');
const crypto = require('crypto');

const MONGODB_URI = process.env.MONGODB_URI || "mongodb+srv://mizi00480_db_user:n8FC8AhvQSmKmb9R@cluster0.qcx5rfo.mongodb.net/?retryWrites=true&w=majority";

mongoose.connect(MONGODB_URI)
  .then(() => console.log('✅ تم الاتصال بقاعدة بيانات MongoDB بنجاح!'))
  .catch(err => console.error('❌ خطأ في الاتصال بقاعدة البيانات:', err));

const userSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  email: { type: String, lowercase: true, trim: true, default: null },
  name: { type: String, trim: true, default: '' },
  passwordHash: { type: String, default: null },
  admin: { type: Boolean, default: false },
  plan: { type: String, default: 'free' },
  proExpiresAt: { type: Date, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() }
});

const chatSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  userId: { type: String, required: true, index: true },
  title: { type: String, default: 'محادثة جديدة' },
  messages: { type: Array, default: [] },
  createdAt: { type: String, default: () => new Date().toISOString() },
  updatedAt: { type: String, default: () => new Date().toISOString() }
});

const codeSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true },
  plan: String,
  days: Number,
  createdAt: String,
  usedBy: { type: String, default: null },
  usedAt: { type: String, default: null },
  revoked: { type: Boolean, default: false }
});

const transactionSchema = new mongoose.Schema({
  id: String,
  userId: String,
  type: String,
  source: String,
  code: String,
  days: Number,
  at: String
});

const usageSchema = new mongoose.Schema({
  key: { type: String, unique: true },
  count: { type: Number, default: 0 }
});

const User = mongoose.model('User', userSchema);
const Chat = mongoose.model('Chat', chatSchema);
const Code = mongoose.model('Code', codeSchema);
const Transaction = mongoose.model('Transaction', transactionSchema);
const Usage = mongoose.model('Usage', usageSchema);

const uid = () => crypto.randomBytes(12).toString('hex');
const now = () => new Date().toISOString();

async function findUserByEmail(email) {
  const target = String(email || '').toLowerCase();
  if (!target) return null;
  return await User.findOne({ email: target });
}

async function findUserById(id) {
  return await User.findOne({ id });
}

async function createUser({ email, name, passwordHash, admin }) {
  const user = new User({
    id: uid(),
    email: String(email).toLowerCase().trim(),
    name: String(name).trim(),
    passwordHash,
    admin: !!admin,
    plan: 'free',
    proExpiresAt: null,
    createdAt: now()
  });
  await user.save();
  return user.toObject();
}

async function updateUser(id, patch) {
  return await User.findOneAndUpdate({ id }, { $set: patch }, { new: true });
}

async function getGuest(deviceId) {
  let g = await User.findOne({ id: 'guest:' + deviceId });
  if (!g) {
    g = new User({
      id: 'guest:' + deviceId,
      email: null,
      name: 'ضيف',
      guest: true,
      plan: 'free',
      proExpiresAt: null,
      createdAt: now()
    });
    await g.save();
  }
  return g.toObject();
}

async function isPro(user) {
  if (!user || user.plan !== 'pro' || !user.proExpiresAt) return false;
  if (new Date(user.proExpiresAt) < new Date()) {
    await User.updateOne({ id: user.id }, { plan: 'free' });
    return false;
  }
  return true;
}

async function activatePro(user, days, source, code) {
  const base = (await isPro(user) ? new Date(user.proExpiresAt) : new Date());
  base.setDate(base.getDate() + days);
  await User.updateOne({ id: user.id }, { plan: 'pro', proExpiresAt: base });
  
  const tx = new Transaction({ id: uid(), userId: user.id, type: 'activation', source, code: code || null, days, at: now() });
  await tx.save();
  return await User.findOne({ id: user.id });
}

function todayKey() { return new Date().toISOString().slice(0, 10); }

async function getUsage(userId) {
  const k = todayKey() + ':' + userId;
  let u = await Usage.findOne({ key: k });
  return u ? u.count : 0;
}

async function incrementUsage(userId) {
  const k = todayKey() + ':' + userId;
  let u = await Usage.findOneAndUpdate(
    { key: k },
    { $inc: { count: 1 } },
    { upsert: true, new: true }
  );
  return u.count;
}

async function userChats(userId) {
  const chats = await Chat.find({ userId }).sort({ updatedAt: -1 });
  return chats.map(c => ({ id: c.id, title: c.title, updatedAt: c.updatedAt, messageCount: c.messages.length }));
}

async function findChat(userId, chatId) {
  return await Chat.findOne({ id: chatId, userId });
}

async function createChat(userId, title) {
  const chat = new Chat({
    id: uid(),
    userId,
    title: title || 'محادثة جديدة',
    messages: [],
    createdAt: now(),
    updatedAt: now()
  });
  await chat.save();
  return chat.toObject();
}

async function appendMessages(chatId, msgs) {
  const chat = await Chat.findOne({ id: chatId });
  if (!chat) return null;
  chat.messages.push(...msgs);
  chat.updatedAt = now();
  await chat.save();
  return chat.toObject();
}

async function renameChat(userId, chatId, title) {
  const newTitle = String(title).trim().slice(0, 80);
  return await Chat.findOneAndUpdate({ id: chatId, userId }, { title: newTitle, updatedAt: now() }, { new: true });
}

async function deleteChat(userId, chatId) {
  const res = await Chat.deleteOne({ id: chatId, userId });
  return res.deletedCount > 0;
}

async function deleteAllChats(userId) {
  await Chat.deleteMany({ userId });
}

function autoTitle(firstUserText) {
  const t = String(firstUserText).replace(/\s+/g, ' ').trim();
  return (t.length > 42 ? t.slice(0, 42) + '…' : t) || 'محادثة جديدة';
}

async function generateCode(plan, days) {
  const raw = crypto.randomBytes(6).toString('hex').toUpperCase();
  const prefix = plan === 'vip' ? 'VIP' : plan === 'yearly' ? 'Y' : 'M';
  const codeStr = `COSA-${prefix}-${raw}`;
  const newCode = new Code({ code: codeStr, plan, days, createdAt: now(), usedBy: null, usedAt: null, revoked: false });
  await newCode.save();
  return codeStr;
}

async function redeemCode(user, codeStr) {
  const c = await Code.findOne({ code: codeStr });
  if (!c) return { ok: false, error: 'الكود غير صحيح' };
  if (c.revoked) return { ok: false, error: 'هذا الكود ملغى' };
  if (c.usedBy) return { ok: false, error: 'هذا الكود مستخدم بالفعل' };
  
  c.usedBy = user.id;
  c.usedAt = now();
  await c.save();
  
  await activatePro(user, c.days, 'code', codeStr);
  return { ok: true, days: c.days, plan: c.plan };
}

async function stats() {
  const realUsersCount = await User.countDocuments({ guest: { $ne: true } });
  const guestsCount = await User.countDocuments({ guest: true });
  const msgCountAgg = await Chat.aggregate([{ $project: { count: { $size: "$messages" } } }, { $group: { _id: null, total: { $sum: "$count" } } }]);
  const msgCount = msgCountAgg[0] ? msgCountAgg[0].total : 0;
  const chatsCount = await Chat.countDocuments();
  const totalCodes = await Code.countDocuments();
  const usedCodes = await Code.countDocuments({ usedBy: { $ne: null } });
  
  return {
    users: realUsersCount,
    guests: guestsCount,
    activePro: 0,
    messages: msgCount,
    chats: chatsCount,
    codes: { total: totalCodes, used: usedCodes },
    todayUsage: 0
  };
}

function save() { return Promise.resolve(); }

module.exports = {
  save, uid, now,
  findUserByEmail, findUserById, createUser, updateUser, getGuest,
  isPro, activatePro,
  getUsage, incrementUsage,
  userChats, findChat, createChat, appendMessages, renameChat, deleteChat, deleteAllChats, autoTitle,
  generateCode, redeemCode, stats
};
