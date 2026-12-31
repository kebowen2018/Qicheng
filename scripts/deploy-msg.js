#!/usr/bin/env node
'use strict';
/* 批处理中文提示统一出口。
   原因：cmd.exe 在 UTF-8 代码页（chcp 65001）下解析含多字节中文的 .bat 会出现行偏移错位，
   导致命令被截断执行。因此 .bat 只保留纯 ASCII 命令，中文提示一律由本脚本输出。
   用法：node scripts/deploy-msg.js <key> [arg...] */
const path = require('path');
const portLib = require('../src/lib/port');
const ROOT = path.join(__dirname, '..');

const key = process.argv[2] || '';
const arg = process.argv[3] || '';
const port = portLib.resolvePort(ROOT, process.argv, process.env).port;

const MSG = {
  banner: '============================================\n' +
          '  启程 Qicheng · 一键部署（Windows + Node 12）\n' +
          '============================================',
  step1: '[1/5] Node 版本：' + arg,
  step2: '[2/5] 首次启动：将创建初始管理员 admin（初始密码写入 部署结果.txt）并做哈希计时',
  exists: '[2/5] 检测到已有数据：保留现有账号与密码，不重置管理员（确需重置请运行 reset-admin.bat）',
  step3: '[3/5] 启动服务（端口 ' + arg + '，可在本目录 config.json 修改 port）',
  'nssm-ok': '      已注册 Windows 服务 Qicheng 并启动（开机自启）。',
  fg: '      [提示] 未找到 nssm.exe，改为启动服务窗口（标题 Qicheng Server）。\n' +
      '      保持该窗口运行即可访问；关闭该窗口即停止服务。',
  wait: '[4/5] 等待服务就绪...',
  done: '[5/5] 部署完成，访问地址：',
  account: '      管理员账号信息：',
  tip: '      首次登录后请立即修改管理员密码，并在「设置 → 用户管理」为成员建号。',
  failed: [
    '[错误] 服务未在 45 秒内就绪，请按以下顺序排查：',
    '       1. 端口 ' + arg + ' 是否被占用：命令行执行 netstat -ano | findstr :' + arg,
    '       2. 修改本目录 config.json 的 port 后重新运行本脚本',
    '       3. 或直接双击 start.bat 前台启动，按窗口中的报错处理'
  ].join('\n'),
  'start-tip': '正在启动启程（端口 ' + port + '；修改本目录 config.json 的 port 可改端口，或 set PORT=8082 临时指定）...',
  'isvc-done': '服务 Qicheng 已安装并启动。',
  'reset-tip': '将重置管理员密码并解锁账号，原有会话全部失效。'
};

if (!Object.prototype.hasOwnProperty.call(MSG, key)) {
  console.error('[启程] 未知提示键：' + key);
  process.exit(1);
}
console.log(MSG[key]);
