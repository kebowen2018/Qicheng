'use strict';
/* 通用工具：Node 12 兼容（不使用 ?. ?? replaceAll 等新语法/API） */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function nowIso() { return new Date().toISOString(); }
function today() {
  const d = new Date();
  const p = function (n) { return n < 10 ? '0' + n : '' + n; };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function pad(n, w) { let s = String(n); while (s.length < w) s = '0' + s; return s; }
function uid(prefix) {
  let r = '';
  const b = crypto.randomBytes(6);
  for (let i = 0; i < b.length; i++) r += pad(b[i].toString(16), 2);
  return (prefix || 'id') + '_' + Date.now().toString(36) + r.slice(0, 6);
}
function randToken(bytes) { return crypto.randomBytes(bytes || 24).toString('hex'); }
function randPassword(len) {
  // 12 位：必含大小写字母与数字，去掉易混淆字符 0O1lI
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ', a = 'abcdefghijkmnpqrstuvwxyz', n = '23456789';
  const all = A + a + n;
  const out = [A[crypto.randomInt ? crypto.randomInt(A.length) : Math.floor(Math.random() * A.length)],
    a[Math.floor(Math.random() * a.length)], n[Math.floor(Math.random() * n.length)]];
  while (out.length < len) out.push(all[Math.floor(Math.random() * all.length)]);
  // 洗牌
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = out[i]; out[i] = out[j]; out[j] = t;
  }
  return out.join('');
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}
function writeJsonAtomic(file, obj) {
  const dir = path.dirname(file);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}
function ensureDir(dir) { if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true }); }
function csvEscape(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCsv(rows) { return '\ufeff' + rows.map(function (r) { return r.map(csvEscape).join(','); }).join('\r\n'); }
function trimStr(v, max) { return String(v === null || v === undefined ? '' : v).trim().slice(0, max || 4000); }
function isDateStr(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')); }
function sha256(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }
function hmac(s, secret) { return crypto.createHmac('sha256', secret).update(String(s)).digest('hex'); }

module.exports = {
  nowIso: nowIso, today: today, pad: pad, uid: uid, randToken: randToken, randPassword: randPassword,
  readJson: readJson, writeJsonAtomic: writeJsonAtomic, ensureDir: ensureDir,
  toCsv: toCsv, csvEscape: csvEscape, trimStr: trimStr, isDateStr: isDateStr, sha256: sha256, hmac: hmac
};
