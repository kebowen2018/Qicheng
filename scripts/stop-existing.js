#!/usr/bin/env node
'use strict';
/* 停止占用本项目端口的旧启程实例，供 install-service.bat 注册服务前调用。
   只结束「node 进程 + 命令行含 server.js」的占用者；被其他程序占用时不强杀，返回退出码 3。
   用法：node scripts/stop-existing.js
   退出码：0 无占用或已停止旧实例；3 端口被其他程序占用 */
const cp = require('child_process');
const path = require('path');
const portLib = require('../src/lib/port');

const ROOT = path.join(__dirname, '..');
const PORT = portLib.resolvePort(ROOT, process.argv, process.env).port;

function run(cmd) {
  try {
    return cp.execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }) || '';
  } catch (e) {
    return (e && e.stdout ? String(e.stdout) : '') || '';
  }
}

function sleep(ms) {
  try {
    const sab = new SharedArrayBuffer(4);
    Atomics.wait(new Int32Array(sab), 0, 0, ms);
  } catch (e) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { /* spin */ }
  }
}

function listenPids() {
  const out = run('netstat -ano -p tcp');
  const pids = [];
  out.split(/\r?\n/).forEach(function (line) {
    const t = line.trim();
    if (!/LISTENING/i.test(t)) return;
    const cols = t.split(/\s+/);
    if (cols.length < 5) return;
    const local = cols[1];
    const pid = cols[cols.length - 1];
    if (local.slice(-1 * (String(PORT).length + 1)) !== ':' + PORT) return;
    if (/^\d+$/.test(pid) && pids.indexOf(pid) < 0) pids.push(pid);
  });
  return pids;
}

function cmdlineOf(pid) {
  // 优先 PowerShell（Win7+ 自带；PS3+ 用 Get-CimInstance，PS2 退回 Get-WmiObject），再退回 wmic
  let out = run('powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter \'ProcessId=' + pid + '\').CommandLine"');
  if (!out.trim()) {
    out = run('powershell -NoProfile -Command "(Get-WmiObject Win32_Process -Filter \'ProcessId=' + pid + '\').CommandLine"');
  }
  if (!out.trim()) {
    out = run('wmic process where processid=' + pid + ' get commandline /value');
    const m = out.match(/CommandLine=(.*)/);
    out = m ? m[1] : '';
  }
  return out.trim();
}

function isOurs(pid) {
  const cl = cmdlineOf(pid).toLowerCase();
  if (!cl) return false;
  const name = cl.split(/[\s"]+/)[0] || '';
  return name.indexOf('node') >= 0 && cl.indexOf('server.js') >= 0;
}

const pids = listenPids();
if (!pids.length) {
  console.log('[启程] 端口 ' + PORT + ' 当前无监听，无需停止旧实例。');
  process.exit(0);
}

let killed = 0;
const busy = [];
pids.forEach(function (pid) {
  if (isOurs(pid)) {
    run('taskkill /PID ' + pid + ' /F /T');
    killed++;
    console.log('[启程] 已停止占用端口 ' + PORT + ' 的旧启程实例（PID ' + pid + '）。');
  } else {
    busy.push(pid);
  }
});

if (busy.length) {
  console.error('[启程] 端口 ' + PORT + ' 被其他程序占用（PID ' + busy.join(', ') + '），未自动结束。');
  console.error('       请修改 config.json 的 port，或关闭占用该端口的程序后重试。');
  process.exit(3);
}

// 等端口释放（最多 3 秒）
if (killed) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (!listenPids().length) break;
    sleep(200);
  }
}
process.exit(0);
