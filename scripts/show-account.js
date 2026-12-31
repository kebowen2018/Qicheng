#!/usr/bin/env node
'use strict';
/* 打印管理员账号信息（供 一键部署.bat 调用，避免批处理命令行出现中文文件名）。
   部署不会重置已有账号的密码：
   - admin 已修改过密码：明确提示保留现有密码，不再展示已失效的初始密码；
   - admin 仍是初始密码（mustChange）：显示 初始密码.txt 里的初始密码
     （兼容旧版曾使用的 部署结果.txt：仅当其中仍含「初始密码：」时读取）；
   若设置了环境变量 QC_ARCHIVE，输出同时追加到该文件（一键部署存档用）。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const dbFile = path.join(ROOT, 'data', 'db.json');
const infoFile = path.join(ROOT, '初始密码.txt');
const legacyFile = path.join(ROOT, '部署结果.txt');

const lines = [];
function out(s) { lines.push(s); }

let admin = null;
try {
  if (fs.existsSync(dbFile)) {
    const db = JSON.parse(fs.readFileSync(dbFile, 'utf8').replace(/^\uFEFF/, ''));
    admin = (db.users || []).filter(function (u) { return u.account === 'admin'; })[0] || null;
  }
} catch (e) { admin = null; }

function readPwFile(f) {
  try {
    if (!fs.existsSync(f)) return '';
    const txt = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').trim();
    if (!txt || txt.indexOf('初始密码：') < 0) return '';
    return txt;
  } catch (e) { return ''; }
}

if (admin && admin.mustChange === false) {
  out('管理员 admin 已修改过密码：本次部署保留现有密码，不会重置。');
  out('如忘记密码，请双击 reset-admin.bat 手动重置（新密码会写入 初始密码.txt）。');
} else if (admin) {
  const txt = readPwFile(infoFile) || readPwFile(legacyFile);
  if (txt) {
    out(txt);
  } else {
    out('管理员 admin 仍使用初始密码，但本目录未找到 初始密码.txt。');
    out('如忘记初始密码，请双击 reset-admin.bat 重置。');
  }
} else {
  out('尚未初始化管理员账号：服务首次启动时会自动创建，并把初始密码写入 初始密码.txt。');
}

console.log(lines.join('\n'));
const arc = process.env.QC_ARCHIVE;
if (arc) {
  try { fs.appendFileSync(arc, lines.join('\r\n') + '\r\n', 'utf8'); } catch (e) {}
}
