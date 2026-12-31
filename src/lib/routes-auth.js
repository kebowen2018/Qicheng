'use strict';
/* 认证、用户管理、角色与权限、操作日志、数据与备份 */
const fs = require('fs');
const path = require('path');
const U = require('./util');
const store = require('./store');
const auth = require('./auth');
const zipLib = require('./zip');

module.exports = function (route, ApiError) {
  function safeUser(u) {
    return { id: u.id, name: u.name, account: u.account, email: u.email || '', roleKey: u.roleKey, status: u.status, mustChange: !!u.mustChange, createdAt: u.createdAt, lastLogin: u.lastLogin || null, lastIp: u.lastIp || '', createdBy: u.createdBy || null };
  }
  function activeAdmins() {
    return store.getDb().users.filter(function (u) { return u.status === 'active' && u.roleKey === 'admin'; });
  }
  function roleExists(key) {
    return store.getDb().roles.some(function (r) { return r.key === key; });
  }
  function validAccount(a) { return /^[A-Za-z][A-Za-z0-9]{1,19}$/.test(a); }

  /* ---------------- 认证 ---------------- */
  route('POST', '/api/auth/login', function (ctx) {
    const account = U.trimStr(ctx.body.account, 40).toLowerCase();
    const password = String(ctx.body.password || '');
    if (!account || !password) ctx.fail('请输入账号与密码');
    const user = ctx.db.users.filter(function (u) { return u.account.toLowerCase() === account; })[0];
    const ls = auth.lockState(account);
    if (ls.until && ls.until > Date.now()) {
      const min = Math.ceil((ls.until - Date.now()) / 60000);
      store.audit({ type: 'auth', actorName: account, actorId: user ? user.id : null, action: '登录被拒（锁定中）', detail: '剩余 ' + min + ' 分钟', ip: ctx.ip });
      return ctx.ok({ ok: false, locked: true, until: ls.until, error: '账号已锁定，请 ' + min + ' 分钟后再试，或联系管理员解锁' }, { ok: false, error: '账号已锁定，请 ' + min + ' 分钟后再试，或联系管理员解锁' });
    }
    if (!user || !auth.verifyPassword(password, user.pwHash)) {
      if (user) {
        const l = auth.recordFail(account);
        const max = (ctx.db.settings && ctx.db.settings.lockMax) || 5;
        store.audit({ type: 'auth', actorId: user.id, actorName: user.name, action: '登录失败', detail: '账号或密码错误', ip: ctx.ip });
        if (l.until && l.until > Date.now()) {
          return ctx.ok({ ok: false, locked: true, until: l.until, error: '账号已锁定 15 分钟，请稍后再试或联系管理员解锁' }, { ok: false, error: '账号已锁定 15 分钟，请稍后再试或联系管理员解锁' });
        }
        const left = max - (l.fails || 0);
        return ctx.ok({ ok: false, error: '账号或密码错误，还可尝试 ' + left + ' 次' }, { ok: false, error: '账号或密码错误，还可尝试 ' + left + ' 次' });
      }
      store.audit({ type: 'auth', actorName: account, action: '登录失败', detail: '账号不存在或密码错误', ip: ctx.ip });
      return ctx.ok({ ok: false, error: '账号或密码错误' }, { ok: false, error: '账号或密码错误' });
    }
    if (user.status !== 'active') {
      store.audit({ type: 'auth', actorId: user.id, actorName: user.name, action: '登录被拒（已停用）', detail: '', ip: ctx.ip });
      return ctx.fail('该账号已停用，请联系管理员', 403, 'DISABLED');
    }
    auth.clearLock(account);
    const s = auth.createSession(user, !!ctx.body.keep, ctx.ip);
    auth.setCookie(ctx.res, s.cookie, s.maxAge);
    user.lastLogin = U.nowIso(); user.lastIp = ctx.ip;
    store.saveDb();
    store.audit({ type: 'auth', actorId: user.id, actorName: user.name, action: '登录成功', detail: ctx.body.keep ? '保持登录 7 天' : '', ip: ctx.ip });
    ctx.ok({ user: safeUser(user), mustChange: !!user.mustChange });
  }, { public: true });

  route('POST', '/api/auth/logout', function (ctx) {
    if (ctx.session) auth.revokeBySessionId(ctx.session.id);
    auth.clearCookie(ctx.res);
    ctx.audit('auth', '退出登录', '');
    ctx.ok({ ok: true });
  });

  route('GET', '/api/auth/me', function (ctx) {
    const role = ctx.role || ctx.findRole(ctx.user.roleKey);
    ctx.ok({
      user: safeUser(ctx.user), mustChange: !!ctx.user.mustChange,
      role: role ? { key: role.key, label: role.label, perms: role.perms, scope: role.scope, builtin: !!role.builtin, fixed: !!role.fixed, custom: !!role.custom } : null,
      perms: role ? role.perms : []
    });
  }, { allowMustChange: true });

  route('POST', '/api/auth/change-password', function (ctx) {
    const oldPw = String(ctx.body.oldPassword || '');
    const newPw = String(ctx.body.newPassword || '');
    if (!auth.verifyPassword(oldPw, ctx.user.pwHash)) ctx.fail('当前密码不正确');
    const rule = auth.checkPasswordRule(newPw, ctx.user.account);
    if (rule) ctx.fail(rule);
    if (oldPw === newPw) ctx.fail('新密码不能与当前密码相同');
    ctx.user.pwHash = auth.hashPassword(newPw);
    ctx.user.mustChange = false;
    store.saveDb();
    // 管理员改密成功后清掉初始密码文件，避免旧初始密码残留在目录里造成误解（不影响已有数据）
    if (ctx.user.account === 'admin') {
      try {
        const infoFile = path.join(__dirname, '..', '..', '初始密码.txt');
        if (fs.existsSync(infoFile)) fs.unlinkSync(infoFile);
      } catch (e) {}
    }
    auth.revokeAllExceptUser(ctx.user.id, ctx.session ? ctx.session.id : null);
    ctx.audit('auth', '修改密码', '账号 ' + ctx.user.account);
    ctx.ok({ ok: true });
  }, { allowMustChange: true });

  /* ---------------- 用户管理 ---------------- */
  route('GET', '/api/users', function (ctx) {
    const users = ctx.db.users.map(function (u) {
      const o = safeUser(u);
      const r = ctx.findRole(u.roleKey);
      o.roleLabel = r ? r.label : u.roleKey;
      return o;
    });
    ctx.ok({ users: users, roles: ctx.db.roles.map(function (r) { return { key: r.key, label: r.label }; }) });
  }, { perm: 'set.users' });

  route('POST', '/api/users', function (ctx) {
    const name = U.trimStr(ctx.body.name, 30);
    const account = U.trimStr(ctx.body.account, 40);
    const roleKey = U.trimStr(ctx.body.roleKey, 40);
    const email = U.trimStr(ctx.body.email, 80);
    if (!name) ctx.fail('请填写姓名');
    if (!account) ctx.fail('请填写账号');
    if (!validAccount(account)) ctx.fail('账号需为 2–20 位字母开头的字母或数字');
    if (ctx.db.users.some(function (u) { return u.account.toLowerCase() === account.toLowerCase(); })) ctx.fail('账号已存在，请更换');
    if (!roleExists(roleKey)) ctx.fail('请选择有效的角色');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ctx.fail('邮箱格式不正确');
    const pw = U.randPassword(12);
    const u = {
      id: U.uid('u'), name: name, account: account, email: email, roleKey: roleKey, status: 'active',
      mustChange: ctx.body.mustChange === false ? false : true, pwHash: auth.hashPassword(pw),
      createdAt: U.nowIso(), createdBy: ctx.user.id, lastLogin: null, lastIp: ''
    };
    ctx.db.users.push(u);
    store.saveDb();
    ctx.audit('data', '新建用户', account + '（' + name + '）角色 ' + roleKey);
    ctx.ok({ user: safeUser(u), initialPassword: pw });
  }, { perm: 'set.users' });

  route('PUT', '/api/users/:id', function (ctx) {
    const u = ctx.findUser(ctx.params.id);
    if (!u) ctx.fail('用户不存在', 404);
    const name = ctx.body.name !== undefined ? U.trimStr(ctx.body.name, 30) : u.name;
    const email = ctx.body.email !== undefined ? U.trimStr(ctx.body.email, 80) : (u.email || '');
    const roleKey = ctx.body.roleKey !== undefined ? U.trimStr(ctx.body.roleKey, 40) : u.roleKey;
    if (!name) ctx.fail('请填写姓名');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ctx.fail('邮箱格式不正确');
    if (roleKey !== u.roleKey) {
      if (!roleExists(roleKey)) ctx.fail('请选择有效的角色');
      if (u.id === ctx.user.id) ctx.fail('不能修改自己的角色');
      if (u.roleKey === 'admin' && activeAdmins().length <= 1) ctx.fail('系统必须保留至少一个启用中的管理员，不能降级最后一个管理员');
    }
    const before = { name: u.name, email: u.email || '', roleKey: u.roleKey };
    u.name = name; u.email = email; u.roleKey = roleKey;
    store.saveDb();
    if (before.roleKey !== roleKey) {
      ctx.audit('perm', '变更用户角色', u.account + '：' + before.roleKey + ' → ' + roleKey);
      store.notify(u.id, '你的角色已变更为「' + (ctx.findRole(roleKey) || {}).label + '」，下一次操作起按新权限生效。', 'perm', '#/me');
    } else {
      ctx.audit('data', '编辑用户', u.account);
    }
    ctx.ok({ user: safeUser(u) });
  }, { perm: 'set.users' });

  route('POST', '/api/users/:id/reset-password', function (ctx) {
    const u = ctx.findUser(ctx.params.id);
    if (!u) ctx.fail('用户不存在', 404);
    const pw = U.randPassword(12);
    u.pwHash = auth.hashPassword(pw);
    u.mustChange = true;
    store.saveDb();
    auth.revokeByUser(u.id);
    ctx.audit('data', '重置密码', u.account + '（' + u.name + '），该账号会话已全部失效');
    ctx.ok({ user: safeUser(u), initialPassword: pw });
  }, { perm: 'set.users' });

  route('POST', '/api/users/:id/toggle', function (ctx) {
    const u = ctx.findUser(ctx.params.id);
    if (!u) ctx.fail('用户不存在', 404);
    if (u.status === 'active') {
      if (u.id === ctx.user.id) ctx.fail('不能停用自己');
      if (u.roleKey === 'admin' && activeAdmins().length <= 1) ctx.fail('系统必须保留至少一个启用中的管理员，不能停用最后一个管理员');
      u.status = 'disabled';
      store.saveDb();
      auth.revokeByUser(u.id);
      ctx.audit('data', '停用用户', u.account + '（' + u.name + '），其会话已立即失效');
    } else {
      u.status = 'active';
      store.saveDb();
      ctx.audit('data', '启用用户', u.account + '（' + u.name + '）');
    }
    ctx.ok({ user: safeUser(u) });
  }, { perm: 'set.users' });

  route('DELETE', '/api/users/:id', function (ctx) {
    const u = ctx.findUser(ctx.params.id);
    if (!u) ctx.fail('用户不存在', 404);
    if (u.id === ctx.user.id) ctx.fail('不能删除自己');
    if (u.roleKey === 'admin' && activeAdmins().length <= 1) ctx.fail('不能删除最后一个管理员');
    // 是否有业务数据
    let hasBiz = false;
    ctx.db.projects.forEach(function (p) {
      const d = store.loadProject(p.id);
      ['requirements', 'bugs', 'tasks', 'cases', 'iterations', 'versions'].forEach(function (k) {
        (d[k] || []).forEach(function (o) {
          if (o.createdBy === u.id || o.assigneeId === u.id || o.ownerId === u.id) hasBiz = true;
        });
      });
    });
    if (hasBiz) ctx.fail('该账号已有业务数据，不能删除，只能停用');
    ctx.db.users = ctx.db.users.filter(function (x) { return x.id !== u.id; });
    store.saveDb();
    auth.revokeByUser(u.id);
    ctx.audit('data', '删除用户', u.account + '（' + u.name + '）');
    ctx.ok({ ok: true });
  }, { perm: 'set.users' });

  /* CSV 导入：预览 + 执行 */
  function parseCsvImport(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n').filter(function (l) { return l.trim(); });
    const out = [];
    lines.forEach(function (line, idx) {
      const cols = line.split(',').map(function (c) { return c.trim().replace(/^"|"$/g, ''); });
      if (idx === 0 && /姓名|name/i.test(cols[0])) return;
      out.push(cols);
    });
    return out;
  }
  route('POST', '/api/users/import/preview', function (ctx) {
    const rows = parseCsvImport(ctx.body.csv);
    const roles = ctx.db.roles;
    const seen = {};
    const result = rows.map(function (cols, i) {
      const name = U.trimStr(cols[0], 30), account = U.trimStr(cols[1], 40), roleRaw = U.trimStr(cols[2], 30), email = U.trimStr(cols[3], 80);
      let reason = '';
      let role = roles.filter(function (r) { return r.label === roleRaw || r.key === roleRaw.toLowerCase(); })[0];
      if (!name) reason = '缺少姓名';
      else if (!account) reason = '缺少账号';
      else if (!validAccount(account)) reason = '账号格式不符（2–20 位字母开头字母数字）';
      else if (seen[account.toLowerCase()]) reason = '文件内账号重复';
      else if (ctx.db.users.some(function (u) { return u.account.toLowerCase() === account.toLowerCase(); })) reason = '账号已存在，跳过不覆盖';
      else if (!role) reason = '角色无法识别（' + (roleRaw || '空') + '）';
      else if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) reason = '邮箱格式不正确';
      if (!reason && account) seen[account.toLowerCase()] = true;
      return { line: i + 2, name: name, account: account, roleLabel: role ? role.label : roleRaw, roleKey: role ? role.key : '', email: email, ok: !reason, reason: reason };
    });
    ctx.ok({ rows: result, addCount: result.filter(function (r) { return r.ok; }).length, skipCount: result.filter(function (r) { return !r.ok; }).length });
  }, { perm: 'set.users' });

  route('POST', '/api/users/import/commit', function (ctx) {
    const rows = ctx.body.rows || [];
    const created = [], failed = [];
    rows.forEach(function (r) {
      if (!r.ok || !validAccount(r.account) || !roleExists(r.roleKey)) { failed.push({ account: r.account, reason: r.reason || '校验未通过' }); return; }
      if (ctx.db.users.some(function (u) { return u.account.toLowerCase() === String(r.account).toLowerCase(); })) { failed.push({ account: r.account, reason: '账号已存在' }); return; }
      const pw = U.randPassword(12);
      const u = { id: U.uid('u'), name: U.trimStr(r.name, 30), account: r.account, email: r.email || '', roleKey: r.roleKey, status: 'active', mustChange: true, pwHash: auth.hashPassword(pw), createdAt: U.nowIso(), createdBy: ctx.user.id, lastLogin: null, lastIp: '' };
      ctx.db.users.push(u);
      created.push({ name: u.name, account: u.account, roleLabel: (ctx.findRole(u.roleKey) || {}).label, initialPassword: pw });
    });
    store.saveDb();
    ctx.audit('data', 'CSV 导入用户', '新增 ' + created.length + ' 个，跳过 ' + failed.length + ' 个');
    ctx.ok({ created: created, failed: failed });
  }, { perm: 'set.users' });

  /* ---------------- 角色与权限 ---------------- */
  function roleOut(r) {
    const count = store.getDb().users.filter(function (u) { return u.roleKey === r.key; }).length;
    const adjusted = !!r.builtin && !r.fixed && JSON.stringify((r.perms || []).slice().sort()) !== JSON.stringify((r.defaultPerms || []).slice().sort());
    return { key: r.key, label: r.label, desc: r.desc || '', scope: r.scope, perms: r.perms, builtin: !!r.builtin, custom: !!r.custom, fixed: !!r.fixed, adjusted: adjusted, userCount: count };
  }
  route('GET', '/api/roles', function (ctx) {
    ctx.ok({
      roles: ctx.db.roles.map(roleOut), perms: ctx.perm.PERMS, scopes: ctx.perm.SCOPES,
      maxCustom: 10, customCount: ctx.db.roles.filter(function (r) { return r.custom; }).length,
      builtinLabels: ctx.perm.BUILTIN.map(function (b) { return b.label; })
    });
  }, { perm: 'set.roles' });

  route('POST', '/api/roles', function (ctx) {
    const label = U.trimStr(ctx.body.label, 24);
    if (!label) ctx.fail('请填写角色名称');
    if (label.length > 12) ctx.fail('角色名最长 12 个字');
    if (ctx.db.roles.some(function (r) { return r.label === label; })) ctx.fail('角色名称已存在');
    const customCount = ctx.db.roles.filter(function (r) { return r.custom; }).length;
    if (customCount >= 10) ctx.fail('自定义角色最多 10 个');
    const scope = ['all', 'mine', 'created'].indexOf(ctx.body.scope) >= 0 ? ctx.body.scope : 'all';
    let perms = [];
    const from = U.trimStr(ctx.body.copyFrom, 40);
    if (from) {
      const src = ctx.findRole(from);
      if (!src || src.key === 'admin') ctx.fail('不能复制管理员角色');
      perms = (src.perms || []).slice();
    } else if (Array.isArray(ctx.body.perms)) {
      perms = ctx.body.perms.filter(function (p) { return ctx.perm.PERM_KEYS.indexOf(p) >= 0; });
    }
    const key = 'c_' + U.uid('r').slice(2, 10);
    const r = { key: key, label: label, desc: '自定义角色', scope: scope, perms: perms, builtin: false, custom: true, fixed: false, createdAt: U.nowIso(), createdBy: ctx.user.id };
    ctx.db.roles.push(r);
    store.saveDb();
    ctx.audit('perm', '新建自定义角色', label + '（' + perms.length + ' 个权限点，范围 ' + scope + '）');
    ctx.ok({ role: roleOut(r) });
  }, { perm: 'set.roles' });

  route('PUT', '/api/roles/:key', function (ctx) {
    const r = ctx.findRole(ctx.params.key);
    if (!r) ctx.fail('角色不存在', 404);
    if (r.fixed) ctx.fail('管理员角色权限固定，不可修改');
    if (!Array.isArray(ctx.body.perms)) ctx.fail('参数有误');
    const perms = ctx.body.perms.filter(function (p) { return ctx.perm.PERM_KEYS.indexOf(p) >= 0; });
    const scope = ['all', 'mine', 'created'].indexOf(ctx.body.scope) >= 0 ? ctx.body.scope : r.scope;
    if (!r.custom && !r.builtin) ctx.fail('角色类型有误');
    if (!r.custom && !Array.isArray(r.defaultPerms)) r.defaultPerms = r.perms.slice();
    // 防止把自己锁在系统外
    const myRole = ctx.findRole(ctx.user.roleKey);
    if (myRole && myRole.key === r.key) {
      if (myRole.perms.indexOf('set.roles') >= 0 && perms.indexOf('set.roles') < 0) ctx.fail('不能移除自己所在角色的「角色与权限」权限');
      if (myRole.perms.indexOf('set.users') >= 0 && perms.indexOf('set.users') < 0) ctx.fail('不能移除自己所在角色的「用户管理」权限');
    }
    const before = r.perms.slice();
    r.perms = perms; r.scope = scope;
    if (r.builtin) r.adjusted = JSON.stringify(perms.slice().sort()) !== JSON.stringify((r.defaultPerms || []).slice().sort());
    store.saveDb();
    const added = perms.filter(function (p) { return before.indexOf(p) < 0; });
    const removed = before.filter(function (p) { return perms.indexOf(p) < 0; });
    ctx.audit('perm', '修改角色权限', r.label + '：+[' + added.join(', ') + '] -[' + removed.join(', ') + ']，范围 ' + scope);
    // 通知该角色成员
    ctx.db.users.filter(function (u) { return u.roleKey === r.key; }).forEach(function (u) {
      store.notify(u.id, '角色「' + r.label + '」的权限已调整，下一次操作起按新权限生效。', 'perm', '#/me');
    });
    ctx.ok({ role: roleOut(r) });
  }, { perm: 'set.roles' });

  route('POST', '/api/roles/:key/reset', function (ctx) {
    const r = ctx.findRole(ctx.params.key);
    if (!r) ctx.fail('角色不存在', 404);
    if (r.fixed) ctx.fail('管理员角色固定，无需恢复默认');
    if (!r.builtin) ctx.fail('仅内置角色支持恢复默认');
    r.perms = (r.defaultPerms || []).slice();
    r.scope = (ctx.perm.BUILTIN.filter(function (b) { return b.key === r.key; })[0] || {}).scope || 'all';
    r.adjusted = false;
    store.saveDb();
    ctx.audit('perm', '恢复角色默认权限', r.label);
    ctx.ok({ role: roleOut(r) });
  }, { perm: 'set.roles' });

  route('DELETE', '/api/roles/:key', function (ctx) {
    const r = ctx.findRole(ctx.params.key);
    if (!r) ctx.fail('角色不存在', 404);
    if (r.builtin) ctx.fail('内置角色不能删除');
    const used = ctx.db.users.filter(function (u) { return u.roleKey === r.key; }).length;
    if (used > 0) ctx.fail('该角色还有 ' + used + ' 名成员在用，不能删除');
    ctx.db.roles = ctx.db.roles.filter(function (x) { return x.key !== r.key; });
    store.saveDb();
    ctx.audit('perm', '删除自定义角色', r.label);
    ctx.ok({ ok: true });
  }, { perm: 'set.roles' });

  /* ---------------- 操作日志 ---------------- */
  function filterAudit(ctx) {
    const q = ctx.query;
    let list = ctx.db.audit.slice();
    if (q.type) list = list.filter(function (l) { return l.type === q.type; });
    if (q.from) list = list.filter(function (l) { return l.at.slice(0, 10) >= q.from; });
    if (q.to) list = list.filter(function (l) { return l.at.slice(0, 10) <= q.to; });
    if (q.kw) { const kw = String(q.kw).toLowerCase(); list = list.filter(function (l) { return (l.action + l.detail + l.actorName).toLowerCase().indexOf(kw) >= 0; }); }
    return list;
  }
  route('GET', '/api/audit', function (ctx) {
    const q = ctx.query;
    const page = Math.max(1, Number(q.page) || 1);
    const size = Math.min(100, Math.max(1, Number(q.size) || 20));
    const list = filterAudit(ctx);
    const total = list.length;
    ctx.ok({ total: total, page: page, size: size, items: list.slice((page - 1) * size, page * size) });
  }, { perm: 'set.audit' });

  route('GET', '/api/audit/export', function (ctx) {
    const typeLabel = { auth: '登录', perm: '权限变更', data: '数据变更', setting: '设置' };
    const rows = [['时间', '操作人', '类型', '操作', '详情', 'IP']];
    filterAudit(ctx).forEach(function (l) {
      rows.push([l.at, l.actorName || '系统', typeLabel[l.type] || l.type || '', l.action || '', l.detail || '', l.ip || '']);
    });
    ctx.audit('setting', '导出操作日志', rows.length - 1 + ' 条');
    ctx.file(Buffer.from(U.toCsv(rows), 'utf8'), 'qicheng-audit-' + U.today() + '.csv', 'text/csv; charset=utf-8');
  }, { perm: 'set.audit' });

  /* ---------------- 备份（ZIP：bundle.json + attachments/）；兼容旧版 JSON 备份的下载与恢复 ---------------- */
  function backupFiles() {
    const files = [];
    const dir = store.getProjDir();
    fs.readdirSync(dir).forEach(function (f) { if (/\.json$/.test(f)) files.push(f); });
    return files;
  }
  function makeBundle() {
    const db = JSON.parse(JSON.stringify(store.getDb()));
    const projects = {};
    backupFiles().forEach(function (f) { projects[f.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(path.join(store.getProjDir(), f), 'utf8')); });
    db.sessions = [];
    return { app: 'qicheng', schema: 1, createdAt: U.nowIso(), db: db, projects: projects };
  }
  /* 递归列出附件目录下的文件（rel 以 attachments/ 开头，统一用 / 分隔） */
  function walkAttachments(dir, prefix, out) {
    if (!fs.existsSync(dir)) return out;
    fs.readdirSync(dir).forEach(function (name) {
      const full = path.join(dir, name);
      const rel = prefix + '/' + name;
      const st = fs.statSync(full);
      if (st.isDirectory()) walkAttachments(full, rel, out);
      else if (st.isFile()) out.push({ rel: rel, full: full, size: st.size });
    });
    return out;
  }
  function makeZipBuffer(bundle) {
    const entries = [{ name: 'bundle.json', data: Buffer.from(JSON.stringify(bundle), 'utf8') }];
    walkAttachments(store.getAttachDir(), 'attachments', []).forEach(function (a) {
      entries.push({ name: a.rel, data: fs.readFileSync(a.full) });
    });
    return zipLib.buildZip(entries);
  }
  function clearDirChildren(dir) {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir).forEach(function (name) {
      const full = path.join(dir, name);
      let st;
      try { st = fs.lstatSync(full); } catch (e) { return; }
      if (st.isDirectory()) { clearDirChildren(full); fs.rmdirSync(full); }
      else fs.unlinkSync(full);
    });
  }
  route('GET', '/api/backups', function (ctx) {
    ctx.ok({ backups: ctx.db.backups.slice(), dir: 'data/backups' });
  }, { perm: 'set.backup' });

  route('POST', '/api/backups', function (ctx) {
    const bundle = makeBundle();
    const d = new Date();
    const stamp = d.getFullYear() + U.pad(d.getMonth() + 1, 2) + U.pad(d.getDate(), 2) + '-' + U.pad(d.getHours(), 2) + U.pad(d.getMinutes(), 2) + U.pad(d.getSeconds(), 2);
    const id = 'bk_' + stamp;
    const fileName = 'qicheng-backup-' + stamp + '.zip';
    const file = path.join(store.getBackupDir(), fileName);
    U.ensureDir(store.getBackupDir());
    const zipBuf = makeZipBuffer(bundle);
    fs.writeFileSync(file, zipBuf);
    const attCount = walkAttachments(store.getAttachDir(), 'attachments', []).length;
    const rec = { id: id, file: fileName, size: fs.statSync(file).size, at: U.nowIso(), by: ctx.user.name, note: U.trimStr(ctx.body.note, 100), attachments: attCount };
    ctx.db.backups.unshift(rec);
    if (ctx.db.backups.length > 50) ctx.db.backups.length = 50;
    store.saveDb();
    ctx.audit('setting', '创建数据备份', fileName + '（含附件 ' + attCount + ' 个）');
    ctx.ok({ backup: rec });
  }, { perm: 'set.backup' });

  route('GET', '/api/backups/:id/download', function (ctx) {
    const rec = ctx.db.backups.filter(function (b) { return b.id === ctx.params.id; })[0];
    if (!rec) ctx.fail('备份不存在', 404);
    const file = path.join(store.getBackupDir(), rec.file);
    if (!fs.existsSync(file)) ctx.fail('备份文件已不存在', 404);
    ctx.audit('setting', '下载数据备份', rec.file);
    const isZip = /\.zip$/i.test(rec.file);
    ctx.file(fs.readFileSync(file), rec.file, isZip ? 'application/zip' : 'application/json');
  }, { perm: 'set.backup' });

  route('POST', '/api/backups/:id/restore', function (ctx) {
    if (String(ctx.body.confirm || '') !== '恢复') ctx.fail('请输入「恢复」二字确认');
    const rec = ctx.db.backups.filter(function (b) { return b.id === ctx.params.id; })[0];
    if (!rec) ctx.fail('备份不存在', 404);
    const file = path.join(store.getBackupDir(), rec.file);
    if (!fs.existsSync(file)) ctx.fail('备份文件已不存在', 404);
    let bundle = null, attEntries = [];
    if (/\.zip$/i.test(rec.file)) {
      let entries;
      try { entries = zipLib.readZip(fs.readFileSync(file)); } catch (e) { ctx.fail('备份文件损坏，已中止，数据未改动'); }
      const bEntry = entries.filter(function (e) { return e.name === 'bundle.json'; })[0];
      if (!bEntry) ctx.fail('备份文件格式不正确，已中止，数据未改动');
      try { bundle = JSON.parse(bEntry.data.toString('utf8')); } catch (e2) { ctx.fail('备份文件损坏，已中止，数据未改动'); }
      attEntries = entries.filter(function (e) { return e.name.indexOf('attachments/') === 0 && e.name.length > 12; });
    } else {
      try { bundle = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { ctx.fail('备份文件损坏，已中止，数据未改动'); }
    }
    if (!bundle || bundle.app !== 'qicheng' || !bundle.db || !bundle.projects) ctx.fail('备份文件格式不正确，已中止，数据未改动');
    // 写回当前库并保留当前会话用户不失效：直接覆盖
    const db = ctx.db;
    Object.keys(bundle.db).forEach(function (k) {
      if (k === 'sessions') return;
      db[k] = bundle.db[k];
    });
    db.sessions = db.sessions || [];
    store.saveDb();
    Object.keys(bundle.projects).forEach(function (pid) {
      store.saveProject(bundle.projects[pid]);
    });
    store.flushAllProjectCache();
    // ZIP 备份：连同附件一并恢复（先清空现有附件再写入备份中的附件）
    if (/\.zip$/i.test(rec.file)) {
      const attachRoot = store.getAttachDir();
      U.ensureDir(attachRoot);
      clearDirChildren(attachRoot);
      attEntries.forEach(function (e) {
        const rel = e.name.slice('attachments/'.length);
        if (!rel || rel.indexOf('..') >= 0 || rel.indexOf('\\') >= 0) return;
        const target = path.normalize(path.join(attachRoot, rel));
        if (target.indexOf(path.normalize(attachRoot)) !== 0) return;
        U.ensureDir(path.dirname(target));
        fs.writeFileSync(target, e.data);
      });
    }
    ctx.audit('setting', '恢复数据备份', rec.file + '，恢复点 ' + rec.at + (attEntries.length ? '（含附件 ' + attEntries.length + ' 个）' : ''));
    ctx.ok({ ok: true, restoredAt: rec.at, attachments: attEntries.length });
  }, { perm: 'set.backup' });

  route('GET', '/api/export/all', function (ctx) {
    ctx.audit('setting', '导出全部数据', 'ZIP（含附件）');
    ctx.file(makeZipBuffer(makeBundle()), 'qicheng-all-data-' + U.today() + '.zip', 'application/zip');
  }, { perm: 'set.backup' });

  /* ---------------- 基本元信息 ---------------- */
  route('GET', '/api/meta', function (ctx) {
    const db = ctx.db;
    ctx.ok({
      version: '1.0.0',
      projects: db.projects,
      users: db.users.map(function (u) { return { id: u.id, name: u.name, account: u.account, roleKey: u.roleKey, status: u.status }; }),
      roles: db.roles.map(function (r) { return { key: r.key, label: r.label }; }),
      enums: {
        bugStatus: ['待分诊', '待处理', '修复中', '待验证', '已关闭'],
        bugSeverity: ['致命', '严重', '一般', '轻微', '待评'],
        bugPriority: ['P1', 'P2', 'P3', 'P4'],
        bugResolution: ['已修复', '已解决', '重复', '不采纳', '无法重现', '设计如此'],
        directCloseResolution: ['重复', '不采纳', '无法重现'],
        reqStatus: ['草稿', '待评审', '已确认', '实现中', '已上线', '已关闭'],
        reqPriority: ['P0', 'P1', 'P2', 'P3'],
        iterationStatus: ['未开始', '进行中', '已结束'],
        versionStatus: ['未发布', '已发布', '已归档'],
        caseResult: ['通过', '失败', '阻塞', '未执行']
      },
      settings: { hashBench: db.settings.hashBench || null, lockMax: db.settings.lockMax, lockMinutes: db.settings.lockMinutes },
      today: U.today()
    });
  });
};
