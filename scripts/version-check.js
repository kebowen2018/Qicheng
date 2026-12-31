#!/usr/bin/env node
'use strict';
/* 读取本机服务的版本/运行信息接口 GET /api/version，把返回的 data 对象以单行 JSON
   写入指定文件（默认 logs\version.tmp），供一键部署打印与存档（不经过批处理变量，避免引号/特殊字符问题）。
   用法：node scripts/version-check.js [输出文件]
   退出码：0 成功；1 无法连接或返回异常 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const portLib = require('../src/lib/port');

const ROOT = path.join(__dirname, '..');
const PORT = portLib.resolvePort(ROOT, process.argv, process.env).port;
const outFile = process.argv[2] || path.join(ROOT, 'logs', 'version.tmp');

function fail() { process.exit(1); }

const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/version', timeout: 5000 }, function (res) {
  let buf = '';
  res.setEncoding('utf8');
  res.on('data', function (c) { buf += c; });
  res.on('end', function () {
    try {
      const j = JSON.parse(buf);
      if (j && j.ok && j.data) {
        fs.writeFileSync(outFile, JSON.stringify(j.data), 'utf8');
        process.exit(0);
      }
    } catch (e) {}
    fail();
  });
});
req.on('timeout', function () { req.destroy(); fail(); });
req.on('error', function () { fail(); });
