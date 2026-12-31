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
  step3: '[3/5] 启动服务（端口 ' + arg + '，Windows 服务模式；可在本目录 config.json 修改 port）',
  'svc-stop': '      停止旧的服务实例并清理旧注册 ...',
  'svc-reg': '      注册 Windows 服务 Qicheng（内置 NSSM，无需另装）...',
  'svc-ok': '      已注册 Windows 服务 Qicheng：开机自启、后台无窗口，日志 logs\\service.log',
  'svc-wait': '      等待服务启动并验证端口 ...',
  'svc-regfail': [
    '[错误] 注册 Windows 服务失败，可能原因与处理：',
    '       1. 未以管理员身份运行：右键本文件 / install-service.bat -> 以管理员身份运行',
    '       2. 安全软件拦截了 NSSM（vendor\\nssm\\win64\\nssm.exe）：请放行后重试',
    '       3. 也可先用 start.bat 前台启动（关闭窗口即停止）'
  ].join('\n'),
  'svc-fail': [
    '[错误] 服务 Qicheng 已注册但未在 45 秒内就绪。请检查：',
    '       1. 端口 ' + arg + ' 是否被其他程序占用：netstat -ano | findstr :' + arg,
    '       2. 服务日志：logs\\service.log',
    '       3. 修好后执行：net start Qicheng  或重新运行 一键部署.bat'
  ].join('\n'),
  'no-admin': '      [提示] 当前不是管理员权限，无法注册 Windows 服务；改为前台窗口启动（关闭该窗口即停止服务）。\n      需要服务模式（开机自启、后台无窗口）：右键 一键部署.bat -> 以管理员身份运行。',
  'no-admin-svc': '[错误] 需要管理员权限：请右键 install-service.bat -> 以管理员身份运行。',
  'no-nssm': '      [错误] 未找到内置 NSSM（vendor\\nssm\\win64\\nssm.exe 或 win32\\nssm.exe）：发布包不完整，请重新解压完整压缩包。',
  'fg': '      [提示] 改为前台窗口启动（标题 Qicheng Server）。\n      保持该窗口运行即可访问；关闭该窗口即停止服务。',
  'uninst-done': '      服务 Qicheng 已停止并卸载（data 数据与 logs 日志保留，未被删除）。',
  'uninst-none': '      未发现已安装的 Qicheng 服务，无需卸载。',
  'uninst-fail': '[错误] 卸载服务失败：请确认以管理员身份运行；仍失败可在 services.msc 中手动删除 Qicheng 服务。',
  'svc-port-busy': [
    '[错误] 端口 ' + arg + ' 被其他程序占用，已中止注册服务（未改动服务注册）。',
    '       处理方式：1) 关闭占用该端口的程序；或 2) 修改本目录 config.json 的 port 后重新运行。'
  ].join('\n'),
  'svc-warn-fw': '      [提示] 防火墙放行规则未添加成功；如需局域网访问，请手动放行 TCP ' + port + '。',
  wait: '[4/5] 等待服务就绪...',
  done: '[5/5] 部署完成，访问地址：',
  account: '      管理员账号信息：',
  tip: '      首次登录后请立即修改管理员密码，并在「设置 → 用户管理」为成员建号。',
  'failed': [
    '[错误] 服务未在 45 秒内就绪，请按以下顺序排查：',
    '       1. 端口 ' + arg + ' 是否被占用：命令行执行 netstat -ano | findstr :' + arg,
    '       2. 修改本目录 config.json 的 port 后重新运行本脚本',
    '       3. 或直接双击 start.bat 前台启动，按窗口中的报错处理'
  ].join('\n'),
  'start-tip': '正在启动启程（端口 ' + port + '；修改本目录 config.json 的 port 可改端口，或 set PORT=8082 临时指定）...',
  'isvc-done': '服务 Qicheng 已安装并启动（开机自启，日志 logs\\service.log）。',
  'reset-tip': '将重置管理员密码并解锁账号，原有会话全部失效。'
};

if (!Object.prototype.hasOwnProperty.call(MSG, key)) {
  console.error('[启程] 未知提示键：' + key);
  process.exit(1);
}
console.log(MSG[key]);
