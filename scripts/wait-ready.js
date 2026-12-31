#!/usr/bin/env node
'use strict';
/* 等待启程服务就绪：轮询 http://127.0.0.1:<port>/api/version
   用法：node scripts/wait-ready.js [超时秒数，默认 40]
   退出码：0 已就绪 / 1 超时未就绪 */
const http = require('http');
const path = require('path');
const portLib = require('../src/lib/port');

const ROOT = path.join(__dirname, '..');
const info = portLib.resolvePort(ROOT, process.argv, process.env);
const PORT = info.port;
const secs = Number(process.argv[2]) > 0 ? Number(process.argv[2]) : 40;
const deadline = Date.now() + secs * 1000;
let done = false;

function finish(ok) {
  if (done) return;
  done = true;
  if (ok) {
    console.log('[启程] 服务已就绪：http://127.0.0.1:' + PORT + ' （端口来源：' + info.from + '）');
  } else {
    console.error('[启程] 等待服务就绪超时（' + secs + ' 秒）：端口 ' + PORT + ' 无响应');
  }
  process.exit(ok ? 0 : 1);
}

function probe() {
  if (done) return;
  const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/version', timeout: 1500 }, function (res) {
    res.resume();
    if (res.statusCode && res.statusCode < 500) return finish(true);
    retry();
  });
  req.on('timeout', function () { req.destroy(); retry(); });
  req.on('error', function () { retry(); });
}

function retry() {
  if (done) return;
  if (Date.now() >= deadline) return finish(false);
  setTimeout(probe, 600);
}

probe();
