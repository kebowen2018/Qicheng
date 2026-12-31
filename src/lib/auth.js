'use strict';
/* 认证：密码哈希（scrypt，可降级 pbkdf2）、会话 Cookie、登录锁定 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const U = require('./util');
const store = require('./store');

let SECRET = '';
function secret() {
  if (SECRET) return SECRET;
  const f = path.join(store.getDataDir(), 'secret.key');
  if (fs.existsSync(f)) { SECRET = fs.readFileSync(f, 'utf8').trim(); }
  if (!SECRET) { SECRET = U.randToken(32); U.ensureDir(store.getDataDir()); fs.writeFileSync(f, SECRET, 'utf8'); }
  return SECRET;
}

function hashAlgo() {
  const s = store.getDb().settings || {};
  return s.hashAlgo === 'pbkdf2' ? 'pbkdf2' : 'scrypt';
}
function hashPassword(pw, algo) {
  const a = algo || hashAlgo();
  const salt = crypto.randomBytes(16).toString('hex');
  if (a === 'pbkdf2') {
    const h = crypto.pbkdf2Sync(String(pw), salt, 120000, 32, 'sha256').toString('hex');
    return 'pbkdf2$' + salt + '$' + h;
  }
  const h = crypto.scryptSync(String(pw), salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
  return 'scrypt$' + salt + '$' + h;
}
function verifyPassword(pw, stored) {
  if (!stored) return false;
  const parts = String(stored).split('$');
  if (parts.length !== 3) return false;
  const algo = parts[0], salt = parts[1], want = parts[2];
  let got;
  try {
    if (algo === 'pbkdf2') got = crypto.pbkdf2Sync(String(pw), salt, 120000, 32, 'sha256').toString('hex');
    else got = crypto.scryptSync(String(pw), salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
  } catch (e) { return false; }
  const a = Buffer.from(got, 'hex'), b = Buffer.from(want, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* 密码规则：至少 8 位，含字母与数字，不得与账号相同 */
function checkPasswordRule(pw, account) {
  const s = String(pw || '');
  if (s.length < 8) return '密码至少 8 位';
  if (!/[A-Za-z]/.test(s) || !/\d/.test(s)) return '密码需同时包含字母与数字';
  if (account && s.toLowerCase() === String(account).toLowerCase()) return '密码不能与账号相同';
  return '';
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach(function (kv) {
    const i = kv.indexOf('=');
    if (i > 0) out[kv.slice(0, i).trim()] = decodeURIComponent(kv.slice(i + 1).trim());
  });
  return out;
}
function sign(token) { return token + '.' + U.hmac(token, secret()).slice(0, 32); }
function unsign(val) {
  if (!val) return null;
  const i = val.lastIndexOf('.');
  if (i < 0) return null;
  const token = val.slice(0, i), sig = val.slice(i + 1);
  if (U.hmac(token, secret()).slice(0, 32) !== sig) return null;
  return token;
}

function db() { return store.getDb(); }
function sessions() { const d = db(); if (!d.sessions) d.sessions = []; return d.sessions; }

function createSession(user, keep, ip) {
  const d = db();
  const hours = (d.settings && d.settings.sessionHours) || 12;
  const days = (d.settings && d.settings.keepDays) || 7;
  const ttl = keep ? days * 24 * 3600 * 1000 : hours * 3600 * 1000;
  const token = U.randToken(32);
  sessions().push({ id: U.uid('sess'), th: U.sha256(token), userId: user.id, exp: Date.now() + ttl, ip: ip || '', at: U.nowIso() });
  pruneSessions();
  store.saveDb();
  return { token: token, cookie: sign(token), maxAge: Math.floor(ttl / 1000) };
}
function pruneSessions() {
  const now = Date.now();
  const arr = sessions();
  const keep = arr.filter(function (s) { return s.exp > now; });
  arr.length = 0; keep.forEach(function (s) { arr.push(s); });
}
function setCookie(res, cookieVal, maxAge) {
  res.setHeader('Set-Cookie', 'qc_sid=' + cookieVal + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge);
}
function clearCookie(res) { res.setHeader('Set-Cookie', 'qc_sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'); }

function currentSession(req) {
  const c = parseCookies(req);
  const token = unsign(c.qc_sid);
  if (!token) return null;
  const th = U.sha256(token);
  const arr = sessions();
  for (let i = 0; i < arr.length; i++) {
    if (arr[i].th === th) {
      if (arr[i].exp < Date.now()) { arr.splice(i, 1); store.saveDb(); return null; }
      return arr[i];
    }
  }
  return null;
}
function revokeByUser(userId) {
  const arr = sessions();
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i].userId === userId) arr.splice(i, 1);
  store.saveDb();
}
function revokeBySessionId(sid) {
  const arr = sessions();
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i].id === sid) arr.splice(i, 1);
  store.saveDb();
}
function revokeAllExceptUser(userId, keepSid) {
  const arr = sessions();
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i].userId === userId && arr[i].id !== keepSid) arr.splice(i, 1);
  store.saveDb();
}

/* 锁定记录：db.locks[account] = { fails, until, at } */
function locks() { const d = db(); if (!d.locks) d.locks = {}; return d.locks; }
function lockState(account) {
  const l = locks()[account];
  if (!l) return { fails: 0, until: 0 };
  if (l.until && l.until < Date.now()) { delete locks()[account]; store.saveDb(); return { fails: 0, until: 0 }; }
  return { fails: l.fails || 0, until: l.until || 0 };
}
function recordFail(account) {
  const d = db();
  const max = (d.settings && d.settings.lockMax) || 5;
  const mins = (d.settings && d.settings.lockMinutes) || 15;
  const l = locks()[account] || { fails: 0, until: 0 };
  l.fails += 1;
  if (l.fails >= max) { l.until = Date.now() + mins * 60 * 1000; l.fails = 0; }
  l.at = U.nowIso();
  locks()[account] = l;
  store.saveDb();
  return l;
}
function clearLock(account) { const l = locks(); if (l[account]) { delete l[account]; store.saveDb(); } }

/* 计时：首次启动跑 10 次哈希，写入 settings.hashBench，用于 RK-06 验证 */
function benchHash(algo, rounds) {
  const t0 = Date.now();
  for (let i = 0; i < (rounds || 10); i++) hashPassword('Bench#1234' + i, algo);
  return Date.now() - t0;
}

module.exports = {
  hashPassword: hashPassword, verifyPassword: verifyPassword, checkPasswordRule: checkPasswordRule,
  parseCookies: parseCookies, setCookie: setCookie, clearCookie: clearCookie,
  createSession: createSession, currentSession: currentSession, revokeByUser: revokeByUser,
  revokeBySessionId: revokeBySessionId, revokeAllExceptUser: revokeAllExceptUser,
  lockState: lockState, recordFail: recordFail, clearLock: clearLock, benchHash: benchHash,
  secret: secret, hashAlgo: hashAlgo
};
