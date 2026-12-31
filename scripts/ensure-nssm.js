#!/usr/bin/env node
'use strict';
/* 还原内置 NSSM 二进制（vendor/nssm/win64/nssm.exe、vendor/nssm/win32/nssm.exe）。
   Git 仓库以 base64 文本（*.exe.b64）保存二进制，避免二进制内容经文本接口传输时损坏；
   发布包直接带 .exe。若工作目录里缺少 .exe（例如直接从仓库克隆），
   install-service.bat / uninstall-service.bat 会自动调用本脚本解码还原。
   用法：node scripts/ensure-nssm.js */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TARGETS = [
  ['vendor/nssm/win64/nssm.exe', 'vendor/nssm/win64/nssm.exe.b64'],
  ['vendor/nssm/win32/nssm.exe', 'vendor/nssm/win32/nssm.exe.b64']
];

let restored = 0;
TARGETS.forEach(function (pair) {
  const exe = path.join(ROOT, pair[0]);
  const b64 = path.join(ROOT, pair[1]);
  if (fs.existsSync(exe) && fs.statSync(exe).size > 100000) return;
  if (!fs.existsSync(b64)) return;
  const buf = Buffer.from(fs.readFileSync(b64, 'utf8').replace(/\s+/g, ''), 'base64');
  if (buf.length < 100000) return;
  fs.writeFileSync(exe, buf);
  restored++;
  console.log('[启程] 已还原 ' + pair[0] + '（' + buf.length + ' 字节）');
});
if (!restored) console.log('[启程] 内置 NSSM 二进制已就绪。');
