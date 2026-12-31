#!/usr/bin/env node
'use strict';
/* ==========================================================================
   启程（Qicheng）· 一体化研发协同平台 · 服务端
   零第三方依赖（Node >= 12）：JSON 文件存储 + 原子写 + 会话认证 + 审计日志
   启动：node src/server.js [--port 8081]
   端口配置：--port/-p 参数 > PORT 环境变量 > config.json 的 port > 默认 8081
   ========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const U = require('./lib/util');
const store = require('./lib/store');
const auth = require('./lib/auth');
const perm = require('./lib/perm');
const events = require('./lib/events');

const portLib = require('./lib/port');
const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT_INFO = portLib.resolvePort(ROOT, process.argv, process.env);
if (PORT_INFO.warn && PORT_INFO.warn.length) PORT_INFO.warn.forEach(function (w) { console.error('[启程] ' + w); });
const PORT = PORT_INFO.port;
const MAX_BODY = 12 * 1024 * 1024;
const VERSION = require(path.join(ROOT, 'package.json')).version;
const STARTED_AT = new Date().toISOString();

function ApiError(code, msg, status) { this.code = code; this.message = msg; this.status = status || 400; }
function fail(msg, status, code) { throw new ApiError(code || 'ERR', msg, status || 400); }

const routes = [];
function route(method, pattern, handler, opts) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:([a-zA-Z]+)/g, function (_, k) { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method: method, re: re, keys: keys, handler: handler, opts: opts || {} });
}

function findRole(key) {
  const roles = store.getDb().roles || [];
  for (let i = 0; i < roles.length; i++) if (roles[i].key === key) return roles[i];
  return null;
}
function findUser(id) {
  const users = store.getDb().users || [];
  for (let i = 0; i < users.length; i++) if (users[i].id === id) return users[i];
  return null;
}

/* ---------- 启动引导 ---------- */
function bootstrap() {
  const db = store.init();
  if (!db.roles || !db.roles.length) { db.roles = perm.defaultRoles(); store.saveDb(); }
  if (!db.users || !db.users.length) {
    const initPw = U.randPassword(12);
    const admin = {
      id: U.uid('u'), name: '系统管理员', account: 'admin', email: '',
      roleKey: 'admin', status: 'active', mustChange: true,
      pwHash: auth.hashPassword(initPw), createdAt: U.nowIso(), createdBy: null, lastLogin: null, lastIp: ''
    };
    db.users.push(admin);
    store.saveDb();
    const info = '启程 初始管理员账号\n账号：admin\n初始密码：' + initPw + '\n首次登录必须修改密码。\n生成时间：' + U.nowIso() + '\n';
    try { fs.writeFileSync(path.join(ROOT, '初始密码.txt'), info, 'utf8'); } catch (e) {}
    console.log('[启程] 已创建初始管理员账号 admin / ' + initPw + '（首次登录强制改密，同时写入 初始密码.txt）');
  } else {
    const adm = db.users.filter(function (u) { return u.account === 'admin'; })[0];
    const changed = adm && adm.mustChange === false;
    console.log('[启程] 检测到已有用户数据（' + db.users.length + ' 个账号），保留现有账号与密码，不重置管理员' + (changed ? '（admin 已修改过密码）' : ''));
  }

  if (!db.projects || !db.projects.length) {
    const pid = 'p_default';
    db.projects.push({ id: pid, name: '默认项目', desc: '首个项目', color: '#2F5597', createdAt: U.nowIso() });
    store.saveDb();
    const p = store.loadProject(pid);
    const t0 = new Date();
    const p2 = function (n) { return n < 10 ? '0' + n : '' + n; };
    const end0 = new Date(t0.getTime() + 13 * 86400000);
    const endStr = end0.getFullYear() + '-' + p2(end0.getMonth() + 1) + '-' + p2(end0.getDate());
    p.iterations.push({ id: U.uid('it'), name: '迭代 ' + U.today().slice(0, 7), start: U.today(), end: endStr, goal: '完成首个可用版本', status: '进行中', createdAt: U.nowIso(), createdBy: null });
    p.modules.push({ id: U.uid('md'), name: '通用' });
    p.tags.push({ id: U.uid('tg'), name: '体验' });
    store.saveProject(p);
  }
  const s = db.settings || (db.settings = {});
  if (!s.hashBench) {
    s.hashAlgo = s.hashAlgo || 'scrypt';
    const ms = auth.benchHash(s.hashAlgo, 10);
    s.hashBench = { algo: s.hashAlgo, ms: ms, at: U.nowIso() };
    store.saveDb();
    console.log('[启程] 哈希计时（10 次 ' + s.hashAlgo + '）：' + ms + ' ms');
  }
}

