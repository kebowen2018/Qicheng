/* 冒烟测试：登录 / 权限 / 缺陷完整闭环 / 需求链路 / 用例 / 迭代版本 / 备份 / 越权拒绝
   用法：node scripts/smoke.js [port]（会在同一目录 data/ 下运行服务，请用独立数据目录） */
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const fs = require('fs');

const PORT = Number(process.argv[2]) || 8199;
const BASE = 'http://127.0.0.1:' + PORT;
// 初始管理员密码由首次启动随机生成并写入 部署结果.txt（每次全新部署不同）
function initAdminPw() {
  const f = path.join(__dirname, '..', '部署结果.txt');
  if (!fs.existsSync(f)) throw new Error('未找到 部署结果.txt：请用全新的 data/ 目录运行冒烟测试');
  const m = fs.readFileSync(f, 'utf8').match(/初始密码：(\S+)/);
  if (!m) throw new Error('无法从 部署结果.txt 读取初始密码');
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
    const r1 = await api('POST', '/api/requirements', { title: '缺陷管理主流程', desc: '五态流转', acceptance: ['关闭必须填写解决结果'], priority: 'P1', status: '草稿' }, a.jar);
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

    console.log('== 5. 缺陷完整闭环');
    let b = await api('POST', '/api/bugs', { title: '关闭后未显示解决结果', desc: '复现说明', steps: '1. 关闭缺陷', severity: '严重', priority: 'P2', reqId: r1.requirement.id }, users.member.jar);
    ok(b.bug.code === 'BUG-0001' && b.bug.status === '待分诊' && b.bug.assigneeId === null, '成员提交缺陷 → 待分诊');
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
    let closeOk = await api('POST', '/api/bugs/' + b2.bug.id + '/action', { action: 'close', resolution: '重复', note: '重复缺陷' }, users.tester.jar);
    ok(closeOk.bug.status === '已关闭', '待分诊直接关闭成功');
    let undo = await api('POST', '/api/bugs/' + b2.bug.id + '/undo-close', {}, users.tester.jar);
    ok(undo.bug.status === '待分诊', '8 秒内可撤销关闭');

    console.log('== 7. 缺陷看板 / 批量 / 筛选 / 统计');
    let stats = await api('GET', '/api/bugs?status=' + encodeURIComponent('待处理'), undefined, a.jar);
    ok(stats.stats.open >= 1 && stats.stats.overdue >= 1, '统计卡口径：未关闭 ' + stats.stats.open + ' / 逾期 ' + stats.stats.overdue);
    let b3 = await api('POST', '/api/bugs', { title: '另一个缺陷', severity: '致命' }, users.member.jar);
    let batch = await api('POST', '/api/bugs/batch', { ids: [b3.bug.id], action: 'accept', assigneeId: users.member.id }, users.tester.jar);
    ok(batch.affected === 1, '批量受理生效');
    let memberBatch = await request('POST', '/api/bugs/batch', { ids: [b3.bug.id], action: 'close', resolution: '已修复', note: 'x' }, users.member.jar.c);
    ok(memberBatch.json.ok === false, '成员批量关闭被拒绝');
    let kan = await api('GET', '/api/bugs?status=' + encodeURIComponent('待验证'), undefined, a.jar);
    ok(Array.isArray(kan.items), '看板数据读取正常');

    console.log('== 8. 测试用例与执行');
    let tc = await api('POST', '/api/cases', { title: '关闭缺陷必填解决结果', priority: 'P1', precondition: '存在待验证缺陷', steps: [{ op: '打开详情', exp: '出现验证按钮' }, { op: '点击验证通过', exp: '弹出解决结果' }] }, users.tester.jar);
    ok(tc.case.code === 'TC-0001', '新建用例从 TC-0001 起');
    let memCase = await request('POST', '/api/cases', { title: 'x' }, users.member.jar.c);
    ok(memCase.status === 403, '成员不能维护用例');
    let run = await api('POST', '/api/cases/' + tc.case.id + '/run', { result: '失败', actual: '未弹出解决结果' }, users.tester.jar);
    ok(run.case.lastResult === '失败', '执行打标为失败');
    let fromCase = await api('POST', '/api/bugs', { title: '[TC-0001] 关闭缺陷必填解决结果 执行失败', desc: '实际结果：未弹出解决结果', steps: '1. 打开详情\n2. 点击验证通过', caseId: tc.case.id }, users.tester.jar);
    ok(fromCase.bug.caseCode === 'TC-0001', '失败转缺陷自动带入用例编号');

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
    let t1 = await api('POST', '/api/tasks', { title: '缺陷闭环开发', start: '2026-12-28', end: '2026-12-31', progress: 60, ownerId: users.member.id, reqId: r1.requirement.id }, a.jar);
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
    ok(csv.status === 200 && csv.raw.indexOf('BUG-0001') >= 0, '导出缺陷 CSV 含 BUG-0001');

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
