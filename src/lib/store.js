'use strict';
/* 存储层：全局库 data/db.json + 每项目 data/projects/<id>.json，原子写 */
const fs = require('fs');
const path = require('path');
const U = require('./util');
const events = require('./events');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PROJ_DIR = path.join(DATA_DIR, 'projects');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const ATTACH_DIR = path.join(DATA_DIR, 'attachments');

let db = null;
const projCache = {};

function defaultDb() {
  return {
    version: 1,
    users: [],
    roles: [],
    projects: [],
    counters: { RQ: 0, BUG: 0, TC: 0 },
    audit: [],
    backups: [],
    notifications: [],
    settings: { hashAlgo: 'scrypt', sessionHours: 12, keepDays: 7, lockMax: 5, lockMinutes: 15 },
    meta: { createdAt: U.nowIso(), schema: 1 }
  };
}

function init() {
  U.ensureDir(DATA_DIR); U.ensureDir(PROJ_DIR); U.ensureDir(BACKUP_DIR); U.ensureDir(ATTACH_DIR);
  if (fs.existsSync(DB_FILE)) {
    db = U.readJson(DB_FILE, null) || defaultDb();
  } else {
    db = defaultDb();
    saveDb();
  }
  const d = defaultDb();
  Object.keys(d).forEach(function (k) { if (db[k] === undefined) db[k] = d[k]; });
  return db;
}
function getDb() { if (!db) init(); return db; }
function saveDb() { U.writeJsonAtomic(DB_FILE, db); }
function getDataDir() { return DATA_DIR; }
function getBackupDir() { return BACKUP_DIR; }
function getAttachDir() { return ATTACH_DIR; }
function getProjDir() { return PROJ_DIR; }

function emptyProject(id) {
  return { id: id, tasks: [], requirements: [], bugs: [], cases: [], iterations: [], versions: [], tags: [], modules: [], caseRuns: [] };
}
function loadProject(pid) {
  if (!pid || !/^[a-zA-Z0-9_-]{1,32}$/.test(pid)) return null;
  if (projCache[pid]) return projCache[pid];
  const f = path.join(PROJ_DIR, pid + '.json');
  let p = U.readJson(f, null);
  if (!p) { p = emptyProject(pid); }
  const e = emptyProject(pid);
  Object.keys(e).forEach(function (k) { if (p[k] === undefined) p[k] = e[k]; });
  p.id = pid;
  projCache[pid] = p;
  return p;
}
function saveProject(p) {
  const f = path.join(PROJ_DIR, p.id + '.json');
  U.writeJsonAtomic(f, p);
  projCache[p.id] = p;
}
function nextSeq(key) {
  const d = getDb();
  d.counters[key] = (d.counters[key] || 0) + 1;
  return d.counters[key];
}
function nextCode(key, width) {
  const n = nextSeq(key);
  return key + '-' + U.pad(n, width || 4);
}
function audit(entry) {
  const d = getDb();
  d.audit.unshift({
    id: U.uid('log'),
    at: U.nowIso(),
    type: entry.type || 'data',            // auth | perm | data | setting
    actorId: entry.actorId || null,
    actorName: entry.actorName || '系统',
    action: entry.action || '',
    detail: entry.detail || '',
    ip: entry.ip || '',
    projectId: entry.projectId || null
  });
  if (d.audit.length > 5000) d.audit.length = 5000;
  saveDb();
}
function notify(userId, text, kind, link) {
  if (!userId) return;
  const d = getDb();
  const item = { id: U.uid('ntf'), userId: userId, text: text, kind: kind || 'info', link: link || '', read: false, at: U.nowIso() };
  d.notifications.unshift(item);
  if (d.notifications.length > 2000) d.notifications.length = 2000;
  saveDb();
  try { events.publish(userId, 'notify', item); } catch (e) { /* 推送失败不影响业务 */ }
}
function flushAllProjectCache() { Object.keys(projCache).forEach(function (k) { delete projCache[k]; }); }

module.exports = {
  init: init, getDb: getDb, saveDb: saveDb, loadProject: loadProject, saveProject: saveProject,
  nextCode: nextCode, audit: audit, notify: notify, getDataDir: getDataDir, getBackupDir: getBackupDir,
  getAttachDir: getAttachDir, getProjDir: getProjDir, emptyProject: emptyProject,
  flushAllProjectCache: flushAllProjectCache
};
