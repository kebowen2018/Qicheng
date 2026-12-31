#!/usr/bin/env node
'use strict';
/* 打印管理员账号信息（供 一键部署.bat 调用，避免批处理命令行出现中文文件名）。
   部署不会重置已有账号的密码：
   - admin 已修改过密码：明确提示保留现有密码，不再展示已失效的初始密码；
   - admin 仍是初始密码（mustChange）：显示 部署结果.txt 里的初始密码。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const dbFile = path.join(ROOT, 'data', 'db.json');
const infoFile = path.join(ROOT, '部署结果.txt');

let admin = null;
try {
  if (fs.existsSync(dbFile)) {
    const db = JSON.parse(fs.readFileSync(dbFile, 'utf8').replace(/^\uFEFF/, ''));
    admin = (db.users || []).filter(function (u) { return u.account === 'admin'; })[0] || null;
  }
} catch (e) { admin = null; }

if (admin && admin.mustChange === false) {
  console.log('管理员 admin 已修改过密码：本次部署保留现有密码，不会重置。');
  console.log('如忘记密码，请双击 reset-admin.bat 手动重置（新密码会写入 部署结果.txt）。');
} else if (fs.existsSync(infoFile) && admin) {
  const txt = fs.readFileSync(infoFile, 'utf8').replace(/^\uFEFF/, '').trim();
  if (txt) console.log(txt);
} else if (admin) {
  console.log('管理员 admin 仍使用初始密码，但本目录未找到 部署结果.txt。');
  console.log('如忘记初始密码，请双击 reset-admin.bat 重置。');
} else {
  console.log('尚未初始化管理员账号：服务首次启动时会自动创建，并把初始密码写入 部署结果.txt。');
}
