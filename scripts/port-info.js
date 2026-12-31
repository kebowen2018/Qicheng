#!/usr/bin/env node
'use strict';
/* 输出当前生效的端口号（纯 ASCII 数字，供批处理 for /f 读取）
   解析顺序与 server.js 完全一致：--port/-p > PORT > config.json > 8081 */
const path = require('path');
const portLib = require('../src/lib/port');
const ROOT = path.join(__dirname, '..');
const info = portLib.resolvePort(ROOT, process.argv, process.env);
if (info.warn && info.warn.length) info.warn.forEach(function (w) { console.error('[启程] ' + w); });
process.stdout.write(String(info.port) + '\n');
