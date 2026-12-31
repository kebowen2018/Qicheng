/* 冒烟测试：登录 / 权限 / BUG完整闭环 / 需求链路 / 用例 / 迭代版本 / 备份 / 越权拒绝
   用法：node scripts/smoke.js [port]（会在同一目录 data/ 下运行服务，请用独立数据目录） */
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const fs = require('fs');

const PORT = Number(process.argv[2]) || 8199;
const BASE = 'http://127.0.0.1:' + PORT;
// 初始管理员密码由首次启动随机生成并写入 初始密码.txt（每次全新部署不同）
function initAdminPw() {
  const f = path.join(__dirname, '..', '初始密码.txt');
  if (!fs.existsSync(f)) throw new Error('未找到 初始密码.txt：请用全新的 data/ 目录运行冒烟测试');
  const m = fs.readFileSync(f, 'utf8').match(/初始密码：(\S+)/);
  if (!m) throw new Error('无法从 初始密码.txt 读取初始密码');
  return m[1];
}
let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' :: ' + JSON.stringify(extra).slice(0, 300) : '')); }
}
function request(method, url, body, cookie) {
  return new Promise(function (resolve, reject) {
    const data = body !== undefined ? JSON.stringify(body) : null;
    const u = new URL(BASE + url);
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: method, headers: Object.assign({}, cookie ? { Cookie: cookie } : {}, data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) }, function (res) {
      let buf = '';
      res.on('data', function (c) { buf += c; });
      res.on('end', function () {
        let json = null; try { json = JSON.parse(buf); } catch (e) {}
        resolve({ status: res.statusCode, json: json, raw: buf, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
function cookieOf(res) {
  const sc = res.headers['set-cookie'];
  if (!sc) return '';
  return sc[0].split(';')[0];
}
async function api(method, url, body, jar) {
  const res = await request(method, url, body, jar.c);
  if (res.headers['set-cookie'] && res.headers['set-cookie'][0].indexOf('qc_sid=') === 0) jar.c = cookieOf(res);
  if (res.json && res.json.ok === false) { const e = new Error(res.json.error); e.code = res.json.code; e.status = res.status; e.data = res.json.data; throw e; }
  if (res.status >= 400) { const e = new Error('HTTP ' + res.status); e.status = res.status; throw e; }
  return res.json ? res.json.data : res.raw;
}
async function login(account, pw) {
  const jar = { c: '' };
  const r = await api('POST', '/api/auth/login', { account: account, password: pw }, jar);
  return { jar: jar, r: r };
}

async function main() {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], { env: Object.assign({}, process.env, { PORT: String(PORT) }), stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  srv.stdout.on('data', function (d) { log += d; });
  srv.stderr.on('data', function (d) { log += d; });
  // 等待服务就绪（首次启动含 scrypt 计时）
  for (let i = 0; i < 60; i++) {
    await new Promise(function (r) { setTimeout(r, 300); });
    const up = await new Promise(function (res) { const rq = http.request({ hostname: '127.0.0.1', port: PORT, path: '/api/meta', method: 'GET' }, function (rs) { rs.resume(); res(true); }); rq.on('error', function () { res(false); }); rq.end(); });
    if (up) break;
  }

  try {
    console.log('== 1. 登录 / 首次改密');
    const INIT_PW = initAdminPw();
  let a = await login('admin', INIT_PW);
    ok(a.r.mustChange === true, '初始管理员首次登录要求改密');
    let blocked = await request('GET', '/api/users', undefined, a.jar.c);
    ok(blocked.status === 403 && blocked.json.code === 'MUST_CHANGE', '未改密前不能访问业务接口');
    await api('POST', '/api/auth/change-password', { oldPassword: INIT_PW, newPassword: 'Admin#2026' }, a.jar);
    let me = await api('GET', '/api/auth/me', undefined, a.jar);
    ok(me.user.account === 'admin' && me.mustChange === false, '改密后进入系统');
    let bad = await request('POST', '/api/auth/login', { account: 'admin', password: 'wrong-pass1' }, '');
    ok(bad.json && bad.json.ok === false && /账号或密码错误/.test(bad.json.error), '错误密码返回统一文案：' + (bad.json && bad.json.error));

    console.log('== 2. 用户管理');
    const users = {};
    const defs = [
      { name: '测试小张', account: 'tester01', roleKey: 'tester' },
      { name: '开发小李', account: 'dev01', roleKey: 'member' },
      { name: '经理老王', account: 'pm01', roleKey: 'manager' },
      { name: '观察老赵', account: 'viewer01', roleKey: 'viewer' }
    ];
    for (const d of defs) {
      const c = await api('POST', '/api/users', d, a.jar);
      ok(c.initialPassword && c.initialPassword.length === 12, '新建用户 ' + d.account + ' 返回 12 位初始密码');
      users[d.roleKey] = c.user;
      const lg = await login(d.account, c.initialPassword);
      ok(lg.r.mustChange === true, d.account + ' 首次登录强制改密');
      await api('POST', '/api/auth/change-password', { oldPassword: c.initialPassword, newPassword: d.account + 'Ab12' }, lg.jar);
      users[d.roleKey].jar = lg.jar;
    }
    ok(users.tester01 === undefined, '按角色归档');
    let dup = await request('POST', '/api/users', { name: 'x', account: 'dev01', roleKey: 'member' }, a.jar.c);
    ok(dup.status === 400, '重复账号被拒绝');
    let selfChg = await request('PUT', '/api/users/' + me.user.id, { roleKey: 'member' }, a.jar.c);
    ok(selfChg.status === 400, '管理员不能修改自己的角色');
    let selfDis = await request('POST', '/api/users/' + me.user.id + '/toggle', {}, a.jar.c);
    ok(selfDis.status === 400, '管理员不能停用自己');

    console.log('== 3. 角色与权限');
    let roles = await api('GET', '/api/roles', undefined, a.jar);
    ok(roles.roles.length === 5, '内置 5 个角色');
    ok(roles.perms.length === 24, '权限点 24 项（待并入 v1.3 统一）');
    const adminRole = roles.roles.filter(function (r) { return r.key === 'admin'; })[0];
    let admPut = await request('PUT', '/api/roles/admin', { perms: ['bug.view'], scope: 'all' }, a.jar.c);
    ok(admPut.status === 400, '管理员角色不可修改');
    let cr = await api('POST', '/api/roles', { label: '实习生', copyFrom: 'viewer', scope: 'mine' }, a.jar);
    ok(cr.role.custom === true && cr.role.perms.length === 5, '新建自定义角色（复制观察者）');
    let cr2 = await api('PUT', '/api/roles/' + cr.role.key, { perms: ['project.view', 'bug.view'], scope: 'all' }, a.jar);
    ok(cr2.role.perms.length === 2, '自定义角色可保存权限');
    let delRole = await api('DELETE', '/api/roles/' + cr.role.key, undefined, a.jar);
    ok(delRole.ok === true, '无成员的自定义角色可删除');
    let vr = await request('GET', '/api/roles', undefined, users.viewer.jar.c);
    ok(vr.status === 403, '观察者不能访问角色与权限（服务端拒绝）');

    console.log('== 4. 需求链路');
    const r1 = await api('POST', '/api/requirements', { title: 'BUG管理主流程', desc: '五态流转', acceptance: ['关闭必须填写解决结果'], priority: 'P1', status: '草稿' }, a.jar);
    ok(r1.requirement.code === 'RQ-0001' && r1.requirement.status === '草稿', '新建需求从 RQ-0001 起');
    await api('POST', '/api/requirements/' + r1.requirement.id + '/action', { action: 'submit' }, a.jar);
    await api('POST', '/api/requirements/' + r1.requirement.id + '/action', { action: 'confirm' }, a.jar);
    await api('POST', '/api/requirements/' + r1.requirement.id + '/action', { action: 'start' }, a.jar);
    let rq = await api('POST', '/api/requirements/' + r1.requirement.id + '/action', { action: 'online' }, a.jar);
    ok(rq.requirement.status === '已上线', '需求流转：草稿→待评审→已确认→实现中→已上线');
    rq = await api('POST', '/api/requirements/' + r1.requirement.id + '/action', { action: 'close' }, a.jar);
    ok(rq.requirement.status === '已关闭' && rq.requirement.history.length === 6, '需求关闭并保留 6 条历史');
    let badAct = await request('POST', '/api/requirements/' + r1.requirement.id + '/action', { action: 'online' }, a.jar.c);
    ok(badAct.status === 400, '已关闭需求不能再次上线（状态机生效）');

    console.log('== 5. BUG完整闭环');
    let b = await api('POST', '/api/bugs', { title: '关闭后未显示解决结果', desc: '复现说明', steps: '1. 关闭BUG', severity: '严重', priority: 'P2', reqId: r1.requirement.id }, users.member.jar);
    ok(b.bug.code === 'BUG-0001' && b.bug.status === '待分诊' && b.bug.assigneeId === null, '成员提交BUG → 待分诊');
    ok(b.bug.actions.length === 0, '成员在待分诊状态看不到受理按钮');
    let noAcc = await request('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'accept', assigneeId: users.member.id }, users.member.jar.c);
    ok(noAcc.status === 403, '成员不能受理（越权被服务端拒绝）');
    let acc = await api('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'accept', assigneeId: users.member.id, dueDate: '2026-12-30' }, users.tester.jar);
    ok(acc.bug.status === '待处理' && acc.bug.assigneeId === users.member.id, '测试受理并指派 → 待处理');
    ok(acc.bug.overdue === true, '应完成日期早于今天判定为逾期');
    let st1 = await api('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'start' }, users.member.jar);
    ok(st1.bug.status === '修复中', '被指派成员开始修复 → 修复中');
    let sfNo = await request('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'submitFix' }, users.member.jar.c);
    ok(sfNo.status === 400, '提交修复必须填写修复说明');
    let sf = await api('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'submitFix', note: '已修复关闭逻辑' }, users.member.jar);
    ok(sf.bug.status === '待验证', '提交修复 → 待验证');
    let vfNo = await request('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'verifyFail' }, users.tester.jar.c);
    ok(vfNo.status === 400, '验证不通过必须填写原因');
    let vf = await api('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'verifyFail', note: '重新关闭仍不显示' }, users.tester.jar);
    ok(vf.bug.status === '修复中', '验证不通过 → 退回修复中');
    await api('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'submitFix', note: '补充修复' }, users.member.jar);
    await api('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'verifyFail', note: '还是不对' }, users.tester.jar);
    await api('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'submitFix', note: '第三次修复' }, users.member.jar);
    let vp = await api('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'verifyPass', resolution: '已修复', note: '验证通过' }, users.tester.jar);
    ok(vp.bug.status === '已关闭' && vp.bug.resolution === '已修复', '验证通过 → 已关闭（带解决结果）');
    let roNo = await request('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'reopen' }, users.tester.jar.c);
    ok(roNo.status === 400, '重新打开必须填写原因');
    let ro = await api('POST', '/api/bugs/' + b.bug.id + '/action', { action: 'reopen', note: '线上复现' }, users.tester.jar);
    ok(ro.bug.status === '待处理', '重新打开 → 待处理');
    let histCount = ro.bug.history.length;
    ok(histCount >= 9, '处理历史完整（' + histCount + ' 条）');

    console.log('== 6. 关闭校验与撤销');
    let b2 = await api('POST', '/api/bugs', { title: '待分诊直接关闭校验', severity: '一般' }, users.tester.jar);
    let closeBad = await request('POST', '/api/bugs/' + b2.bug.id + '/action', { action: 'close', resolution: '已修复', note: 'x' }, users.tester.jar.c);
    ok(closeBad.status === 400, '待分诊直接关闭只允许 重复/不采纳/无法重现');
    let closeOk = await api('POST', '/api/bugs/' + b2.bug.id + '/action', { action: 'close', resolution: '重复', note: '重复BUG' }, users.tester.jar);
    ok(closeOk.bug.status === '已关闭', '待分诊直接关闭成功');
    let undo = await api('POST', '/api/bugs/' + b2.bug.id + '/undo-close', {}, users.tester.jar);
    ok(undo.bug.status === '待分诊', '8 秒内可撤销关闭');

    console.log('== 7. BUG看板 / 批量 / 筛选 / 统计');
    let stats = await api('GET', '/api/bugs?status=' + encodeURIComponent('待处理'), undefined, a.jar);
    ok(stats.stats.open >= 1 && stats.stats.overdue >= 1, '统计卡口径：未关闭 ' + stats.stats.open + ' / 逾期 ' + stats.stats.overdue);
    let b3 = await api('POST', '/api/bugs', { title: '另一个BUG', severity: '致命' }, users.member.jar);
    let batch = await api('POST', '/api/bugs/batch', { ids: [b3.bug.id], action: 'accept', assigneeId: users.member.id }, users.tester.jar);
    ok(batch.affected === 1, '批量受理生效');
    let memberBatch = await request('POST', '/api/bugs/batch', { ids: [b3.bug.id], action: 'close', resolution: '已修复', note: 'x' }, users.member.jar.c);
    ok(memberBatch.json.ok === false, '成员批量关闭被拒绝');
    let kan = await api('GET', '/api/bugs?status=' + encodeURIComponent('待验证'), undefined, a.jar);
    ok(Array.isArray(kan.items), '看板数据读取正常');

    console.log('== 8. 测试用例与执行');
    let tc = await api('POST', '/api/cases', { title: '关闭BUG必填解决结果', priority: 'P1', precondition: '存在待验证BUG', steps: [{ op: '打开详情', exp: '出现验证按钮' }, { op: '点击验证通过', exp: '弹出解决结果' }] }, users.tester.jar);
    ok(tc.case.code === 'TC-0001', '新建用例从 TC-0001 起');
    let memCase = await request('POST', '/api/cases', { title: 'x' }, users.member.jar.c);
    ok(memCase.status === 403, '成员不能维护用例');
    let run = await api('POST', '/api/cases/' + tc.case.id + '/run', { result: '失败', actual: '未弹出解决结果' }, users.tester.jar);
    ok(run.case.lastResult === '失败', '执行打标为失败');
    let fromCase = await api('POST', '/api/bugs', { title: '[TC-0001] 关闭BUG必填解决结果 执行失败', desc: '实际结果：未弹出解决结果', steps: '1. 打开详情\n2. 点击验证通过', caseId: tc.case.id }, users.tester.jar);
    ok(fromCase.bug.caseCode === 'TC-0001', '失败转BUG自动带入用例编号');

    console.log('== 9. 迭代与版本');
    let it = await api('POST', '/api/iterations', { name: '迭代 2027-01', start: '2027-01-01', end: '2027-01-14', goal: '首个版本' }, a.jar);
    ok(it.iteration.status === '未开始', '新建迭代默认未开始');
    let it0 = await api('GET', '/api/iterations', undefined, a.jar);
    let act = it0.iterations.filter(function (x) { return x.status === '进行中'; })[0];
    ok(!!act, '初始默认迭代为进行中');
    let it2 = await request('POST', '/api/iterations', { name: '迭代 2027-02', start: '2027-02-01', end: '2027-02-14', status: '进行中' }, a.jar.c);
    ok(it2.status === 400, '同时只能有一个进行中迭代（已有进行中时新建被拒）');
    await api('PUT', '/api/iterations/' + act.id, { status: '已结束' }, a.jar);
    let it2b = await api('POST', '/api/iterations', { name: '迭代 2027-02', start: '2027-02-01', end: '2027-02-14', status: '进行中' }, a.jar);
    ok(it2b.iteration.status === '进行中', '结束旧迭代后可开启新迭代');
    await api('POST', '/api/assign', { kind: 'requirement', id: r1.requirement.id, field: 'iterationId', value: it.iteration.id }, a.jar);
    let ver = await api('POST', '/api/versions', { name: 'v1.0.0', desc: '首个正式版本' }, a.jar);
    ok(ver.version.name === 'v1.0.0', '新建版本 v1.0.0');
    await api('POST', '/api/assign', { kind: 'requirement', id: r1.requirement.id, field: 'versionId', value: ver.version.id }, a.jar);
    let pub = await api('POST', '/api/versions/' + ver.version.id + '/publish', {}, a.jar);
    ok(pub.version.status === '已发布' && pub.version.releaseDate, '标记已发布并记录发布日期');
    let addAfterPub = await request('POST', '/api/assign', { kind: 'bug', id: b.bug.id, field: 'versionId', value: ver.version.id }, a.jar.c);
    ok(addAfterPub.status === 400, '已发布版本不可再增删关联对象');
    let its = await api('GET', '/api/iterations', undefined, a.jar);
    let v0 = its.versions.filter(function (v) { return v.id === ver.version.id; })[0];
    ok(v0.reqCodes.length === 1, '发布说明自动汇总交付需求');

    console.log('== 10. 甘特任务');
    let t1 = await api('POST', '/api/tasks', { title: 'BUG闭环开发', start: '2026-12-28', end: '2026-12-31', progress: 60, ownerId: users.member.id, reqId: r1.requirement.id }, a.jar);
    ok(!!t1.task.id, '新建任务');
    let badT = await request('POST', '/api/tasks', { title: '日期错误', start: '2026-12-31', end: '2026-12-01' }, a.jar.c);
    ok(badT.status === 400, '结束日期早于开始日期被拒绝');
    let updT = await api('PUT', '/api/tasks/' + t1.task.id, { start: '2026-12-29', end: '2027-01-02' }, a.jar);
    ok(updT.task.start === '2026-12-29', '修改任务排期');
    let viewerNew = await request('POST', '/api/tasks', { title: 'x', start: '2026-12-29', end: '2026-12-30' }, users.viewer.jar.c);
    ok(viewerNew.status === 403, '观察者不能编辑任务');

    console.log('== 11. 成员视角 / 通知 / 搜索');
    let mv = await api('GET', '/api/me-view', undefined, users.member.jar);
    ok(typeof mv.cards.myTasks === 'number' && typeof mv.cards.toVerify === 'number', '成员视角五张卡：' + JSON.stringify(mv.cards));
    let ntf = await api('GET', '/api/notifications', undefined, users.member.jar);
    ok(ntf.items.length >= 1, '被指派后产生通知（' + ntf.items.length + ' 条）');
    await api('POST', '/api/notifications/read', { all: true }, users.member.jar);
    let sr = await api('GET', '/api/search?q=关闭', undefined, a.jar);
    ok((sr.bugs.length + sr.requirements.length + sr.cases.length) > 0, '全局搜索有结果');

    console.log('== 12. 审计 / 备份 / 导出');
    let logs = await api('GET', '/api/audit?page=1&size=10', undefined, a.jar);
    ok(logs.total > 10, '操作日志已记录（' + logs.total + ' 条）');
    let logTypes = {}; (await api('GET', '/api/audit?size=100', undefined, a.jar)).items.forEach(function (l) { logTypes[l.type] = 1; });
    ok(logTypes.auth && logTypes.perm && logTypes.data, '日志覆盖登录 / 权限变更 / 数据变更');
    let bk = await api('POST', '/api/backups', { note: '冒烟测试备份' }, a.jar);
    ok(!!bk.backup.file, '创建备份：' + bk.backup.file + '（' + bk.backup.size + ' B）');
    let bkBad = await request('POST', '/api/backups/' + bk.backup.id + '/restore', { confirm: '恢复数据' }, a.jar.c);
    ok(bkBad.status === 400, '恢复备份必须输入「恢复」二字');
    let bkOk = await api('POST', '/api/backups/' + bk.backup.id + '/restore', { confirm: '恢复' }, a.jar);
    ok(bkOk.ok === true, '恢复备份成功');
    let csv = await request('GET', '/api/export/bugs', undefined, a.jar.c);
    ok(csv.status === 200 && csv.raw.indexOf('BUG-0001') >= 0, '导出BUG CSV 含 BUG-0001');

    console.log('== 13. 停用会话失效与权限即时生效');
    let watch = await api('GET', '/api/users', undefined, a.jar);
    ok(watch.users.filter(function (u) { return u.roleKey === 'viewer'; }).length === 1, '用户列表返回');
    await api('POST', '/api/users/' + users.viewer.id + '/toggle', {}, a.jar);
    let dead = await request('GET', '/api/auth/me', undefined, users.viewer.jar.c);
    ok(dead.json && dead.json.code === 'UNAUTH', '停用账号后其会话立即失效');
    let dis = await api('PUT', '/api/roles/member', { perms: ['project.view', 'req.view', 'bug.view'], scope: 'mine' }, a.jar);
    let noCreate = await request('POST', '/api/bugs', { title: '权限已变更' }, users.member.jar.c);
    ok(noCreate.status === 403, '修改角色权限后成员下一次请求即按新权限拒绝');
    ok(dis.role.perms.length === 3, '内置角色可调权限点并标记已调整');
    let reset = await api('POST', '/api/roles/member/reset', {}, a.jar);
    ok(reset.role.perms.length === 10 && reset.role.adjusted === false, '内置角色可恢复默认');

    console.log('== 14. 标签与模块 / 批量 / 用例导入 / 导出 / 附件预览 / ZIP 备份 / SSE');
    // 14.1 分类字典维护
    let tx = await api('GET', '/api/taxonomy', undefined, a.jar);
    ok(Array.isArray(tx.tags) && Array.isArray(tx.modules) && tx.modules.length >= 1, '分类字典读取（标签 ' + tx.tags.length + ' / 模块 ' + tx.modules.length + '）');
    let nt = await api('POST', '/api/taxonomy/tags', { name: '冒烟标签' }, a.jar);
    const ntg = nt.item.id;
    let nm = await api('POST', '/api/taxonomy/modules', { name: '冒烟模块' }, a.jar);
    const nmd = nm.item.id;
    let dupTag = await request('POST', '/api/taxonomy/tags', { name: '冒烟标签' }, a.jar.c);
    ok(dupTag.status === 400, '同名标签被拒绝');
    let memTag = await request('POST', '/api/taxonomy/tags', { name: '成员越权标签' }, users.member.jar.c);
    ok(memTag.status === 403, '成员不能维护标签与模块');
    let rn = await api('PUT', '/api/taxonomy/tags/' + ntg, { name: '冒烟标签2' }, a.jar);
    ok(rn.item.name === '冒烟标签2' && rn.tags.some(function (x) { return x.id === ntg; }), '标签可重命名');

    // 14.2 需求：模块 / 标签 / 筛选 / 批量改状态 / 批量指派
    let r2 = await api('POST', '/api/requirements', { title: '批量流转需求A', desc: '批量', status: '草稿', priority: 'P2', moduleId: nmd, tagIds: [ntg] }, a.jar);
    ok(r2.requirement.moduleId === nmd && r2.requirement.tagIds.length === 1, '需求可带所属模块与标签');
    let r3 = await api('POST', '/api/requirements', { title: '批量流转需求B', desc: '批量', status: '草稿', priority: 'P3', moduleId: nmd }, a.jar);
    let rqTag = await api('GET', '/api/requirements?tagId=' + ntg, undefined, a.jar);
    ok(rqTag.items.length === 1 && rqTag.items[0].id === r2.requirement.id, '需求按标签筛选');
    let rqMod = await api('GET', '/api/requirements?moduleId=' + nmd, undefined, a.jar);
    ok(rqMod.items.length === 2, '需求按模块筛选');
    let drySt = await api('POST', '/api/requirements/batch', { ids: [r2.requirement.id, r3.requirement.id, r1.requirement.id], action: 'status', op: 'submit', dryRun: true }, a.jar);
    ok(drySt.affected === 2 && drySt.skipped === 1, '需求批量改状态 dryRun 预览（影响 ' + drySt.affected + ' / 跳过 ' + drySt.skipped + '）');
    let realSt = await api('POST', '/api/requirements/batch', { ids: [r2.requirement.id, r3.requirement.id], action: 'status', op: 'submit' }, a.jar);
    ok(realSt.affected === 2, '需求批量提交评审生效');
    let rj = await request('POST', '/api/requirements/batch', { ids: [r2.requirement.id], action: 'status', op: 'reject' }, a.jar.c);
    ok(rj.status === 400, '批量退回必须填写原因');
    let assignDry = await api('POST', '/api/requirements/batch', { ids: [r2.requirement.id, r3.requirement.id], action: 'assign', ownerId: users.member.id, dryRun: true }, a.jar);
    ok(assignDry.affected === 2, '需求批量指派预览（影响 ' + assignDry.affected + '）');
    let assignReal = await api('POST', '/api/requirements/batch', { ids: [r2.requirement.id, r3.requirement.id], action: 'assign', ownerId: users.member.id }, a.jar);
    let rqOwned = await api('GET', '/api/requirements?moduleId=' + nmd, undefined, a.jar);
    ok(assignReal.affected === 2 && rqOwned.items.every(function (r) { return r.ownerId === users.member.id; }), '需求批量指派生效');
    let assignSkip = await api('POST', '/api/requirements/batch', { ids: [r2.requirement.id], action: 'assign', ownerId: users.member.id, dryRun: true }, a.jar);
    ok(assignSkip.affected === 0 && assignSkip.skipped === 1, '负责人未变化的需求被跳过');

    // 14.3 BUG：模块 / 标签 / 筛选 / 批量指派（dryRun + 跳过同一负责人）
    let bugTagUp = await api('PUT', '/api/bugs/' + b3.bug.id, { moduleId: nmd, tagIds: [ntg] }, a.jar);
    ok(bugTagUp.bug.moduleId === nmd && bugTagUp.bug.tagIds.indexOf(ntg) >= 0, 'BUG可设置所属模块与标签');
    let bugMod = await api('GET', '/api/bugs?moduleId=' + nmd, undefined, a.jar);
    let bugTagQ = await api('GET', '/api/bugs?tagId=' + ntg, undefined, a.jar);
    ok(bugMod.total === 1 && bugTagQ.total === 1, 'BUG按模块 / 标签筛选');
    let bDry = await api('POST', '/api/bugs/batch', { ids: [b3.bug.id], action: 'assign', assigneeId: users.tester.id, dryRun: true }, a.jar);
    ok(bDry.affected === 1 && bDry.skipped === 0, 'BUG批量指派 dryRun 预览');
    let bAssign = await api('POST', '/api/bugs/batch', { ids: [b3.bug.id], action: 'assign', assigneeId: users.tester.id }, a.jar);
    ok(bAssign.affected === 1, 'BUG批量指派生效');
    let bSame = await api('POST', '/api/bugs/batch', { ids: [b3.bug.id], action: 'assign', assigneeId: users.tester.id, dryRun: true }, a.jar);
    ok(bSame.affected === 0 && bSame.skipped === 1, '指派给同一负责人被跳过');

    // 14.4 用例 CSV 导入（预览 / 提交 / 自动建模块）与用例标签
    const importCsv = '标题,所属模块,优先级,前置条件,操作步骤,预期结果\n,孤立行,,,没有标题,不会导入\n导入用例一,新模块X,P1,需登录,打开首页,展示工作台\n,新模块X,,,点击新建,弹出表单\n导入用例二,,P3,,执行步骤,预期结果\n';
    let memImp = await request('POST', '/api/cases/import/preview', { csv: importCsv }, users.member.jar.c);
    ok(memImp.status === 403, '成员不能导入用例');
    let pv = await api('POST', '/api/cases/import/preview', { csv: importCsv }, a.jar);
    let itOne = pv.items.filter(function (x) { return x.title === '导入用例一'; })[0];
    ok(pv.addCount === 2 && pv.skipCount === 1 && pv.newModules.length === 1 && pv.newModules[0] === '新模块X', '用例导入预览：可导入 ' + pv.addCount + ' / 跳过 ' + pv.skipCount + ' / 新模块 ' + pv.newModules.join(','));
    ok(itOne && itOne.steps.length === 2, '空标题行并上一条用例的步骤（共 ' + (itOne ? itOne.steps.length : 0) + ' 步）');
    let cm = await api('POST', '/api/cases/import/commit', { items: pv.items }, a.jar);
    ok(cm.created === 2 && cm.skipped.length === 1, '用例导入提交：新增 ' + cm.created + ' / 跳过 ' + cm.skipped.length);
    let csImp = await api('GET', '/api/cases?kw=' + encodeURIComponent('导入用例'), undefined, a.jar);
    ok(csImp.total === 2 && csImp.modules.some(function (m) { return m.name === '新模块X'; }), '导入用例与自动新建模块生效');
    let tcImp = csImp.items.filter(function (c) { return c.title === '导入用例一'; })[0];
    let csUp = await api('PUT', '/api/cases/' + tcImp.id, { moduleId: nmd, tagIds: [ntg] }, a.jar);
    ok(csUp['case'].tagIds.indexOf(ntg) >= 0, '用例可设置标签与模块');
    let csTag = await api('GET', '/api/cases?tagId=' + ntg, undefined, a.jar);
    ok(csTag.total === 1 && csTag.items[0].id === tcImp.id, '用例按标签筛选');
    let csRun = await api('POST', '/api/cases/' + tcImp.id + '/run', { result: '通过', actual: '' }, users.tester.jar);
    ok(csRun['case'].lastResult === '通过', '导入的用例可执行打标');

    // 14.5 CSV 导出（含模块 / 标签 / 任务 / 日志）
    let csvReq = await request('GET', '/api/export/requirements', undefined, a.jar.c);
    ok(csvReq.status === 200 && csvReq.raw.indexOf('所属模块') >= 0 && csvReq.raw.indexOf('标签') >= 0 && csvReq.raw.indexOf('批量流转需求A') >= 0, '需求 CSV 含模块与标签列');
    let csvBug = await request('GET', '/api/export/bugs', undefined, a.jar.c);
    ok(csvBug.status === 200 && csvBug.raw.indexOf('所属模块') >= 0 && csvBug.raw.indexOf('冒烟模块') >= 0, 'BUG CSV 含模块与标签');
    let csvTask = await request('GET', '/api/export/tasks?critical=1', undefined, a.jar.c);
    ok(csvTask.status === 200 && csvTask.raw.indexOf('任务名称') >= 0 && csvTask.raw.indexOf('BUG闭环开发') >= 0, '甘特任务 CSV 导出（含关键路径过滤）');
    let csvCase = await request('GET', '/api/export/cases', undefined, a.jar.c);
    ok(csvCase.status === 200 && csvCase.raw.indexOf('步骤数') >= 0 && csvCase.raw.indexOf('导入用例一') >= 0, '用例 CSV 含步骤数');
    let csvAudit = await request('GET', '/api/audit/export?type=data', undefined, a.jar.c);
    ok(csvAudit.status === 200 && csvAudit.raw.indexOf('操作人') >= 0 && csvAudit.raw.indexOf('批量') >= 0, '操作日志导出 CSV');

    // 14.6 删除标签 / 模块级联解除引用
    let delTag = await api('DELETE', '/api/taxonomy/tags/' + ntg, undefined, a.jar);
    ok(delTag.ok === true && delTag.affected === 3, '删除标签并解除关联（影响 ' + delTag.affected + ' 个对象）');
    let delMod = await api('DELETE', '/api/taxonomy/modules/' + nmd, undefined, a.jar);
    ok(delMod.ok === true && delMod.affected === 4, '删除模块并解除关联（影响 ' + delMod.affected + ' 个对象）');
    let afterDelReq = await api('GET', '/api/requirements?moduleId=' + nmd, undefined, a.jar);
    let afterDelBug = await api('GET', '/api/bugs?tagId=' + ntg, undefined, a.jar);
    ok(afterDelReq.items.length === 0 && afterDelBug.total === 0, '删除后按已删分类筛选为空');

    // 14.7 附件内联预览 / 强制下载
    let attBug = await api('POST', '/api/bugs', { title: '带附件的BUG', severity: '一般', attachments: [{ name: '日志.txt', data: 'data:text/plain;base64,' + Buffer.from('hello attachment').toString('base64') }] }, users.tester.jar);
    ok(attBug.bug.attachments.length === 1 && attBug.bug.attachments[0].name === '日志.txt', 'BUG带附件创建');
    const attId = attBug.bug.attachments[0].id;
    let inline = await request('GET', '/api/bugs/' + attBug.bug.id + '/attachments/' + attId, undefined, a.jar.c);
    ok(inline.status === 200 && /inline/.test(String(inline.headers['content-disposition'] || '')) && inline.raw === 'hello attachment', '附件默认内联预览（inline）');
    let attachDl = await request('GET', '/api/bugs/' + attBug.bug.id + '/attachments/' + attId + '?download=1', undefined, a.jar.c);
    ok(attachDl.status === 200 && /attachment/.test(String(attachDl.headers['content-disposition'] || '')), '附件 ?download=1 强制下载');

    // 14.8 ZIP 备份（含附件）/ 恢复 / 导出全部数据
    let bkz = await api('POST', '/api/backups', { note: 'ZIP 含附件备份' }, a.jar);
    ok(/\.zip$/.test(bkz.backup.file) && bkz.backup.attachments === 1, 'ZIP 备份记录附件数（' + bkz.backup.attachments + ' 个）');
    let bkzDl = await request('GET', '/api/backups/' + bkz.backup.id + '/download', undefined, a.jar.c);
    ok(bkzDl.status === 200 && /application\/zip/.test(String(bkzDl.headers['content-type'] || '')), '备份下载为 ZIP 包');
    let bkzRes = await api('POST', '/api/backups/' + bkz.backup.id + '/restore', { confirm: '恢复' }, a.jar);
    ok(bkzRes.ok === true && bkzRes.attachments === 1, 'ZIP 备份可恢复（含附件 ' + bkzRes.attachments + ' 个）');
    let attAfter = await request('GET', '/api/bugs/' + attBug.bug.id + '/attachments/' + attId, undefined, a.jar.c);
    ok(attAfter.status === 200 && attAfter.raw === 'hello attachment', '恢复后附件文件内容完整');
    let allZip = await request('GET', '/api/export/all', undefined, a.jar.c);
    ok(allZip.status === 200 && /application\/zip/.test(String(allZip.headers['content-type'] || '')), '导出全部数据为 ZIP（含附件）');

    // 14.9 SSE 事件流鉴权
    let ev401 = await request('GET', '/api/events', undefined, '');
    ok(ev401.status === 401, '未登录不能订阅实时事件流');
  } catch (e) {
    fail++;
    console.log('  ERROR ' + (e && e.stack || e));
  } finally {
    srv.kill();
    console.log('\n结果：PASS ' + pass + ' / FAIL ' + fail);
    if (fail) console.log('--- server log ---\n' + log.slice(-2500));
    process.exit(fail ? 1 : 0);
  }
}
main();
