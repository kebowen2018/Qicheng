'use strict';
/* 业务接口：甘特任务、需求、BUG、用例、迭代与版本、成员视角、通知、搜索、导出 */
const fs = require('fs');
const path = require('path');
const U = require('./util');
const store = require('./store');

module.exports = function (route, ApiError) {
  function byId(arr, id) { for (let i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i]; return null; }
  function idxOf(arr, id) { for (let i = 0; i < arr.length; i++) if (arr[i].id === id) return i; return -1; }
  function openBug(b) { return b.status !== '已关闭'; }
  function isOverdue(b) { return openBug(b) && b.dueDate && b.dueDate < U.today(); }
  function userName(ctx, id) { if (!id) return ''; const u = ctx.findUser(id); return u ? u.name : ''; }

  /* 标签 / 模块：只保留本项目内存在的 id；旧数据兼容（BUG历史上用 tags 存标签） */
  function cleanTagIds(p, arr) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    arr.forEach(function (id) { if (id && byId(p.tags || [], id) && out.indexOf(id) < 0) out.push(id); });
    return out;
  }
  function bugTagIds(b) { return Array.isArray(b.tagIds) ? b.tagIds : (Array.isArray(b.tags) ? b.tags : []); }
  function caseTagIds(c) { return Array.isArray(c.tagIds) ? c.tagIds : []; }
  function cleanModuleId(p, id) {
    if (!id) return null;
    const m = byId(p.modules || [], id);
    return m ? m.id : null;
  }
  function taxNames(p, kind, ids) {
    const arr = kind === 'tags' ? (p.tags || []) : (p.modules || []);
    const names = [];
    (ids || []).forEach(function (id) { const x = byId(arr, id); if (x) names.push(x.name); });
    return names.join('、');
  }
  function daysSpan(a, b) {
    const pa = String(a).split('-'), pb = String(b).split('-');
    return Math.round((Date.UTC(+pb[0], +pb[1] - 1, +pb[2]) - Date.UTC(+pa[0], +pa[1] - 1, +pa[2])) / 86400000);
  }
  /* 关键路径（与前端 criticalSet 同一算法）：返回在最长链上的任务 id 集合 */
  function criticalSet(tasks) {
    const map = {}; tasks.forEach(function (t) { map[t.id] = t; });
    const memo = {};
    function ef(t) {
      if (memo[t.id] !== undefined) return memo[t.id];
      memo[t.id] = -1;
      let maxDep = 0;
      (t.depIds || []).forEach(function (d) { const x = map[d]; if (x && memo[x.id] !== -1) maxDep = Math.max(maxDep, ef(x)); });
      const dur = daysSpan(t.start, t.end) + 1;
      memo[t.id] = maxDep + Math.max(1, dur);
      return memo[t.id];
    }
    let total = 0; tasks.forEach(function (t) { total = Math.max(total, ef(t)); });
    const set = {};
    tasks.forEach(function (t) { if (ef(t) === total) set[t.id] = true; });
    return set;
  }

  /* ================= 任务 / 甘特 ================= */
  route('GET', '/api/tasks', function (ctx) {
    const p = ctx.project();
    ctx.ok({ items: p.tasks, tags: p.tags, modules: p.modules, requirements: p.requirements.map(function (r) { return { id: r.id, code: r.code, title: r.title }; }) });
  }, { perm: 'project.view' });

  function cleanTask(ctx, body, old) {
    const t = old || { id: U.uid('t'), createdAt: U.nowIso(), createdBy: ctx.user.id };
    const title = U.trimStr(body.title !== undefined ? body.title : t.title, 100);
    if (!title) ctx.fail('请填写任务名称');
    const start = body.start !== undefined ? body.start : t.start;
    const end = body.end !== undefined ? body.end : t.end;
    if (!U.isDateStr(start) || !U.isDateStr(end)) ctx.fail('请填写有效的开始与结束日期');
    if (end < start) ctx.fail('结束日期不能早于开始日期');
    let progress = body.progress !== undefined ? Number(body.progress) : (t.progress || 0);
    if (isNaN(progress) || progress < 0 || progress > 100) ctx.fail('完成度应为 0–100');
    t.title = title; t.start = start; t.end = end; t.progress = Math.round(progress);
    t.ownerId = body.ownerId !== undefined ? (body.ownerId || null) : (t.ownerId || null);
    t.milestone = body.milestone !== undefined ? !!body.milestone : !!t.milestone;
    t.reqId = body.reqId !== undefined ? (body.reqId || null) : (t.reqId || null);
    t.depIds = Array.isArray(body.depIds) ? body.depIds.filter(function (d) { return d !== t.id; }) : (t.depIds || []);
    t.note = body.note !== undefined ? U.trimStr(body.note, 500) : (t.note || '');
    t.updatedAt = U.nowIso();
    return t;
  }
  route('POST', '/api/tasks', function (ctx) {
    const p = ctx.project();
    const t = cleanTask(ctx, ctx.body);
    p.tasks.push(t);
    ctx.saveProject(p);
    ctx.audit('data', '新建任务', t.title);
    ctx.ok({ task: t });
  }, { perm: 'project.edit' });

  route('PUT', '/api/tasks/:id', function (ctx) {
    const p = ctx.project();
    const t = byId(p.tasks, ctx.params.id);
    if (!t) ctx.fail('任务不存在', 404);
    if (!ctx.perm.scopeAllows(ctx.role, ctx.user, { assigneeId: null, ownerId: t.ownerId, createdBy: t.createdBy })) ctx.fail('只能编辑指派给自己的任务', 403, 'FORBIDDEN');
    const updated = cleanTask(ctx, ctx.body, t);
    const i = idxOf(p.tasks, t.id); p.tasks[i] = updated;
    ctx.saveProject(p);
    ctx.audit('data', '修改任务', updated.title);
    ctx.ok({ task: updated });
  }, { perm: 'project.edit' });

  route('DELETE', '/api/tasks/:id', function (ctx) {
    const p = ctx.project();
    const t = byId(p.tasks, ctx.params.id);
    if (!t) ctx.fail('任务不存在', 404);
    if (!ctx.perm.scopeAllows(ctx.role, ctx.user, { ownerId: t.ownerId, createdBy: t.createdBy })) ctx.fail('只能删除指派给自己的任务', 403, 'FORBIDDEN');
    p.tasks = p.tasks.filter(function (x) { return x.id !== t.id; });
    p.tasks.forEach(function (x) { x.depIds = (x.depIds || []).filter(function (d) { return d !== t.id; }); });
    p.bugs.forEach(function (b) { if (b.taskId === t.id) b.taskId = null; });
    ctx.saveProject(p);
    ctx.audit('data', '删除任务', t.title);
    ctx.ok({ ok: true });
  }, { perm: 'project.edit' });

  /* ================= 需求 ================= */
  function reqActions(req, roleKey, canDelete) {
    const out = [];
    const isMgr = roleKey === 'admin' || roleKey === 'manager' || canDelete;
    if (req.status === '草稿') out.push({ key: 'submit', label: '提交评审' });
    if (req.status === '待评审') { if (isMgr) { out.push({ key: 'confirm', label: '确认' }); out.push({ key: 'reject', label: '退回' }); } }
    if (req.status === '已确认') out.push({ key: 'start', label: '开始实现' });
    if (req.status === '实现中') { if (isMgr) out.push({ key: 'online', label: '上线' }); }
    if (['已上线', '已确认', '实现中'].indexOf(req.status) >= 0) { if (isMgr) out.push({ key: 'close', label: '关闭' }); }
    return out;
  }
  function enrichReq(ctx, p, r) {
    return {
      id: r.id, code: r.code, title: r.title, desc: r.desc || '', acceptance: r.acceptance || [], status: r.status,
      priority: r.priority || 'P2', ownerId: r.ownerId || null, iterationId: r.iterationId || null, versionId: r.versionId || null,
      tagIds: r.tagIds || [], moduleId: r.moduleId || null, createdBy: r.createdBy, createdAt: r.createdAt, updatedAt: r.updatedAt,
      taskCount: p.tasks.filter(function (t) { return t.reqId === r.id; }).length,
      bugCount: p.bugs.filter(function (b) { return b.reqId === r.id; }).length,
      openBugCount: p.bugs.filter(function (b) { return b.reqId === r.id && openBug(b); }).length,
      actions: reqActions(r, ctx.role.key, ctx.can('req.delete')),
      history: r.history || []
    };
  }
  function filterReqs(ctx, p, q) {
    let list = p.requirements.slice();
    if (q.status) list = list.filter(function (r) { return r.status === q.status; });
    if (q.priority) list = list.filter(function (r) { return r.priority === q.priority; });
    if (q.ownerId) list = list.filter(function (r) { return r.ownerId === q.ownerId; });
    if (q.iterationId) list = list.filter(function (r) { return r.iterationId === q.iterationId; });
    if (q.moduleId) list = list.filter(function (r) { return (r.moduleId || '') === q.moduleId; });
    if (q.tagId) list = list.filter(function (r) { return (r.tagIds || []).indexOf(q.tagId) >= 0; });
    if (q.kw) { const kw = String(q.kw).toLowerCase(); list = list.filter(function (r) { return (r.code + r.title + (r.desc || '')).toLowerCase().indexOf(kw) >= 0; }); }
    list.sort(function (a, b) { return (b.updatedAt || '').localeCompare(a.updatedAt || ''); });
    return list;
  }
  route('GET', '/api/requirements', function (ctx) {
    const p = ctx.project();
    const q = ctx.query;
    const list = filterReqs(ctx, p, q).map(function (r) { return enrichReq(ctx, p, r); });
    ctx.ok({ items: list, total: list.length, allCount: p.requirements.length, openCount: p.requirements.filter(function (r) { return r.status !== '已关闭'; }).length });
  }, { perm: 'req.view' });

  route('POST', '/api/requirements', function (ctx) {
    const p = ctx.project();
    const b = ctx.body;
    const title = U.trimStr(b.title, 120);
    if (!title) ctx.fail('请填写需求标题');
    const now = U.nowIso();
    const r = {
      id: U.uid('rq'), code: store.nextCode('RQ', 4), title: title, desc: U.trimStr(b.desc, 5000),
      acceptance: Array.isArray(b.acceptance) ? b.acceptance.filter(function (x) { return String(x).trim(); }).map(function (x) { return { id: U.uid('ac'), text: U.trimStr(x, 200), done: false }; }) : [],
      status: b.status === '待评审' ? '待评审' : '草稿', priority: ['P0', 'P1', 'P2', 'P3'].indexOf(b.priority) >= 0 ? b.priority : 'P2',
      ownerId: b.ownerId || null, iterationId: b.iterationId || null, versionId: b.versionId || null,
      tagIds: cleanTagIds(p, b.tagIds), moduleId: cleanModuleId(p, b.moduleId),
      createdBy: ctx.user.id, createdAt: now, updatedAt: now,
      history: [{ at: now, by: ctx.user.name, from: '', to: r_statusOf(b), op: '新建' }]
    };
    function r_statusOf(bb) { return bb.status === '待评审' ? '待评审' : '草稿'; }
    p.requirements.push(r);
    ctx.saveProject(p);
    ctx.audit('data', '新建需求', r.code + ' ' + r.title);
    if (b.status === '待评审') notifyManagers(ctx, r.code + ' 待评审：' + r.title, 'req', '#/requirements');
    ctx.ok({ requirement: enrichReq(ctx, p, r) });
  }, { perm: 'req.create' });

  route('PUT', '/api/requirements/:id', function (ctx) {
    const p = ctx.project();
    const r = byId(p.requirements, ctx.params.id);
    if (!r) ctx.fail('需求不存在', 404);
    if (!ctx.perm.scopeAllows(ctx.role, ctx.user, { ownerId: r.ownerId, createdBy: r.createdBy })) ctx.fail('只能编辑自己负责的需求', 403);
    const b = ctx.body;
    if (b.title !== undefined) {
      const t = U.trimStr(b.title, 120); if (!t) ctx.fail('请填写需求标题'); r.title = t;
    }
    if (b.desc !== undefined) r.desc = U.trimStr(b.desc, 5000);
    if (b.priority !== undefined && ['P0', 'P1', 'P2', 'P3'].indexOf(b.priority) >= 0) r.priority = b.priority;
    if (b.ownerId !== undefined) r.ownerId = b.ownerId || null;
    if (b.iterationId !== undefined) r.iterationId = b.iterationId || null;
    if (b.versionId !== undefined) r.versionId = b.versionId || null;
    if (b.moduleId !== undefined) r.moduleId = cleanModuleId(p, b.moduleId);
    if (Array.isArray(b.tagIds)) r.tagIds = cleanTagIds(p, b.tagIds);
    if (Array.isArray(b.acceptance)) {
      r.acceptance = b.acceptance.map(function (a) {
        if (typeof a === 'string') return { id: U.uid('ac'), text: U.trimStr(a, 200), done: false };
        return { id: a.id || U.uid('ac'), text: U.trimStr(a.text, 200), done: !!a.done };
      }).filter(function (a) { return a.text; });
    }
    r.updatedAt = U.nowIso();
    ctx.saveProject(p);
    ctx.audit('data', '编辑需求', r.code + ' ' + r.title);
    ctx.ok({ requirement: enrichReq(ctx, p, r) });
  }, { perm: 'req.edit' });

  route('DELETE', '/api/requirements/:id', function (ctx) {
    const p = ctx.project();
    const r = byId(p.requirements, ctx.params.id);
    if (!r) ctx.fail('需求不存在', 404);
    if (ctx.body.confirmCode !== r.code) ctx.fail('请输入需求编号「' + r.code + '」确认删除');
    const linked = p.bugs.filter(function (b) { return b.reqId === r.id; }).length + p.tasks.filter(function (t) { return t.reqId === r.id; }).length + p.cases.filter(function (c) { return c.reqId === r.id; }).length;
    if (linked > 0) ctx.fail('该需求仍有 ' + linked + ' 个关联对象（任务 / BUG / 用例），请先解除关联');
    p.requirements = p.requirements.filter(function (x) { return x.id !== r.id; });
    ctx.saveProject(p);
    ctx.audit('data', '删除需求', r.code + ' ' + r.title);
    ctx.ok({ ok: true });
  }, { perm: 'req.delete' });

  const REQ_ACTION_MAP = { submit: ['草稿', '待评审', '提交评审'], confirm: ['待评审', '已确认', '确认'], reject: ['待评审', '草稿', '退回'], start: ['已确认', '实现中', '开始实现'], online: ['实现中', '已上线', '上线'], close: ['已上线|已确认|实现中', '已关闭', '关闭'] };
  /* 需求状态机与权限校验：单条流转与批量改状态共用同一套规则，保证口径一致 */
  function reqActionCheck(ctx, r, action, note) {
    if (!ctx.perm.scopeAllows(ctx.role, ctx.user, { ownerId: r.ownerId, createdBy: r.createdBy })) return { ok: false, msg: '只能流转自己负责的需求', status: 403 };
    const def = REQ_ACTION_MAP[action];
    if (!def) return { ok: false, msg: '不支持的操作', status: 400 };
    const froms = def[0].split('|');
    if (froms.indexOf(r.status) < 0) return { ok: false, msg: '当前状态「' + r.status + '」不能执行该操作', status: 400 };
    const isMgr = ctx.role.key === 'admin' || ctx.role.key === 'manager' || ctx.can('req.delete');
    if (['confirm', 'reject', 'online', 'close'].indexOf(action) >= 0 && !isMgr) return { ok: false, msg: '仅项目经理或管理员可执行该操作', status: 403 };
    if (action === 'submit' && !(r.createdBy === ctx.user.id || isMgr)) return { ok: false, msg: '仅创建人或项目经理可提交评审', status: 403 };
    if (action === 'start' && !(r.ownerId === ctx.user.id || isMgr)) return { ok: false, msg: '仅负责人或项目经理可开始实现', status: 403 };
    if (action === 'reject' && !note) return { ok: false, msg: '退回请填写原因', status: 400 };
    return { ok: true, def: def };
  }
  function reqActionApply(ctx, r, action, def, note, opLabel) {
    const now = U.nowIso();
    r.history = r.history || [];
    r.history.push({ at: now, by: ctx.user.name, from: r.status, to: def[1], op: opLabel || def[2], note: note });
    r.status = def[1];
    if (action === 'online') r.onlineAt = now;
    if (action === 'close') r.closedAt = now;
    r.updatedAt = now;
  }
  route('POST', '/api/requirements/:id/action', function (ctx) {
    const p = ctx.project();
    const r = byId(p.requirements, ctx.params.id);
    if (!r) ctx.fail('需求不存在', 404);
    const action = ctx.body.action;
    const note = U.trimStr(ctx.body.note, 300);
    const chk = reqActionCheck(ctx, r, action, note);
    if (!chk.ok) ctx.fail(chk.msg, chk.status);
    const def = chk.def;
    reqActionApply(ctx, r, action, def, note);
    ctx.saveProject(p);
    ctx.audit('data', '需求流转', r.code + ' ' + def[2] + '（' + def[1] + '）');
    if (r.ownerId && r.ownerId !== ctx.user.id) store.notify(r.ownerId, '需求 ' + r.code + ' 已' + def[2] + '：' + r.title, 'req', '#/requirements');
    ctx.ok({ requirement: enrichReq(ctx, p, r) });
  }, { perm: 'req.edit' });

  /* 需求批量：批量改状态（按同一状态机逐条判定，不允许的跳过并说明原因）、批量指派负责人 */
  route('POST', '/api/requirements/batch', function (ctx) {
    const p = ctx.project();
    const ids = Array.isArray(ctx.body.ids) ? ctx.body.ids : [];
    const action = ctx.body.action;
    const dry = !!ctx.body.dryRun;
    if (!ids.length) ctx.fail('请先选择需求');
    if (action === 'status') {
      const op = ctx.body.op;
      const note = U.trimStr(ctx.body.note, 300);
      if (!REQ_ACTION_MAP[op]) ctx.fail('不支持的操作');
      if (op === 'reject' && !note) ctx.fail('退回请填写原因');
      let n = 0; const skipped = [];
      ids.forEach(function (id) {
        const r = byId(p.requirements, id);
        if (!r) { skipped.push({ code: id, reason: '需求不存在' }); return; }
        const chk = reqActionCheck(ctx, r, op, note);
        if (!chk.ok) { skipped.push({ code: r.code, reason: chk.msg }); return; }
        n++;
        if (dry) return;
        reqActionApply(ctx, r, op, chk.def, note, '批量' + chk.def[2]);
        if (r.ownerId && r.ownerId !== ctx.user.id) store.notify(r.ownerId, '需求 ' + r.code + ' 已' + chk.def[2] + '：' + r.title, 'req', '#/requirements');
      });
      if (!dry) {
        if (!n) ctx.fail('没有符合条件的需求（需权限与状态都允许）');
        ctx.saveProject(p);
        ctx.audit('data', '批量流转需求', op + '：成功 ' + n + ' 条，跳过 ' + skipped.length + ' 条');
      }
      ctx.ok({ affected: n, skipped: skipped.length, details: skipped.slice(0, 30) });
    } else if (action === 'assign') {
      const ownerId = ctx.body.ownerId || '';
      if (!ownerId) ctx.fail('请选择负责人');
      const au = ctx.findUser(ownerId);
      if (!au || au.status !== 'active') ctx.fail('负责人不存在或已停用');
      let n = 0; const skipped = [];
      ids.forEach(function (id) {
        const r = byId(p.requirements, id);
        if (!r) { skipped.push({ code: id, reason: '需求不存在' }); return; }
        if (!ctx.perm.scopeAllows(ctx.role, ctx.user, { ownerId: r.ownerId, createdBy: r.createdBy })) { skipped.push({ code: r.code, reason: '只能指派自己负责或创建的需求' }); return; }
        if (r.ownerId === ownerId) { skipped.push({ code: r.code, reason: '负责人未变化' }); return; }
        n++;
        if (dry) return;
        r.ownerId = ownerId; r.updatedAt = U.nowIso();
        if (ownerId !== ctx.user.id) store.notify(ownerId, '需求 ' + r.code + ' 已指派给你：' + r.title, 'req', '#/requirements');
      });
      if (!dry) {
        if (!n) ctx.fail('没有符合条件的需求（需权限与数据范围允许）');
        ctx.saveProject(p);
        ctx.audit('data', '批量指派需求', '指派给 ' + au.name + '：成功 ' + n + ' 条，跳过 ' + skipped.length + ' 条');
      }
      ctx.ok({ affected: n, skipped: skipped.length, details: skipped.slice(0, 30) });
    } else ctx.fail('不支持的操作');
  }, { perm: 'req.edit' });

  function notifyManagers(ctx, text, kind, link) {
    ctx.db.users.filter(function (u) { return u.status === 'active' && (u.roleKey === 'admin' || u.roleKey === 'manager'); }).forEach(function (u) {
      if (u.id !== ctx.user.id) store.notify(u.id, text, kind, link);
    });
  }

  /* ================= BUG ================= */
  function bugStats(p) {
    const bugs = p.bugs;
    return {
      triage: bugs.filter(function (b) { return b.status === '待分诊'; }).length,
      open: bugs.filter(openBug).length,
      major: bugs.filter(function (b) { return openBug(b) && (b.severity === '致命' || b.severity === '严重'); }).length,
      overdue: bugs.filter(isOverdue).length,
      total: bugs.length
    };
  }
  function bugActions(ctx, b) {
    const st = b.status, list = [];
    if (st === '待分诊') {
      if (ctx.can('bug.assign')) list.push({ key: 'accept', label: '受理并指派', kind: 'primary' });
      if (ctx.can('bug.verify')) list.push({ key: 'close', label: '关闭', kind: 'default' });
    } else if (st === '待处理') {
      if (ctx.can('bug.edit') && ctx.perm.scopeAllows(ctx.role, ctx.user, b)) list.push({ key: 'start', label: '开始修复', kind: 'primary' });
      if (ctx.can('bug.assign')) list.push({ key: 'accept', label: '指派', kind: 'default' });
      if (ctx.can('bug.verify')) list.push({ key: 'close', label: '关闭', kind: 'default' });
    } else if (st === '修复中') {
      if (ctx.can('bug.edit') && ctx.perm.scopeAllows(ctx.role, ctx.user, b)) list.push({ key: 'submitFix', label: '提交修复', kind: 'primary' });
      if (ctx.can('bug.assign')) list.push({ key: 'accept', label: '指派', kind: 'default' });
    } else if (st === '待验证') {
      if (ctx.can('bug.verify')) { list.push({ key: 'verifyPass', label: '验证通过', kind: 'primary' }); list.push({ key: 'verifyFail', label: '验证不通过', kind: 'default' }); list.push({ key: 'close', label: '关闭', kind: 'default' }); }
    } else if (st === '已关闭') {
      if (ctx.can('bug.reopen')) list.push({ key: 'reopen', label: '重新打开', kind: 'primary' });
    }
    return list;
  }
  function enrichBug(ctx, p, b) {
    const req = b.reqId ? byId(p.requirements, b.reqId) : null;
    const task = b.taskId ? byId(p.tasks, b.taskId) : null;
    const cs = b.caseId ? byId(p.cases, b.caseId) : null;
    return {
      id: b.id, code: b.code, title: b.title, desc: b.desc || '', steps: b.steps || '', severity: b.severity, priority: b.priority,
      status: b.status, assigneeId: b.assigneeId || null, assigneeName: userName(ctx, b.assigneeId),
      createdBy: b.createdBy, createdByName: userName(ctx, b.createdBy), createdAt: b.createdAt, updatedAt: b.updatedAt,
      dueDate: b.dueDate || '', overdue: isOverdue(b), reqId: b.reqId || null, reqCode: req ? req.code : '', taskId: b.taskId || null, taskTitle: task ? task.title : '',
      caseId: b.caseId || null, caseCode: cs ? cs.code : '', resolution: b.resolution || '', closeNote: b.closeNote || '',
      closedAt: b.closedAt || null, tags: bugTagIds(b), tagIds: bugTagIds(b), moduleId: b.moduleId || null,
      attachments: b.attachments || [], history: b.history || [], comments: b.comments || [],
      actions: bugActions(ctx, b)
    };
  }
  function filterBugs(p, q) {
    let list = p.bugs.slice();
    if (q.status) { const sts = String(q.status).split(','); list = list.filter(function (b) { return sts.indexOf(b.status) >= 0; }); }
    if (q.severity) list = list.filter(function (b) { return b.severity === q.severity; });
    if (q.assigneeId) list = list.filter(function (b) { return (b.assigneeId || '') === q.assigneeId; });
    if (q.creatorId) list = list.filter(function (b) { return b.createdBy === q.creatorId; });
    if (q.reqId) list = list.filter(function (b) { return b.reqId === q.reqId; });
    if (q.taskId) list = list.filter(function (b) { return b.taskId === q.taskId; });
    if (q.moduleId) list = list.filter(function (b) { return (b.moduleId || '') === q.moduleId; });
    if (q.tagId) list = list.filter(function (b) { return bugTagIds(b).indexOf(q.tagId) >= 0; });
    if (q.open === '1') list = list.filter(openBug);
    if (q.overdue === '1') list = list.filter(isOverdue);
    if (q.major === '1') list = list.filter(function (b) { return openBug(b) && (b.severity === '致命' || b.severity === '严重'); });
    if (q.kw) { const kw = String(q.kw).toLowerCase(); list = list.filter(function (b) { return (b.code + b.title + (b.desc || '')).toLowerCase().indexOf(kw) >= 0; }); }
    const sort = q.sort || 'updatedAt_desc';
    const key = sort.split('_')[0], dir = sort.indexOf('_asc') > 0 ? 1 : -1;
    list.sort(function (a, b) {
      let va = a[key], vb = b[key];
      if (key === 'severity') { const ord = { '致命': 0, '严重': 1, '一般': 2, '轻微': 3, '待评': 4 }; va = ord[va]; vb = ord[vb]; }
      if (va === vb) return 0;
      return va > vb ? dir : -dir;
    });
    return list;
  }
  route('GET', '/api/bugs', function (ctx) {
    const p = ctx.project();
    const q = ctx.query;
    const page = Math.max(1, Number(q.page) || 1);
    const size = Math.min(200, Math.max(1, Number(q.size) || 20));
    const all = filterBugs(p, q);
    const items = all.slice((page - 1) * size, page * size).map(function (b) { return enrichBug(ctx, p, b); });
    ctx.ok({ items: items, total: all.length, page: page, size: size, stats: bugStats(p) });
  }, { perm: 'bug.view' });

  route('GET', '/api/bugs/:id', function (ctx) {
    const p = ctx.project();
    const b = byId(p.bugs, ctx.params.id);
    if (!b) ctx.fail('BUG不存在', 404);
    ctx.ok({ bug: enrichBug(ctx, p, b) });
  }, { perm: 'bug.view' });

  function saveAttachments(ctx, bugId, list) {
    const dir = path.join(store.getAttachDir(), bugId);
    const out = [];
    if (!Array.isArray(list)) return out;
    if (list.length > 5) ctx.fail('附件最多 5 个');
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const name = U.trimStr(a.name || '附件', 120).replace(/[\\/:*?"<>|]/g, '_');
      const b64 = String(a.data || '').replace(/^data:[^,]*,/, '');
      const buf = Buffer.from(b64, 'base64');
      if (buf.length > 10 * 1024 * 1024) ctx.fail('附件「' + name + '」超过 10MB，未上传。请压缩后重试。');
      U.ensureDir(dir);
      const fn = bugId + '-' + (out.length + 1) + '-' + name;
      fs.writeFileSync(path.join(dir, fn), buf);
      out.push({ id: U.uid('att'), name: name, size: buf.length, file: fn });
    }
    return out;
  }

  route('POST', '/api/bugs', function (ctx) {
    const p = ctx.project();
    const b = ctx.body;
    const title = U.trimStr(b.title, 120);
    if (!title) ctx.fail('请填写BUG标题');
    if (String(b.title || '').length > 120) ctx.fail('标题最多 120 字');
    const now = U.nowIso();
    const bug = {
      id: U.uid('bug'), code: store.nextCode('BUG', 4), title: title, desc: U.trimStr(b.desc, 5000), steps: U.trimStr(b.steps, 5000),
      severity: ['致命', '严重', '一般', '轻微', '待评'].indexOf(b.severity) >= 0 ? b.severity : '待评',
      priority: ['P1', 'P2', 'P3', 'P4'].indexOf(b.priority) >= 0 ? b.priority : 'P3',
      status: '待分诊', assigneeId: null, createdBy: ctx.user.id, createdAt: now, updatedAt: now,
      dueDate: U.isDateStr(b.dueDate) ? b.dueDate : '', reqId: b.reqId || null, taskId: b.taskId || null, caseId: b.caseId || null,
      tagIds: cleanTagIds(p, Array.isArray(b.tagIds) ? b.tagIds : b.tags),
      moduleId: cleanModuleId(p, b.moduleId), resolution: '', closeNote: '', closedAt: null,
      attachments: [], history: [{ at: now, by: ctx.user.name, from: '', to: '待分诊', op: '新建', note: '' }], comments: []
    };
    // 直接受理（需要受理与指派权限）
    if (b.acceptNow && ctx.can('bug.assign')) {
      if (!b.assigneeId) ctx.fail('受理并指派必须选择负责人');
      bug.status = '待处理'; bug.assigneeId = b.assigneeId;
      if (U.isDateStr(b.dueDate)) bug.dueDate = b.dueDate;
      bug.history.push({ at: now, by: ctx.user.name, from: '待分诊', to: '待处理', op: '受理并指派', note: '指派给 ' + userName(ctx, b.assigneeId) });
    } else if (b.assigneeId) {
      bug.assigneeId = null;
    }
    if (Array.isArray(b.attachments) && b.attachments.length) bug.attachments = saveAttachments(ctx, bug.id, b.attachments);
    p.bugs.push(bug);
    ctx.saveProject(p);
    ctx.audit('data', '新建BUG', bug.code + ' ' + bug.title);
    if (bug.assigneeId) store.notify(bug.assigneeId, 'BUG ' + bug.code + ' 已指派给你：' + bug.title, 'bug', '#/bugs?id=' + bug.id);
    else notifyManagers(ctx, '新BUG ' + bug.code + ' 待分诊：' + bug.title, 'bug', '#/bugs?id=' + bug.id);
    ctx.ok({ bug: enrichBug(ctx, p, bug) });
  }, { perm: 'bug.create' });

  route('PUT', '/api/bugs/:id', function (ctx) {
    const p = ctx.project();
    const b = byId(p.bugs, ctx.params.id);
    if (!b) ctx.fail('BUG不存在', 404);
    if (!ctx.perm.scopeAllows(ctx.role, ctx.user, b)) ctx.fail('只能编辑指派给自己的BUG', 403);
    const body = ctx.body;
    if (body.title !== undefined) { const t = U.trimStr(body.title, 120); if (!t) ctx.fail('请填写BUG标题'); b.title = t; }
    if (body.desc !== undefined) b.desc = U.trimStr(body.desc, 5000);
    if (body.steps !== undefined) b.steps = U.trimStr(body.steps, 5000);
    if (body.severity !== undefined && ['致命', '严重', '一般', '轻微', '待评'].indexOf(body.severity) >= 0) b.severity = body.severity;
    if (body.priority !== undefined && ['P1', 'P2', 'P3', 'P4'].indexOf(body.priority) >= 0) b.priority = body.priority;
    if (body.dueDate !== undefined) b.dueDate = U.isDateStr(body.dueDate) ? body.dueDate : '';
    if (body.reqId !== undefined) b.reqId = body.reqId || null;
    if (body.taskId !== undefined) b.taskId = body.taskId || null;
    if (body.caseId !== undefined) b.caseId = body.caseId || null;
    if (body.moduleId !== undefined) b.moduleId = cleanModuleId(p, body.moduleId);
    if (Array.isArray(body.tagIds) || Array.isArray(body.tags)) b.tagIds = cleanTagIds(p, Array.isArray(body.tagIds) ? body.tagIds : body.tags);
    if (Array.isArray(body.attachments) && body.attachments.length) {
      const add = saveAttachments(ctx, b.id, body.attachments);
      b.attachments = (b.attachments || []).concat(add);
      if (b.attachments.length > 5) ctx.fail('附件最多 5 个');
    }
    b.updatedAt = U.nowIso();
    ctx.saveProject(p);
    ctx.audit('data', '编辑BUG', b.code + ' ' + b.title);
    ctx.ok({ bug: enrichBug(ctx, p, b) });
  }, { perm: 'bug.edit' });

  route('DELETE', '/api/bugs/:id', function (ctx) {
    const p = ctx.project();
    const b = byId(p.bugs, ctx.params.id);
    if (!b) ctx.fail('BUG不存在', 404);
    if (ctx.body.confirmCode !== b.code) ctx.fail('请输入BUG编号「' + b.code + '」确认删除');
    p.bugs = p.bugs.filter(function (x) { return x.id !== b.id; });
    ctx.saveProject(p);
    ctx.audit('data', '删除BUG', b.code + ' ' + b.title);
    ctx.ok({ ok: true });
  }, { perm: 'bug.delete' });

  /* 附件：浏览器可预览的类型（图片 / PDF / 纯文本）按 inline 返回便于预览；?download=1 强制下载 */
  const ATT_MIME = {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.bmp': 'image/bmp', '.webp': 'image/webp', '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
    '.md': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav'
  };
  route('GET', '/api/bugs/:id/attachments/:aid', function (ctx) {
    const p = ctx.project();
    const b = byId(p.bugs, ctx.params.id);
    if (!b) ctx.fail('BUG不存在', 404);
    const a = (b.attachments || []).filter(function (x) { return x.id === ctx.params.aid; })[0];
    if (!a) ctx.fail('附件不存在', 404);
    const file = path.join(store.getAttachDir(), b.id, a.file);
    if (!fs.existsSync(file)) ctx.fail('附件文件已不存在', 404);
    const ext = path.extname(a.name || a.file || '').toLowerCase();
    const mime = ATT_MIME[ext] || 'application/octet-stream';
    const inline = !!ATT_MIME[ext] && ctx.query.download !== '1';
    ctx.res.writeHead(200, {
      'Content-Type': mime,
      'Content-Disposition': (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(a.name || a.file),
      'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store'
    });
    ctx.res.end(fs.readFileSync(file));
  }, { perm: 'bug.view' });

  /* BUG状态流转 */
  route('POST', '/api/bugs/:id/action', function (ctx) {
    const p = ctx.project();
    const b = byId(p.bugs, ctx.params.id);
    if (!b) ctx.fail('BUG不存在', 404);
    const action = ctx.body.action;
    const note = U.trimStr(ctx.body.note, 500);
    const now = U.nowIso();
    const from = b.status;
    function push(to, op, extra) {
      b.history.push({ at: now, by: ctx.user.name, from: from, to: to, op: op, note: note || (extra && extra.note) || '', resolution: extra && extra.resolution || '' });
    }
    if (action === 'accept') {
      if (!ctx.can('bug.assign')) ctx.fail('仅测试、项目经理或管理员可受理与指派', 403);
      if (from !== '待分诊' && from !== '待处理') ctx.fail('当前状态不能受理或指派');
      const assigneeId = ctx.body.assigneeId || b.assigneeId;
      if (!assigneeId) ctx.fail('受理与指派必须选择负责人');
      const au = ctx.findUser(assigneeId);
      if (!au || au.status !== 'active') ctx.fail('负责人不存在或已停用');
      if (ctx.body.dueDate !== undefined) b.dueDate = U.isDateStr(ctx.body.dueDate) ? ctx.body.dueDate : b.dueDate || '';
      b.assigneeId = assigneeId;
      if (from === '待分诊') { b.status = '待处理'; push('待处理', '受理并指派', { note: '指派给 ' + au.name }); }
      else { push('待处理', '指派', { note: '指派给 ' + au.name }); }
      store.notify(assigneeId, 'BUG ' + b.code + ' 已指派给你：' + b.title, 'bug', '#/bugs?id=' + b.id);
    } else if (action === 'start') {
      if (!ctx.can('bug.edit')) ctx.fail('没有编辑BUG的权限', 403);
      if (!ctx.perm.scopeAllows(ctx.role, ctx.user, b) && b.assigneeId !== ctx.user.id) ctx.fail('只能处理指派给自己的BUG', 403);
      if (from !== '待处理') ctx.fail('仅待处理的BUG可以开始修复');
      b.status = '修复中'; push('修复中', '开始修复');
    } else if (action === 'submitFix') {
      if (!ctx.can('bug.edit')) ctx.fail('没有编辑BUG的权限', 403);
      if (!ctx.perm.scopeAllows(ctx.role, ctx.user, b) && b.assigneeId !== ctx.user.id) ctx.fail('只能处理指派给自己的BUG', 403);
      if (from !== '修复中') ctx.fail('仅修复中的BUG可以提交修复');
      if (!note) ctx.fail('请填写修复说明');
      b.status = '待验证'; push('待验证', '提交修复');
      notifyManagers(ctx, 'BUG ' + b.code + ' 待验证：' + b.title, 'bug', '#/bugs?id=' + b.id);
      store.notify(b.createdBy, 'BUG ' + b.code + ' 已提交修复，待验证：' + b.title, 'bug', '#/bugs?id=' + b.id);
    } else if (action === 'verifyPass') {
      if (!ctx.can('bug.verify')) ctx.fail('仅测试、项目经理或管理员可验证与关闭', 403);
      if (from !== '待验证') ctx.fail('仅待验证的BUG可以验证通过');
      const res = ctx.body.resolution || '已修复';
      if (['已修复', '已解决', '重复', '不采纳', '无法重现', '设计如此'].indexOf(res) < 0) ctx.fail('请选择有效的解决结果');
      b.status = '已关闭'; b.resolution = res; b.closedAt = now; b.closeNote = note;
      push('已关闭', '验证通过', { resolution: res });
      store.notify(b.assigneeId, 'BUG ' + b.code + ' 验证通过并关闭：' + b.title, 'bug', '#/bugs?id=' + b.id);
    } else if (action === 'verifyFail') {
      if (!ctx.can('bug.verify')) ctx.fail('仅测试、项目经理或管理员可验证与关闭', 403);
      if (from !== '待验证') ctx.fail('仅待验证的BUG可以验证不通过');
      if (!note) ctx.fail('验证不通过请填写原因');
      b.status = '修复中'; push('修复中', '验证不通过');
      store.notify(b.assigneeId, 'BUG ' + b.code + ' 验证不通过，已退回修复中：' + b.title, 'bug', '#/bugs?id=' + b.id);
    } else if (action === 'close') {
      if (!ctx.can('bug.verify')) ctx.fail('仅测试、项目经理或管理员可关闭BUG', 403);
      if (['待分诊', '待处理', '待验证'].indexOf(from) < 0) ctx.fail('当前状态不能直接关闭');
      const res = ctx.body.resolution || '';
      const allowed = from === '待分诊' ? ['重复', '不采纳', '无法重现'] : ['已修复', '已解决', '重复', '不采纳', '无法重现', '设计如此'];
      if (allowed.indexOf(res) < 0) ctx.fail(from === '待分诊' ? '待分诊直接关闭的解决结果仅支持：重复 / 不采纳 / 无法重现' : '请选择解决结果');
      if (!note) ctx.fail('关闭BUG必须填写说明');
      b.status = '已关闭'; b.resolution = res; b.closedAt = now; b.closeNote = note;
      push('已关闭', '关闭', { resolution: res });
      if (b.assigneeId) store.notify(b.assigneeId, 'BUG ' + b.code + ' 已关闭（' + res + '）：' + b.title, 'bug', '#/bugs?id=' + b.id);
    } else if (action === 'reopen') {
      if (!ctx.can('bug.reopen')) ctx.fail('仅测试、项目经理或管理员可重新打开', 403);
      if (from !== '已关闭') ctx.fail('仅已关闭的BUG可以重新打开');
      if (!note) ctx.fail('重新打开必须填写原因');
      b.status = '待处理'; b.prevResolution = b.resolution; b.resolution = ''; b.closedAt = null;
      push('待处理', '重新打开');
      if (b.assigneeId) store.notify(b.assigneeId, 'BUG ' + b.code + ' 被重新打开：' + b.title + '（' + note + '）', 'bug', '#/bugs?id=' + b.id);
    } else {
      ctx.fail('不支持的操作');
    }
    b.updatedAt = now;
    ctx.saveProject(p);
    ctx.audit('data', 'BUG流转', b.code + ' ' + action + '（' + from + ' → ' + b.status + '）');
    ctx.ok({ bug: enrichBug(ctx, p, b) });
  });

  route('POST', '/api/bugs/:id/undo-close', function (ctx) {
    const p = ctx.project();
    const b = byId(p.bugs, ctx.params.id);
    if (!b) ctx.fail('BUG不存在', 404);
    if (b.status !== '已关闭' || !b.history || b.history[b.history.length - 1].op.indexOf('关闭') < 0 && b.history[b.history.length - 1].op.indexOf('通过') < 0) ctx.fail('该BUG当前不可撤销关闭');
    const last = b.history[b.history.length - 1];
    if (Date.now() - new Date(last.at).getTime() > 10000) ctx.fail('已超过可撤销时间（8 秒）');
    const to = last.from || '待处理';
    b.history.push({ at: U.nowIso(), by: ctx.user.name, from: '已关闭', to: to, op: '撤销关闭', note: '撤销关闭操作' });
    b.status = to; b.resolution = ''; b.closedAt = null;
    b.updatedAt = U.nowIso();
    ctx.saveProject(p);
    ctx.audit('data', '撤销关闭BUG', b.code);
    ctx.ok({ bug: enrichBug(ctx, p, b) });
  });

  route('POST', '/api/bugs/:id/comments', function (ctx) {
    const p = ctx.project();
    const b = byId(p.bugs, ctx.params.id);
    if (!b) ctx.fail('BUG不存在', 404);
    const text = U.trimStr(ctx.body.text, 1000);
    if (!text) ctx.fail('请填写评论内容');
    b.comments = b.comments || [];
    b.comments.push({ id: U.uid('cm'), by: ctx.user.id, byName: ctx.user.name, at: U.nowIso(), text: text });
    b.updatedAt = U.nowIso();
    ctx.saveProject(p);
    ctx.ok({ bug: enrichBug(ctx, p, b) });
  }, { perm: 'bug.view' });

  /* 批量操作：受理并指派 / 指派（已受理未关闭的BUG改负责人）/ 关闭；dryRun 仅统计影响条数用于二次确认 */
  route('POST', '/api/bugs/batch', function (ctx) {
    const p = ctx.project();
    const ids = Array.isArray(ctx.body.ids) ? ctx.body.ids : [];
    const action = ctx.body.action;
    const dry = !!ctx.body.dryRun;
    if (!ids.length) ctx.fail('请先选择BUG');
    if (['accept', 'assign', 'close'].indexOf(action) < 0) ctx.fail('不支持的操作');
    const now = U.nowIso();
    let n = 0, skipped = 0;
    ids.forEach(function (id) {
      const b = byId(p.bugs, id);
      if (!b) { skipped++; return; }
      if (action === 'accept') {
        if (!ctx.can('bug.assign') || b.status !== '待分诊' || !ctx.body.assigneeId) { skipped++; return; }
        const au = ctx.findUser(ctx.body.assigneeId);
        if (!au || au.status !== 'active') { skipped++; return; }
        n++;
        if (dry) return;
        b.history.push({ at: now, by: ctx.user.name, from: '待分诊', to: '待处理', op: '批量受理并指派', note: '指派给 ' + au.name + (U.isDateStr(ctx.body.dueDate) ? '，应完成日期 ' + ctx.body.dueDate : ''), resolution: '' });
        b.status = '待处理'; b.assigneeId = au.id; b.updatedAt = now;
        if (U.isDateStr(ctx.body.dueDate)) b.dueDate = ctx.body.dueDate;
        store.notify(au.id, 'BUG ' + b.code + ' 已指派给你：' + b.title, 'bug', '#/bugs?id=' + b.id);
      } else if (action === 'assign') {
        if (!ctx.can('bug.assign') || ['待处理', '修复中', '待验证'].indexOf(b.status) < 0 || !ctx.body.assigneeId) { skipped++; return; }
        const au = ctx.findUser(ctx.body.assigneeId);
        if (!au || au.status !== 'active') { skipped++; return; }
        if (b.assigneeId === au.id) { skipped++; return; }
        n++;
        if (dry) return;
        b.history.push({ at: now, by: ctx.user.name, from: b.status, to: b.status, op: '批量指派', note: '指派给 ' + au.name, resolution: '' });
        b.assigneeId = au.id; b.updatedAt = now;
        store.notify(au.id, 'BUG ' + b.code + ' 已指派给你：' + b.title, 'bug', '#/bugs?id=' + b.id);
      } else if (action === 'close') {
        if (!ctx.can('bug.verify') || ['待分诊', '待处理', '待验证'].indexOf(b.status) < 0) { skipped++; return; }
        const res = ctx.body.resolution || '';
        const allowed = b.status === '待分诊' ? ['重复', '不采纳', '无法重现'] : ['已修复', '已解决', '重复', '不采纳', '无法重现', '设计如此'];
        if (allowed.indexOf(res) < 0 || !ctx.body.note) { skipped++; return; }
        n++;
        if (dry) return;
        b.history.push({ at: now, by: ctx.user.name, from: b.status, to: '已关闭', op: '批量关闭', note: ctx.body.note, resolution: res });
        b.status = '已关闭'; b.resolution = res; b.closedAt = now; b.closeNote = ctx.body.note; b.updatedAt = now;
      }
    });
    if (!dry) {
      if (!n) ctx.fail('没有符合条件的BUG（需权限与状态都允许）');
      ctx.saveProject(p);
      ctx.audit('data', '批量操作BUG', action + '：成功 ' + n + ' 条，跳过 ' + skipped + ' 条');
    }
    ctx.ok({ affected: n, skipped: skipped });
  });

  /* ================= 测试用例 ================= */
  route('GET', '/api/cases', function (ctx) {
    const p = ctx.project();
    const q = ctx.query;
    let list = p.cases.slice();
    if (q.moduleId) list = list.filter(function (c) { return c.moduleId === q.moduleId; });
    if (q.tagId) list = list.filter(function (c) { return caseTagIds(c).indexOf(q.tagId) >= 0; });
    if (q.result) list = list.filter(function (c) { return (c.lastResult || '未执行') === q.result; });
    if (q.kw) { const kw = String(q.kw).toLowerCase(); list = list.filter(function (c) { return (c.code + c.title).toLowerCase().indexOf(kw) >= 0; }); }
    const executed = list.filter(function (c) { return c.lastResult && c.lastResult !== '未执行'; });
    const passed = executed.filter(function (c) { return c.lastResult === '通过'; });
    const reqMap = {}; p.requirements.forEach(function (r) { reqMap[r.id] = r.code; });
    list.forEach(function (c) { c.reqCode = c.reqId ? (reqMap[c.reqId] || '') : ''; });
    ctx.ok({
      items: list, total: list.length, modules: p.modules,
      progress: { total: list.length, executed: executed.length, passed: passed.length, passRate: executed.length ? Math.round(passed.length / executed.length * 100) : 0 }
    });
  }, { perm: 'test.view' });

  function cleanCase(ctx, body, old) {
    const p = ctx.project();
    const c = old || { id: U.uid('tc'), createdAt: U.nowIso(), createdBy: ctx.user.id, lastResult: '未执行' };
    const title = U.trimStr(body.title !== undefined ? body.title : c.title, 120);
    if (!title) ctx.fail('请填写用例标题');
    c.title = title;
    c.moduleId = body.moduleId !== undefined ? cleanModuleId(p, body.moduleId) : (c.moduleId || null);
    c.tagIds = body.tagIds !== undefined ? cleanTagIds(p, body.tagIds) : (c.tagIds || []);
    c.precondition = body.precondition !== undefined ? U.trimStr(body.precondition, 1000) : (c.precondition || '');
    if (Array.isArray(body.steps)) {
      c.steps = body.steps.map(function (s) { return { op: U.trimStr(s.op, 500), exp: U.trimStr(s.exp, 500) }; }).filter(function (s) { return s.op || s.exp; });
    } else c.steps = c.steps || [];
    c.priority = ['P0', 'P1', 'P2', 'P3'].indexOf(body.priority) >= 0 ? body.priority : (c.priority || 'P2');
    c.reqId = body.reqId !== undefined ? (body.reqId || null) : (c.reqId || null);
    c.status = body.status === '停用' ? '停用' : (old ? c.status : '启用');
    c.updatedAt = U.nowIso();
    return c;
  }
  route('POST', '/api/cases', function (ctx) {
    const p = ctx.project();
    const c = cleanCase(ctx, ctx.body);
    c.code = store.nextCode('TC', 4);
    p.cases.push(c);
    ctx.saveProject(p);
    ctx.audit('data', '新建用例', c.code + ' ' + c.title);
    ctx.ok({ case: c });
  }, { perm: 'test.manage' });

  /* 用例 CSV 导入：先校验预览，再确认导入。
     列：标题*, 所属模块, 优先级(P0-P3), 前置条件, 操作步骤, 预期结果；标题留空的行视为上一条用例的下一步骤。 */
  function parseCaseImport(ctx, csv) {
    const p = ctx.project();
    const rows = U.parseCsv(csv);
    const list = [];
    let cur = null, headerSkipped = false;
    rows.forEach(function (cols, idx) {
      const line = idx + 1;
      if (!headerSkipped && /标题|title/i.test(String(cols[0] || '')) && /操作|步骤|step|预期/i.test(String(cols[4] || '') + String(cols[5] || ''))) { headerSkipped = true; return; }
      const title = U.trimStr(cols[0], 200), modName = U.trimStr(cols[1], 30), prio = U.trimStr(cols[2], 4), pre = String(cols[3] || '').trim(), op = U.trimStr(cols[4], 500), exp = U.trimStr(cols[5], 500);
      if (title) {
        cur = { line: line, title: title, moduleName: modName, priority: ['P0', 'P1', 'P2', 'P3'].indexOf(prio) >= 0 ? prio : 'P2', precondition: pre.slice(0, 1000), steps: [], reason: '' };
        if (op || exp) cur.steps.push({ op: op, exp: exp });
        list.push(cur);
      } else if (cur) {
        if (op || exp) cur.steps.push({ op: op, exp: exp });
      } else {
        list.push({ line: line, title: '', moduleName: modName, priority: 'P2', precondition: '', steps: [], reason: '缺少标题（且不是任何用例的后续步骤）' });
      }
    });
    list.forEach(function (it) {
      if (it.reason) return;
      if (!it.title) it.reason = '缺少标题';
      else if (it.title.length > 120) it.reason = '标题超过 120 字';
      const mod = it.moduleName ? (p.modules || []).filter(function (m) { return m.name === it.moduleName; })[0] : null;
      it.moduleId = mod ? mod.id : null;
      it.moduleNew = !!it.moduleName && !mod;
      it.stepCount = it.steps.length;
      it.ok = !it.reason;
    });
    return list;
  }
  route('POST', '/api/cases/import/preview', function (ctx) {
    const list = parseCaseImport(ctx, ctx.body.csv);
    ctx.ok({
      items: list, addCount: list.filter(function (x) { return x.ok; }).length, skipCount: list.filter(function (x) { return !x.ok; }).length,
      newModules: list.filter(function (x) { return x.moduleNew; }).map(function (x) { return x.moduleName; }).filter(function (v, i, a) { return a.indexOf(v) === i; }),
      canCreateModule: ctx.can('tag.manage')
    });
  }, { perm: 'test.manage' });

  route('POST', '/api/cases/import/commit', function (ctx) {
    const p = ctx.project();
    const items = Array.isArray(ctx.body.items) ? ctx.body.items : [];
    let created = 0;
    const skipped = [];
    items.forEach(function (it) {
      const title = U.trimStr(it && it.title, 120);
      if (!it || it.ok === false || !title) { skipped.push({ line: it && it.line, title: title || '', reason: (it && it.reason) || '校验未通过' }); return; }
      let moduleId = null;
      if (it.moduleName) {
        let mod = (p.modules || []).filter(function (m) { return m.name === it.moduleName; })[0];
        if (!mod && ctx.can('tag.manage')) {
          mod = { id: U.uid('md'), name: U.trimStr(it.moduleName, 30) };
          p.modules.push(mod);
          ctx.audit('data', '新建模块', mod.name);
        }
        moduleId = mod ? mod.id : null;
      }
      const steps = (Array.isArray(it.steps) ? it.steps : []).map(function (s) { return { op: U.trimStr(s && s.op, 500), exp: U.trimStr(s && s.exp, 500) }; }).filter(function (s) { return s.op || s.exp; });
      const c = {
        id: U.uid('tc'), code: store.nextCode('TC', 4), title: title, moduleId: moduleId, tagIds: [],
        precondition: U.trimStr(it.precondition, 1000), steps: steps,
        priority: ['P0', 'P1', 'P2', 'P3'].indexOf(it.priority) >= 0 ? it.priority : 'P2',
        reqId: null, status: '启用', lastResult: '未执行', createdAt: U.nowIso(), createdBy: ctx.user.id, updatedAt: U.nowIso()
      };
      p.cases.push(c); created++;
    });
    if (created) {
      ctx.saveProject(p);
      ctx.audit('data', '导入用例', '新增 ' + created + ' 条，跳过 ' + skipped.length + ' 条');
    }
    ctx.ok({ created: created, skipped: skipped });
  }, { perm: 'test.manage' });

  route('PUT', '/api/cases/:id', function (ctx) {
    const p = ctx.project();
    const c = byId(p.cases, ctx.params.id);
    if (!c) ctx.fail('用例不存在', 404);
    const updated = cleanCase(ctx, ctx.body, c);
    const i = idxOf(p.cases, c.id); p.cases[i] = updated;
    ctx.saveProject(p);
    ctx.audit('data', '编辑用例', updated.code + ' ' + updated.title);
    ctx.ok({ case: updated });
  }, { perm: 'test.manage' });

  route('POST', '/api/cases/:id/toggle', function (ctx) {
    const p = ctx.project();
    const c = byId(p.cases, ctx.params.id);
    if (!c) ctx.fail('用例不存在', 404);
    c.status = c.status === '启用' ? '停用' : '启用'; c.updatedAt = U.nowIso();
    ctx.saveProject(p);
    ctx.audit('data', (c.status === '启用' ? '启用' : '停用') + '用例', c.code);
    ctx.ok({ case: c });
  }, { perm: 'test.manage' });

  route('POST', '/api/cases/:id/run', function (ctx) {
    const p = ctx.project();
    const c = byId(p.cases, ctx.params.id);
    if (!c) ctx.fail('用例不存在', 404);
    const result = ctx.body.result;
    if (['通过', '失败', '阻塞'].indexOf(result) < 0) ctx.fail('请选择执行结果（通过 / 失败 / 阻塞）');
    if (c.status === '停用') ctx.fail('已停用的用例不能执行');
    const run = { id: U.uid('run'), caseId: c.id, caseCode: c.code, result: result, actual: U.trimStr(ctx.body.actual, 500), at: U.nowIso(), by: ctx.user.id, byName: ctx.user.name };
    p.caseRuns.push(run);
    c.lastResult = result; c.lastRunAt = run.at; c.lastRunBy = ctx.user.name;
    c.updatedAt = run.at;
    ctx.saveProject(p);
    ctx.audit('data', '执行用例', c.code + '：' + result);
    ctx.ok({ case: c, run: run });
  }, { perm: 'test.execute' });

  route('GET', '/api/cases/:id/runs', function (ctx) {
    const p = ctx.project();
    const c = byId(p.cases, ctx.params.id);
    if (!c) ctx.fail('用例不存在', 404);
    ctx.ok({ runs: p.caseRuns.filter(function (r) { return r.caseId === c.id; }).slice().reverse() });
  }, { perm: 'test.view' });

  /* ================= 迭代与版本 ================= */
  route('GET', '/api/iterations', function (ctx) {
    const p = ctx.project();
    const its = p.iterations.map(function (it) {
      const reqs = p.requirements.filter(function (r) { return r.iterationId === it.id; });
      const bugs = p.bugs.filter(function (b) { return b.iterationId === it.id; });
      const tasks = p.tasks.filter(function (t) { return t.iterationId === it.id; });
      const validReqs = reqs.filter(function (r) { return r.status !== '草稿'; });
      const online = validReqs.filter(function (r) { return r.status === '已上线'; });
      return { id: it.id, name: it.name, start: it.start, end: it.end, goal: it.goal || '', status: it.status, createdAt: it.createdAt,
        reqTotal: reqs.length, reqOnline: online.length, deliveryRate: validReqs.length ? Math.round(online.length / validReqs.length * 100) : 0,
        openBugCount: bugs.filter(openBug).length, overdueTaskCount: tasks.filter(function (t) { return t.progress < 100 && t.end < U.today(); }).length };
    });
    const versions = p.versions.map(function (v) {
      const reqs = p.requirements.filter(function (r) { return r.versionId === v.id; });
      const bugs = p.bugs.filter(function (b) { return b.versionId === v.id; });
      return { id: v.id, name: v.name, desc: v.desc || '', status: v.status, releaseDate: v.releaseDate || '', createdAt: v.createdAt,
        reqCodes: reqs.map(function (r) { return r.code + ' ' + r.title; }), reqIds: reqs.map(function (r) { return r.id; }),
        bugCodes: bugs.filter(function (b) { return b.status === '已关闭'; }).map(function (b) { return b.code + ' ' + b.title + '（' + b.resolution + '）'; }) };
    });
    ctx.ok({ iterations: its, versions: versions, requirements: p.requirements.map(function (r) { return { id: r.id, code: r.code, title: r.title, status: r.status, iterationId: r.iterationId || null, versionId: r.versionId || null, priority: r.priority, ownerId: r.ownerId || null }; }), bugs: p.bugs.map(function (b) { return { id: b.id, code: b.code, title: b.title, status: b.status, iterationId: b.iterationId || null, versionId: b.versionId || null, severity: b.severity, assigneeId: b.assigneeId || null }; }), tasks: p.tasks.map(function (t) { return { id: t.id, title: t.title, progress: t.progress, ownerId: t.ownerId || null, start: t.start, end: t.end, iterationId: t.iterationId || null }; }) });
  }, { perm: 'project.view' });

  route('POST', '/api/iterations', function (ctx) {
    const p = ctx.project();
    const b = ctx.body;
    const name = U.trimStr(b.name, 60);
    if (!name) ctx.fail('请填写迭代名称');
    if (p.iterations.some(function (i) { return i.name === name; })) ctx.fail('迭代名称已存在');
    if (!U.isDateStr(b.start) || !U.isDateStr(b.end)) ctx.fail('请填写起止日期');
    if (b.end < b.start) ctx.fail('结束日期不能早于开始日期');
    const status = ['未开始', '进行中', '已结束'].indexOf(b.status) >= 0 ? b.status : '未开始';
    if (status === '进行中' && p.iterations.some(function (i) { return i.status === '进行中'; })) ctx.fail('同一项目同时只能有一个「进行中」迭代');
    const it = { id: U.uid('it'), name: name, start: b.start, end: b.end, goal: U.trimStr(b.goal, 500), status: status, createdAt: U.nowIso(), createdBy: ctx.user.id };
    p.iterations.push(it);
    ctx.saveProject(p);
    ctx.audit('data', '新建迭代', name);
    ctx.ok({ iteration: it });
  }, { perm: 'iter.manage' });

  route('PUT', '/api/iterations/:id', function (ctx) {
    const p = ctx.project();
    const it = byId(p.iterations, ctx.params.id);
    if (!it) ctx.fail('迭代不存在', 404);
    const b = ctx.body;
    if (b.name !== undefined) { const n = U.trimStr(b.name, 60); if (!n) ctx.fail('请填写迭代名称'); if (p.iterations.some(function (x) { return x.id !== it.id && x.name === n; })) ctx.fail('迭代名称已存在'); it.name = n; }
    if (b.start !== undefined) it.start = b.start;
    if (b.end !== undefined) it.end = b.end;
    if (!U.isDateStr(it.start) || !U.isDateStr(it.end) || it.end < it.start) ctx.fail('起止日期不正确');
    if (b.goal !== undefined) it.goal = U.trimStr(b.goal, 500);
    if (b.status !== undefined) {
      if (['未开始', '进行中', '已结束'].indexOf(b.status) < 0) ctx.fail('状态不正确');
      if (b.status === '进行中' && p.iterations.some(function (x) { return x.id !== it.id && x.status === '进行中'; })) ctx.fail('同一项目同时只能有一个「进行中」迭代');
      it.status = b.status;
    }
    ctx.saveProject(p);
    ctx.audit('data', '编辑迭代', it.name);
    ctx.ok({ iteration: it });
  }, { perm: 'iter.manage' });

  route('DELETE', '/api/iterations/:id', function (ctx) {
    const p = ctx.project();
    const it = byId(p.iterations, ctx.params.id);
    if (!it) ctx.fail('迭代不存在', 404);
    p.iterations = p.iterations.filter(function (x) { return x.id !== it.id; });
    p.requirements.forEach(function (r) { if (r.iterationId === it.id) r.iterationId = null; });
    p.bugs.forEach(function (b) { if (b.iterationId === it.id) b.iterationId = null; });
    p.tasks.forEach(function (t) { if (t.iterationId === it.id) t.iterationId = null; });
    ctx.saveProject(p);
    ctx.audit('data', '删除迭代', it.name);
    ctx.ok({ ok: true });
  }, { perm: 'iter.manage' });

  route('POST', '/api/versions', function (ctx) {
    const p = ctx.project();
    const name = U.trimStr(ctx.body.name, 40);
    if (!/^v\d+\.\d+\.\d+$/.test(name)) ctx.fail('版本号格式应为 v主.次.修订，如 v1.0.0');
    if (p.versions.some(function (v) { return v.name === name; })) ctx.fail('版本号已存在');
    const v = { id: U.uid('ver'), name: name, desc: U.trimStr(ctx.body.desc, 2000), status: '未发布', releaseDate: '', createdAt: U.nowIso(), createdBy: ctx.user.id };
    p.versions.push(v);
    ctx.saveProject(p);
    ctx.audit('data', '新建版本', name);
    ctx.ok({ version: v });
  }, { perm: 'iter.manage' });

  route('PUT', '/api/versions/:id', function (ctx) {
    const p = ctx.project();
    const v = byId(p.versions, ctx.params.id);
    if (!v) ctx.fail('版本不存在', 404);
    if (v.status !== '未发布') ctx.fail('已发布或已归档的版本不可修改');
    if (ctx.body.desc !== undefined) v.desc = U.trimStr(ctx.body.desc, 2000);
    if (ctx.body.name !== undefined) {
      const name = U.trimStr(ctx.body.name, 40);
      if (!/^v\d+\.\d+\.\d+$/.test(name)) ctx.fail('版本号格式应为 v主.次.修订');
      if (p.versions.some(function (x) { return x.id !== v.id && x.name === name; })) ctx.fail('版本号已存在');
      v.name = name;
    }
    ctx.saveProject(p);
    ctx.audit('data', '编辑版本', v.name);
    ctx.ok({ version: v });
  }, { perm: 'iter.manage' });

  route('POST', '/api/versions/:id/publish', function (ctx) {
    const p = ctx.project();
    const v = byId(p.versions, ctx.params.id);
    if (!v) ctx.fail('版本不存在', 404);
    if (v.status !== '未发布') ctx.fail('该版本已发布');
    v.status = '已发布'; v.releaseDate = U.today();
    ctx.saveProject(p);
    ctx.audit('data', '发布版本', v.name);
    ctx.ok({ version: v });
  }, { perm: 'iter.manage' });

  /* 通过需求/BUG/任务挂载到迭代或版本 */
  route('POST', '/api/assign', function (ctx) {
    const p = ctx.project();
    const kind = ctx.body.kind, id = ctx.body.id, field = ctx.body.field, value = ctx.body.value || null;
    if (['iterationId', 'versionId'].indexOf(field) < 0) ctx.fail('参数有误');
    let obj = null;
    if (kind === 'requirement') obj = byId(p.requirements, id);
    else if (kind === 'bug') obj = byId(p.bugs, id);
    else if (kind === 'task') obj = byId(p.tasks, id);
    if (!obj) ctx.fail('对象不存在', 404);
    if (field === 'versionId' && value) {
      const v = byId(p.versions, value);
      if (!v) ctx.fail('版本不存在', 404);
      if (v.status !== '未发布') ctx.fail('已发布版本不可再增删关联对象');
    }
    if (field === 'iterationId' && value) {
      const it = byId(p.iterations, value);
      if (!it) ctx.fail('迭代不存在', 404);
      if (it.status === '已结束') ctx.fail('已结束的迭代不能再拖入对象');
    }
    obj[field] = value;
    obj.updatedAt = U.nowIso();
    ctx.saveProject(p);
    ctx.audit('data', '归属调整', kind + ' ' + (obj.code || obj.title) + ' ' + field + ' → ' + (value || '清空'));
    ctx.ok({ ok: true });
  }, { perm: 'iter.manage' });

  /* ================= 标签与模块 ================= */
  function kindOf(k) { return k === 'tags' ? 'tags' : (k === 'modules' ? 'modules' : null); }
  function kindLabel(kind) { return kind === 'tags' ? '标签' : '模块'; }
  route('GET', '/api/taxonomy', function (ctx) {
    const p = ctx.project();
    ctx.ok({ tags: p.tags, modules: p.modules });
  });
  route('POST', '/api/taxonomy/:kind', function (ctx) {
    const p = ctx.project();
    const kind = kindOf(ctx.params.kind);
    if (!kind) ctx.fail('参数有误');
    const name = U.trimStr(ctx.body.name, 30);
    if (!name) ctx.fail('请填写名称');
    if (p[kind].some(function (x) { return x.name === name; })) ctx.fail('名称已存在');
    const item = { id: U.uid(kind === 'tags' ? 'tg' : 'md'), name: name };
    p[kind].push(item);
    ctx.saveProject(p);
    ctx.audit('data', '新建' + kindLabel(kind), name);
    ctx.ok({ item: item, tags: p.tags, modules: p.modules });
  }, { perm: 'tag.manage' });
  route('PUT', '/api/taxonomy/:kind/:id', function (ctx) {
    const p = ctx.project();
    const kind = kindOf(ctx.params.kind);
    if (!kind) ctx.fail('参数有误');
    const item = byId(p[kind], ctx.params.id);
    if (!item) ctx.fail(kindLabel(kind) + '不存在', 404);
    const name = U.trimStr(ctx.body.name, 30);
    if (!name) ctx.fail('请填写名称');
    if (p[kind].some(function (x) { return x.id !== item.id && x.name === name; })) ctx.fail('名称已存在');
    const old = item.name;
    item.name = name;
    // 同步冗余在BUG旧字段上的标签名（若存在）
    if (kind === 'tags') p.bugs.forEach(function (b) { if (Array.isArray(b.tags)) b.tags = b.tags.map(function (t) { return t === old ? name : t; }); });
    ctx.saveProject(p);
    ctx.audit('data', '重命名' + kindLabel(kind), old + ' → ' + name);
    ctx.ok({ item: item, tags: p.tags, modules: p.modules });
  }, { perm: 'tag.manage' });
  route('DELETE', '/api/taxonomy/:kind/:id', function (ctx) {
    const p = ctx.project();
    const kind = kindOf(ctx.params.kind);
    if (!kind) ctx.fail('参数有误');
    const item = byId(p[kind], ctx.params.id);
    if (!item) ctx.fail(kindLabel(kind) + '不存在', 404);
    let affected = 0;
    if (kind === 'tags') {
      p.requirements.forEach(function (r) { if ((r.tagIds || []).indexOf(item.id) >= 0) { r.tagIds = r.tagIds.filter(function (x) { return x !== item.id; }); affected++; } });
      p.bugs.forEach(function (b) { const ids = bugTagIds(b); if (ids.indexOf(item.id) >= 0) { b.tagIds = ids.filter(function (x) { return x !== item.id; }); affected++; } });
      p.cases.forEach(function (c) { if ((c.tagIds || []).indexOf(item.id) >= 0) { c.tagIds = c.tagIds.filter(function (x) { return x !== item.id; }); affected++; } });
    } else {
      p.requirements.forEach(function (r) { if (r.moduleId === item.id) { r.moduleId = null; affected++; } });
      p.bugs.forEach(function (b) { if (b.moduleId === item.id) { b.moduleId = null; affected++; } });
      p.cases.forEach(function (c) { if (c.moduleId === item.id) { c.moduleId = null; affected++; } });
    }
    p[kind] = p[kind].filter(function (x) { return x.id !== item.id; });
    ctx.saveProject(p);
    ctx.audit('data', '删除' + kindLabel(kind), item.name + '（解除 ' + affected + ' 个对象的关联）');
    ctx.ok({ ok: true, affected: affected, tags: p.tags, modules: p.modules });
  }, { perm: 'tag.manage' });

  /* ================= 成员视角 ================= */
  route('GET', '/api/me-view', function (ctx) {
    const p = ctx.project();
    const me = ctx.user.id;
    const today = U.today();
    const open = function (b) { return b.status !== '已关闭'; };
    const myTasks = p.tasks.filter(function (t) { return t.ownerId === me && t.progress < 100; });
    const myReqs = p.requirements.filter(function (r) { return r.ownerId === me && r.status !== '已关闭'; });
    const myBugs = p.bugs.filter(function (b) { return b.createdBy === me && open(b); });
    const toVerify = p.bugs.filter(function (b) { return b.status === '待验证' && (ctx.can('bug.verify') || b.assigneeId === me); });
    const overdue = p.bugs.filter(function (b) { return open(b) && b.assigneeId === me && b.dueDate && b.dueDate < today; });
    const todo = p.bugs.filter(function (b) { return open(b) && (b.assigneeId === me || (b.status === '待分诊' && ctx.can('bug.assign')) || (b.status === '待验证' && ctx.can('bug.verify'))); })
      .sort(function (a, b) { return (a.dueDate || '9999').localeCompare(b.dueDate || '9999'); });
    ctx.ok({
      cards: { myTasks: myTasks.length, myReqs: myReqs.length, myBugs: myBugs.length, toVerify: toVerify.length, overdue: overdue.length },
      todo: todo.map(function (b) { return enrichBug(ctx, p, b); }),
      tasks: myTasks.map(function (t) { return { id: t.id, title: t.title, start: t.start, end: t.end, progress: t.progress, milestone: !!t.milestone, overdue: t.end < today }; }),
      today: today
    });
  });

  /* ================= 通知 ================= */
  route('GET', '/api/notifications', function (ctx) {
    const mine = ctx.db.notifications.filter(function (n) { return n.userId === ctx.user.id; });
    ctx.ok({ items: mine.slice(0, 50), unread: mine.filter(function (n) { return !n.read; }).length });
  });
  route('POST', '/api/notifications/read', function (ctx) {
    const me = ctx.user.id;
    ctx.db.notifications.forEach(function (n) { if (n.userId === me && (ctx.body.all || n.id === ctx.body.id)) n.read = true; });
    store.saveDb();
    ctx.ok({ ok: true });
  });

  /* ================= 全局搜索 ================= */
  route('GET', '/api/search', function (ctx) {
    const p = ctx.project();
    const kw = String(ctx.query.q || '').trim().toLowerCase();
    if (!kw) return ctx.ok({ requirements: [], bugs: [], tasks: [], cases: [] });
    const hit = function (o) { return ((o.code || '') + ' ' + (o.title || '')).toLowerCase().indexOf(kw) >= 0; };
    const can = function (perm) { return ctx.can(perm); };
    ctx.ok({
      requirements: can('req.view') ? p.requirements.filter(hit).slice(0, 5).map(function (r) { return { id: r.id, code: r.code, title: r.title, status: r.status }; }) : [],
      bugs: can('bug.view') ? p.bugs.filter(hit).slice(0, 5).map(function (b) { return { id: b.id, code: b.code, title: b.title, status: b.status, severity: b.severity }; }) : [],
      tasks: can('project.view') ? p.tasks.filter(hit).slice(0, 5).map(function (t) { return { id: t.id, title: t.title, start: t.start, end: t.end }; }) : [],
      cases: can('test.view') ? p.cases.filter(hit).slice(0, 5).map(function (c) { return { id: c.id, code: c.code, title: c.title, status: c.status }; }) : []
    });
  });

  /* ================= CSV 导出 ================= */
  route('GET', '/api/export/:kind', function (ctx) {
    const p = ctx.project();
    const kind = ctx.params.kind;
    let rows = [];
    if (kind === 'requirements') {
      rows.push(['编号', '标题', '状态', '优先级', '负责人', '所属迭代', '目标版本', '所属模块', '标签', '创建时间']);
      filterReqs(ctx, p, ctx.query).forEach(function (r) {
        rows.push([r.code, r.title, r.status, r.priority, userName(ctx, r.ownerId), (byId(p.iterations, r.iterationId) || {}).name || '', (byId(p.versions, r.versionId) || {}).name || '',
          (byId(p.modules, r.moduleId) || {}).name || '', taxNames(p, 'tags', r.tagIds || []), r.createdAt]);
      });
    } else if (kind === 'bugs') {
      rows.push(['编号', '标题', '严重程度', '状态', '指派给', '应完成日期', '关联需求', '所属模块', '标签', '解决结果', '创建时间', '关闭时间']);
      filterBugs(p, ctx.query).forEach(function (b) {
        const req = b.reqId ? byId(p.requirements, b.reqId) : null;
        rows.push([b.code, b.title, b.severity, b.status, userName(ctx, b.assigneeId), b.dueDate || '', req ? req.code : '',
          (byId(p.modules, b.moduleId) || {}).name || '', taxNames(p, 'tags', bugTagIds(b)), b.resolution || '', b.createdAt, b.closedAt || '']);
      });
    } else if (kind === 'cases') {
      rows.push(['编号', '标题', '优先级', '所属模块', '标签', '状态', '最近结果', '关联需求', '步骤数']);
      p.cases.forEach(function (c) {
        const req = c.reqId ? byId(p.requirements, c.reqId) : null;
        rows.push([c.code, c.title, c.priority, (byId(p.modules, c.moduleId) || {}).name || '', taxNames(p, 'tags', caseTagIds(c)), c.status, c.lastResult || '未执行', req ? req.code : '', (c.steps || []).length]);
      });
    } else if (kind === 'tasks') {
      rows.push(['任务名称', '负责人', '开始日期', '结束日期', '完成度(%)', '里程碑', '前置任务', '关联需求', '未关闭BUG数', '备注']);
      let tasks = p.tasks.slice();
      if (ctx.query.critical === '1') { const crit = criticalSet(p.tasks); tasks = tasks.filter(function (t) { return crit[t.id]; }); }
      if (ctx.query.ownerId) tasks = tasks.filter(function (t) { return (t.ownerId || '') === ctx.query.ownerId; });
      if (ctx.query.reqId) tasks = tasks.filter(function (t) { return (t.reqId || '') === ctx.query.reqId; });
      if (ctx.query.kw) { const kw = String(ctx.query.kw).toLowerCase(); tasks = tasks.filter(function (t) { return (t.title + (t.note || '')).toLowerCase().indexOf(kw) >= 0; }); }
      tasks.sort(function (a, b) { return a.start < b.start ? -1 : (a.start > b.start ? 1 : 0); });
      tasks.forEach(function (t) {
        const req = t.reqId ? byId(p.requirements, t.reqId) : null;
        const openBugs = p.bugs.filter(function (b) { return b.taskId === t.id && openBug(b); }).length;
        const deps = (t.depIds || []).map(function (d) { const x = byId(p.tasks, d); return x ? x.title : ''; }).filter(Boolean).join('、');
        rows.push([t.title, userName(ctx, t.ownerId), t.start, t.end, t.progress || 0, t.milestone ? '是' : '否', deps, req ? req.code + ' ' + req.title : '', openBugs, t.note || '']);
      });
    } else ctx.fail('不支持导出的类型');
    ctx.audit('data', '导出 CSV', kind);
    ctx.file(Buffer.from(U.toCsv(rows), 'utf8'), 'qicheng-' + kind + '-' + U.today() + '.csv', 'text/csv; charset=utf-8');
  }, { perm: 'export.data' });
};
