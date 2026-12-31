#!/usr/bin/env node
'use strict';
/* 打印访问地址（本机 + 局域网），端口取当前生效配置；设置 QC_ARCHIVE 时同时追加到归档文件 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const portLib = require('../src/lib/port');
const ROOT = path.join(__dirname, '..');
const info = portLib.resolvePort(ROOT, process.argv, process.env);
const port = info.port;
const out = ['  本机访问：http://127.0.0.1:' + port];
const seen = {};
const ifs = os.networkInterfaces();
Object.keys(ifs).forEach(function (name) {
  (ifs[name] || []).forEach(function (a) {
    const v4 = a && (a.family === 'IPv4' || a.family === 4);
    if (!v4 || a.internal || seen[a.address]) return;
    if (a.address.indexOf('169.254.') === 0) return; // 跳过未获取到 DHCP 的链路本地地址
    seen[a.address] = 1;
    out.push('  局域网访问：http://' + a.address + ':' + port);
  });
});
const text = out.join('\n');
console.log(text);
const arc = process.env.QC_ARCHIVE;
if (arc) {
  try { fs.appendFileSync(arc, out.join('\r\n') + '\r\n', 'utf8'); } catch (e) {}
}
