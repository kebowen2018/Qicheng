#!/usr/bin/env node
'use strict';
/* 批处理中文提示统一出口。
   原因：cmd.exe 在 UTF-8 代码页（chcp 65001）下解析含多字节中文的 .bat 会出现行偏移错位，
   导致命令被截断执行。因此 .bat 只保留纯 ASCII 命令，中文提示一律由本脚本输出。
   用法：node scripts/deploy-msg.js <key>
   动态内容通过环境变量传入：QC_PORT、QC_APPDIR、QC_NODE、QC_NSSM、QC_RC、QC_META。
   若设置了环境变量 QC_ARCHIVE（一键部署的临时归档文件路径），输出的文字同时追加到该文件，
   由 scripts/deploy-report.js 汇总生成 部署结果.txt。 */
const fs = require('fs');
const path = require('path');
const portLib = require('../src/lib/port');
const ROOT = path.join(__dirname, '..');

const key = process.argv[2] || '';
function env(k, d) { const v = process.env[k]; return v === undefined || v === '' ? (d || '') : v; }
const port = env('QC_PORT') || String(portLib.resolvePort(ROOT, process.argv, process.env).port);
const appDir = env('QC_APPDIR', ROOT);
const rc = env('QC_RC', '?');
const RC_TEXT = { '0': '0（成功）', '1': '1（失败）', '2': '2（非管理员）', '4': '4（端口被占用）' };
const rcText = RC_TEXT[rc] || rc;
const metaFile = env('QC_META_FILE', path.join(ROOT, 'logs', 'version.tmp'));
function defaultNssm() {
  var is64 = String(process.env.PROCESSOR_ARCHITECTURE || '').toUpperCase() === 'AMD64' || !!process.env.PROCESSOR_ARCHITEW6432;
  return path.join(ROOT, 'vendor', 'nssm', is64 ? 'win64' : 'win32', 'nssm.exe');
}
function readMeta() {
  try { return fs.readFileSync(metaFile, 'utf8').replace(/^\uFEFF/, '').trim(); } catch (e) { return ''; }
}