/* ---------- 静态文件 ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
function serveFile(res, file) {
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (file.indexOf(PUBLIC_DIR) !== 0) { res.writeHead(403); res.end('forbidden'); return; }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    if (!path.extname(file)) { serveFile(res, path.join(PUBLIC_DIR, 'index.html')); return; }
    res.writeHead(404); res.end('not found'); return;
  }
  serveFile(res, file);
}

/* ---------- 请求体 ---------- */
function readBody(req) {
  return new Promise(function (resolve, reject) {
    let size = 0; const chunks = [];
    req.on('data', function (c) { size += c.length; if (size > MAX_BODY) { reject(new ApiError('BODY_TOO_LARGE', '请求内容过大（上限 12MB）', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', function () {
      if (!chunks.length) return resolve({});
      const raw = Buffer.concat(chunks).toString('utf8');
      const ct = req.headers['content-type'] || '';
      try {
        if (ct.indexOf('application/json') >= 0) resolve(JSON.parse(raw || '{}'));
        else if (ct.indexOf('application/x-www-form-urlencoded') >= 0) {
          const out = {}; raw.split('&').forEach(function (kv) { const i = kv.indexOf('='); if (i > 0) out[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1)); }); resolve(out);
        } else resolve({});
      } catch (e) { reject(new ApiError('BAD_JSON', '请求格式有误', 400)); }
    });
    req.on('error', reject);
  });
}
function send(res, status, obj) {
  const s = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(s);
}

/* ---------- 上下文 ---------- */
function buildCtx(req, res, u, params, body) {
  const db = store.getDb();
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim().replace(/^::ffff:/, '');
  const ctx = {
    req: req, res: res, ip: ip, query: u.query || {}, params: params, body: body || {},
    db: db, user: null, role: null, session: null,
    fail: fail, findUser: findUser, findRole: findRole, perm: perm,
    ok: function (data, extra) { const o = { ok: true, data: data === undefined ? null : data }; if (extra) Object.keys(extra).forEach(function (k) { o[k] = extra[k]; }); send(res, 200, o); },
    file: function (buf, filename, mime) {
      res.writeHead(200, { 'Content-Type': mime || 'application/octet-stream', 'Content-Disposition': 'attachment; filename="' + encodeURIComponent(filename) + '"', 'Cache-Control': 'no-store' });
      res.end(buf);
    },
    audit: function (type, action, detail) {
      store.audit({ type: type, actorId: ctx.user ? ctx.user.id : null, actorName: ctx.user ? ctx.user.name : '系统', action: action, detail: detail || '', ip: ip });
    },
    can: function (p) { return !!ctx.role && perm.can(p, ctx.role); },
    project: function (pid) { const p = store.loadProject(pid || ctx.query.projectId || 'p_default'); if (!p) fail('项目不存在', 404); return p; },
    saveProject: function (p) {
      store.saveProject(p);
      try { events.broadcast('data', { projectId: p.id }, ctx.user ? ctx.user.id : null); } catch (e) { /* 推送失败不影响业务 */ }
    }
  };
  return ctx;
}

/* ---------- 主处理 ---------- */
function handle(req, res) {
  const u = url.parse(req.url, true);
  const pathname = u.pathname;
  if (pathname.indexOf('/api/') !== 0) { serveStatic(req, res, pathname); return; }
  const method = req.method.toUpperCase();
  let matched = null, params = {};
  for (let i = 0; i < routes.length; i++) {
    const r = routes[i];
    if (r.method !== method) continue;
    const m = r.re.exec(pathname);
    if (m) { matched = r; r.keys.forEach(function (k, idx) { params[k] = decodeURIComponent(m[idx + 1]); }); break; }
  }
  const exec = function (body) {
    if (!matched) return send(res, 404, { ok: false, error: '接口不存在', code: 'NOT_FOUND' });
    const ctx = buildCtx(req, res, u, params, body);
    const sess = auth.currentSession(req);
    if (sess) {
      const user = findUser(sess.userId);
      if (user && user.status === 'active') { ctx.user = user; ctx.role = findRole(user.roleKey); ctx.session = sess; }
    }
    if (!matched.opts.public) {
      if (!ctx.user) return send(res, 401, { ok: false, error: '登录已失效，请重新登录', code: 'UNAUTH' });
      if (ctx.user.mustChange && !matched.opts.allowMustChange) return send(res, 403, { ok: false, error: '请先修改初始密码', code: 'MUST_CHANGE' });
    }
    if (matched.opts.perm && !ctx.can(matched.opts.perm)) {
      store.audit({ type: 'perm', actorId: ctx.user ? ctx.user.id : null, actorName: ctx.user ? ctx.user.name : '', action: '越权请求被拒绝', detail: method + ' ' + pathname, ip: ctx.ip });
      return send(res, 403, { ok: false, error: '你没有执行该操作的权限', code: 'FORBIDDEN' });
    }
    Promise.resolve().then(function () { return matched.handler(ctx); }).catch(function (e) {
      if (e && e.status && e.code) return send(res, e.status, { ok: false, error: e.message, code: e.code });
      console.error('[启程] 服务端异常:', e && e.stack || e);
      send(res, 500, { ok: false, error: '服务暂时不可用，请稍后重试', code: 'INTERNAL' });
    });
  };
  if (method === 'GET') return exec({});
  readBody(req).then(exec).catch(function (e) { send(res, e.status || 400, { ok: false, error: e.message || '请求格式有误', code: e.code || 'BAD_REQUEST' }); });
}

bootstrap();
require('./lib/routes-auth')(route, ApiError);
require('./lib/routes-work')(route, ApiError);
require('./lib/routes-admin')(route, ApiError);

/* 部署校验用版本/运行信息（公开，不含任何业务数据；与旧看板 /api/version 对应） */
route('GET', '/api/version', function (ctx) {
  ctx.ok({
    name: 'qicheng', version: VERSION, build: VERSION, pid: process.pid, port: PORT,
    startedAt: STARTED_AT, appDir: ROOT, dataDir: path.join(ROOT, 'data'),
    node: process.version, serviceMode: process.env.QICHENG_SERVICE === '1'
  });
}, { public: true });

/* 实时推送（SSE）：登录用户建立长连接；notify 事件定向推送给被通知人，data 事件通知其他在线会话刷新 */
route('GET', '/api/events', function (ctx) {
  const res = ctx.res;
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 3000\n\n');
  res.write('event: ready\ndata: {"at":"' + STARTED_AT + '"}\n\n');
  events.subscribe(ctx.user.id, res);
  const hb = setInterval(function () {
    try { res.write(': ping\n\n'); } catch (e) { /* 已断开 */ }
  }, 25000);
  if (hb.unref) hb.unref();
  try { ctx.req.socket.setTimeout(0); } catch (e) {}
  res.on('close', function () { clearInterval(hb); events.unsubscribe(ctx.user.id, res); });
});

const server = http.createServer(handle);
server.listen(PORT, function () { console.log('[启程] 服务已启动：http://localhost:' + PORT + '（端口来源：' + PORT_INFO.from + '）'); });
server.on('error', function (e) {
  if (e && e.code === 'EADDRINUSE') {
    console.error('[启程] 服务启动失败：端口 ' + PORT + ' 已被占用。请修改 config.json 的 port，或用 --port 8180 / PORT 环境变量指定其他端口后重启。');
  } else {
    console.error('[启程] 服务启动失败：' + (e && e.message));
  }
  process.exit(1);
});
