#!/usr/bin/env node
'use strict';
/* 部署机本机重置管理员密码 / 解锁（仅命令行可用）
   用法：node scripts/reset-admin.js [账号，默认取第一个管理员] */
const fs = require('fs');
const path = require('path');
const store = require('../src/lib/store');
const auth = require('../src/lib/auth');
const U = require('../src/lib/util');

store.init();
const db = store.getDb();
const want = process.argv[2];
let user = null;
if (want) user = db.users.filter(function (u) { return u.account.toLowerCase() === want.toLowerCase(); })[0];
if (!user) user = db.users.filter(function (u) { return u.roleKey === 'admin' && u.status === 'active'; })[0];
if (!user) {
  console.error('未找到管理员账号，请检查 data/db.json');
  process.exit(1);
}
const pw = U.randPassword(12);
user.pwHash = auth.hashPassword(pw);
user.mustChange = true;
user.status = 'active';
user.roleKey = 'admin';
db.sessions = (db.sessions || []).filter(function (s) { return s.userId !== user.id; });
if (db.locks && db.locks[user.account.toLowerCase()]) delete db.locks[user.account.toLowerCase()];
store.saveDb();
try {
  fs.writeFileSync(path.join(__dirname, '..', '部署结果.txt'), '启程 管理员密码已重置\n账号：' + user.account + '\n新初始密码：' + pw + '\n首次登录必须修改密码。\n生成时间：' + U.nowIso() + '\n', 'utf8');
} catch (e) {}
console.log('已重置管理员账号：' + user.account + '（' + user.name + '）');
console.log('新的初始密码：' + pw);
console.log('该账号原有会话已全部失效，首次登录必须修改密码。');
