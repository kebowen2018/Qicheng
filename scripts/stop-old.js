#!/usr/bin/env node
'use strict';
/* 停止旧启程实例 / 检查端口占用（install-service.bat 注册服务前后调用，职责对应旧看板 stop-service.bat）。
   用法：
     node scripts/stop-old.js --check   只检查端口是否被「非启程程序」占用，不结束任何进程
     node scripts/stop-old.js           结束占用本端口的旧启程实例与命令行带本目录路径的 node(server.js) 残留
   判定「启程实例」：监听本端口的进程是 node 且命令行含 server.js；或命令行含本目录路径且运行 server.js 的 node 进程。
   退出码：0 端口空闲或已释放；3 端口被其他程序占用（不强杀，由调用方中止并提示） */
const cp = require('child_process');
const path = require('path');
const portLib = require('../src/lib/port');

const ROOT = path.join(__dirname, '..');
const ROOT_LC = ROOT.toLowerCase().replace(/\//g, '\\');
const PORT = portLib.resolvePort(ROOT, process.argv, process.env).port;
const CHECK_ONLY = process.argv.indexOf('--check') >= 0;

function run(cmd) {
  try {
    return cp.execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 }) || '';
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

/* 列出所有 node.exe 进程的 {pid, cmd}（PowerShell CIM > WMI > wmic 三级兜底，兼容 Win7 PS2） */
function listNodeProcs() {
  const psCmd = ' | Select-Object ProcessId,CommandLine | ConvertTo-Csv -NoTypeInformation';
  const out = run('powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \'Name=\'\'node.exe\'\'\'' + psCmd + '"') ||
              run('powershell -NoProfile -Command "Get-WmiObject Win32_Process -Filter \'Name=\'\'node.exe\'\'\'' + psCmd + '"') ||
              run('wmic process where "name=\'node.exe\'" get processid,commandline /format:csv');
  const rows = [];
  out.split(/\r?\n/).forEach(function (line) {
    const t = line.trim();
    if (!t) return;
    let m = /^"(\d+)","(.*)"$/.exec(t);
    if (m) { rows.push({ pid: m[1], cmd: m[2].replace(/""/g, '"') }); return; }
    // wmic /format:csv: Node,CommandLine,ProcessId
    const mm = /^([^,]*),(.*),(\d+)$/.exec(t);
    if (mm && mm[2].toLowerCase().indexOf('node') >= 0) rows.push({ pid: mm[3], cmd: mm[2] });
  });
  return rows;
}

function cmdlineOf(pid) {
  let out = run('powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter \'ProcessId=' + pid + '\').CommandLine"');
  if (!out.trim()) out = run('powershell -NoProfile -Command "(Get-WmiObject Win32_Process -Filter \'ProcessId=' + pid + '\').CommandLine"');
  if (!out.trim()) {
    const w = run('wmic process where processid=' + pid + ' get commandline /value');
    const m = w.match(/CommandLine=(.*)/);
    out = m ? m[1] : '';
  }
  return out.trim();
}

function isNodeCmd(cmd) {
  const cl = String(cmd || '').toLowerCase();
  const first = cl.split(/[\s"]+/).filter(function (x) { return x; })[0] || '';
  return first.indexOf('node') >= 0;
}
function isOursCmd(cmd) {
  const cl = String(cmd || '').toLowerCase();
  return isNodeCmd(cl) && cl.indexOf('server.js') >= 0;
}

function classify() {
  const listeners = listenPids();
  const nodes = listNodeProcs();
  const ours = [], foreign = [];
  listeners.forEach(function (pid) {
    let cmd = '';
    for (let i = 0; i < nodes.length; i++) if (nodes[i].pid === pid) { cmd = nodes[i].cmd; break; }
    if (!cmd) cmd = cmdlineOf(pid);
    if (isOursCmd(cmd)) ours.push(pid); else foreign.push(pid);
  });
  return { ours: ours, foreign: foreign, nodes: nodes };
}

function kill(pid) {
  run('taskkill /PID ' + pid + ' /F /T');
}

const first = classify();

if (CHECK_ONLY) {
  if (first.foreign.length) {
    console.error('[启程] 端口 ' + PORT + ' 被其他程序占用（PID ' + first.foreign.join(', ') + '），未结束该进程。');
    process.exit(3);
  }
  if (first.ours.length) console.log('[启程] 端口 ' + PORT + ' 当前由旧启程实例占用（PID ' + first.ours.join(', ') + '），安装时将停止它。');
  else console.log('[启程] 端口 ' + PORT + ' 当前无监听。');
  process.exit(0);
}

const killed = [];
first.ours.forEach(function (pid) {
  kill(pid);
  if (killed.indexOf(pid) < 0) killed.push(pid);
});
// 本目录残留的 node(server.js)（例如命令行写的是绝对路径、未监听端口的旧实例）
first.nodes.forEach(function (p) {
  if (killed.indexOf(p.pid) >= 0) return;
  const cl = p.cmd.toLowerCase().replace(/\//g, '\\');
  if (cl.indexOf(ROOT_LC) >= 0 && cl.indexOf('server.js') >= 0 && p.pid !== String(process.pid)) {
    kill(p.pid);
    killed.push(p.pid);
  }
});
if (killed.length) {
  console.log('[启程] 已停止旧启程实例（PID ' + killed.join(', ') + '），等待端口释放 ...');
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (!listenPids().length) break;
    sleep(250);
  }
} else {
  console.log('[启程] 未发现需要停止的旧启程实例。');
}

const left = classify();
if (left.foreign.length) {
  console.error('[启程] 端口 ' + PORT + ' 被其他程序占用（PID ' + left.foreign.join(', ') + '），未自动结束。');
  console.error('       请关闭占用该端口的程序，或修改 config.json 的 port 后重试。');
  process.exit(3);
}
if (left.ours.length) {
  console.error('[启程] 旧启程实例（PID ' + left.ours.join(', ') + '）未能停止，端口 ' + PORT + ' 仍被占用。');
  process.exit(3);
}
console.log('[启程] 端口 ' + PORT + ' 已空闲。');
process.exit(0);