const MSG = {
  banner: [
    '==========================================================',
    '  启程 Qicheng · 一键部署',
    '  一次完成：检查环境 → 停止旧实例 → 注册并启动 Windows 服务',
    '            → 防火墙放行 → 校验服务状态与端口',
    '=========================================================='
  ].join('\n'),
  blank: '',

  /* ---------- 前置检查 ---------- */
  check1: '【检查 1/5】管理员权限',
  'ok-admin': '  【正常】已具备管理员权限',
  'fail-admin': '  【失败】缺少管理员权限，请右键 一键部署.bat 选择「以管理员身份运行」。',
  check2: '【检查 2/5】Node.js 与安装文件',
  'ok-node': '  【正常】Node.js：' + env('QC_NODE', 'node'),
  'fail-node': '  【失败】未找到 Node.js。Windows 7 请安装 v12.22.12 并勾选 Add to PATH。',
  'ok-files': '  【正常】安装脚本、src\\server.js、config.json 均存在',
  'fail-files': '  【失败】缺少核心文件（install-service.bat / src\\server.js / config.json），部署包不完整。',
  check3: '【检查 3/5】数据目录与管理员账号',
  'ok-new': '  【正常】首次部署：将创建初始管理员 admin（12 位随机初始密码写入 初始密码.txt）',
  'ok-exists': '  【正常】检测到已有数据：保留现有账号与密码，不重置管理员（确需重置请运行 reset-admin.bat）',
  check4: '【检查 4/5】NSSM 服务封装程序',
  'ok-nssm': '  【正常】NSSM：' + env('QC_NSSM', defaultNssm()),
  'fail-nssm': '  【失败】未找到内置 NSSM（vendor\\nssm\\win64\\nssm.exe 或 win32\\nssm.exe）：发布包不完整，请重新解压完整压缩包。',
  check5: '【检查 5/5】端口配置',
  'ok-port': '  【正常】使用端口 ' + port + '，如需更换请修改 config.json 的 port 后重跑本脚本',

  /* ---------- 安装过程 ---------- */
  'install-start': '【安装】正在停用旧实例并重新安装为自启动服务，请稍候…',
  'install-rc': '  【安装】install-service.bat 返回码：' + rcText,
  'detail-title': '------- 安装过程关键步骤（直接显示在本窗口，无需另开文件）-------',

  /* ---------- 安装结果校验 ---------- */
  'result-title': '==================== 安装结果一览 ====================',
  'ok-running': '  【正常】服务状态：RUNNING',
  'fail-running': '  【失败】服务未处于 RUNNING 状态',
  'ok-autostart': '  【正常】开机自启动：已启用',
  'warn-autostart': '  【警告】未检测到开机自启动，请在 services.msc 中检查启动类型',
  'ok-listen': '  【正常】端口 ' + port + '：正在监听',
  'fail-listen': '  【失败】端口 ' + port + ' 未监听，通常是被其他程序占用',
  'ok-meta': '  【正常】版本接口：' + readMeta(),
  'warn-meta': '  【警告】未能读取版本信息，请查看 logs\\service.log',

  /* ---------- 访问与路径信息 ---------- */
  'info-title': '------- 访问与路径信息 -------',
  'info-svc': '  服务名称  ：Qicheng     可在 services.msc 查看',
  'info-url': '  访问地址  ：http://127.0.0.1:' + port,
  'info-dir': '  程序目录  ：' + appDir,
  'info-data': '  数据目录  ：' + appDir + '\\data     升级时请勿覆盖',
  'info-log': '  服务日志  ：' + appDir + '\\logs\\service.log',
  'info-detail': '  安装明细  ：' + appDir + '\\logs\\install-detail.log',
  'info-lan': '  局域网地址（同事用「本机IP:端口」访问）：',
  'account-title': '------- 管理员账号信息 -------',

  /* ---------- 最终结论 ---------- */
  success: [
    '【部署成功】服务已安装、启动并设为开机自启动。',
    '  浏览器打开 http://127.0.0.1:' + port + ' 即可使用。',
    '  客户端首次访问或升级后请按一次 Ctrl+F5 绕过浏览器缓存。',
    '  服务已在后台运行（services.msc 中为 Qicheng），关闭本窗口不影响使用。',
    '  首次登录后请立即修改管理员密码（改密成功后 初始密码.txt 自动删除）；成员账号在「设置 → 用户管理」创建。'
  ].join('\n'),
  'fail-portbusy': '  【失败】端口 ' + port + ' 被其他程序占用，已中止注册服务（未改动服务注册）',
  'fail-title': '【部署未完全成功】请根据上面的【失败】/【警告】项排查：',
  'fail-tips': [
    '  端口被占用 → 命令行执行 netstat -ano | findstr ":' + port + ' " 找到 PID 后处理，或修改 config.json 的 port 再重跑',
    '  服务未启动 → 查看 logs\\service.log 与 logs\\install-detail.log',
    '  非管理员运行 → 右键 一键部署.bat 选择「以管理员身份运行」',
    '  修复后重新运行 一键部署.bat 即可，已有 data 目录不会被覆盖'
  ].join('\n'),
  aborted: [
    '【部署中止】前置检查未通过，未对现有服务做任何修改。',
    '  详细排查提示见上方【失败】项。'
  ].join('\n'),
  'keep-open': '部署脚本已结束，结果见上方；本窗口不会自动关闭，看完后直接关闭窗口或输入 exit 退出。',
  'press-key': '  本窗口不会自动关闭；看完结果后按任意键才退出。',

  /* ---------- install-service.bat ---------- */
  'svc-step1': '--- Step 1/4 : 停止旧实例（旧服务 / 本目录残留 node 进程） ---',
  'svc-step2': '--- Step 2/4 : 注册 Windows 服务 Qicheng ---',
  'svc-step3': '--- Step 3/4 : 防火墙放行 TCP ' + port + ' ---',
  'svc-step4': '--- Step 4/4 : 启动服务并校验 ---',
  'svc-reg-ok': '  已注册 Windows 服务 Qicheng（开机自启、后台无窗口，日志 logs\\service.log）',
  'svc-regfail': [
    '[错误] 注册 Windows 服务失败，可能原因与处理：',
    '       1. 未以管理员身份运行：右键 一键部署.bat / install-service.bat → 以管理员身份运行',
    '       2. 安全软件拦截了 NSSM（vendor\\nssm\\win64\\nssm.exe）：请放行后重试',
    '       3. 也可先用 start.bat 前台启动（关闭窗口即停止）'
  ].join('\n'),
  'svc-fw-warn': '  [提示] 防火墙放行规则未添加成功；如需局域网访问，请手动放行 TCP ' + port + '。',
  'svc-starting': '  正在启动服务 Qicheng 并等待就绪 ...',
  'svc-ready': '  服务已启动并就绪：http://127.0.0.1:' + port,
  'svc-fail': [
    '[错误] 服务 Qicheng 已注册但未在 45 秒内就绪。请检查：',
    '       1. 端口 ' + port + ' 是否被其他程序占用：netstat -ano | findstr :' + port,
    '       2. 服务日志：logs\\service.log',
    '       3. 修好后执行：net start Qicheng，或重新运行 一键部署.bat'
  ].join('\n'),
  'svc-port-busy': [
    '[错误] 端口 ' + port + ' 被其他程序占用，已中止注册服务（未改动服务注册）。',
    '       处理方式：1) 关闭占用该端口的程序；或 2) 修改本目录 config.json 的 port 后重新运行。'
  ].join('\n'),
  'svc-done': [
    '[OK] Windows 服务已安装并运行。',
    '  服务名称：Qicheng   （services.msc / net start Qicheng / net stop Qicheng）',
    '  访问端口：' + port + '   （修改 config.json 的 port 后重跑本脚本生效）',
    '  程序目录：' + appDir,
    '  服务日志：' + appDir + '\\logs\\service.log',
    '  数据目录：' + appDir + '\\data   （升级时请勿覆盖）',
    '  局域网地址：http://<本机IP>:' + port
  ].join('\n'),
  'no-admin-svc': '[错误] 需要管理员权限：请右键本文件选择「以管理员身份运行」。',
  'no-nssm': '[错误] 未找到内置 NSSM（vendor\\nssm\\win64\\nssm.exe 或 win32\\nssm.exe）：发布包不完整，请重新解压完整压缩包。',

  /* ---------- uninstall-service.bat ---------- */
  'uninst-done': '服务 Qicheng 已停止并卸载（data 数据与 logs 日志保留，未被删除）。',
  'uninst-none': '未发现已安装的 Qicheng 服务，无需卸载。',
  'uninst-fail': '[错误] 卸载服务失败：请确认以管理员身份运行；仍失败可在 services.msc 中手动删除 Qicheng 服务。',

  /* ---------- start.bat / reset-admin.bat ---------- */
  'start-tip': '正在启动启程（端口 ' + port + '；修改本目录 config.json 的 port 可改端口，或 set PORT=8082 临时指定）...',
  'reset-tip': '将重置管理员密码并解锁账号，原有会话全部失效；新初始密码写入 初始密码.txt。'
};

if (!Object.prototype.hasOwnProperty.call(MSG, key)) {
  console.error('[启程] 未知提示键：' + key);
  process.exit(1);
}
const text = MSG[key];
console.log(text);
const arc = process.env.QC_ARCHIVE;
if (arc) {
  try { fs.appendFileSync(arc, text + '\r\n', 'utf8'); } catch (e) {}
}
