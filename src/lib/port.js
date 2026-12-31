'use strict';
/* 端口解析（server.js 与 scripts/port-info.js、scripts/wait-ready.js 共用）
   优先级：--port/-p 参数 > PORT 环境变量 > 根目录 config.json 的 port > 默认 8081 */
const fs = require('fs');
const path = require('path');

const DEFAULT_PORT = 8081;

function validPort(n) {
  return typeof n === 'number' && n > 0 && n < 65536 && Math.floor(n) === n;
}

function readConfig(root) {
  const f = path.join(root, 'config.json');
  try {
    if (!fs.existsSync(f)) return {};
    const txt = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '');
    const o = JSON.parse(txt);
    return o && typeof o === 'object' ? o : {};
  } catch (e) {
    return { __error: (e && e.message) || 'parse error' };
  }
}

// 返回 { port, from, warn: [] }；warn 为需要打印的提示（不抛异常）
function resolvePort(root, argv, env) {
  const warn = [];
  const cfg = readConfig(root);
  if (cfg.__error) warn.push('config.json 解析失败，已忽略（使用默认配置）：' + cfg.__error);
  const args = argv || [];
  const idx = args.findIndex(function (a) { return a === '--port' || a === '-p'; });
  if (idx > 0) {
    const n = Number(args[idx + 1]);
    if (validPort(n)) return { port: n, from: '--port 参数', warn: warn };
  }
  const envPort = (env || {}).PORT;
  if (envPort) {
    const n = Number(envPort);
    if (validPort(n)) return { port: n, from: 'PORT 环境变量', warn: warn };
  }
  if (cfg.port !== undefined && cfg.port !== null && cfg.port !== '') {
    const n = Number(cfg.port);
    if (validPort(n)) return { port: n, from: 'config.json', warn: warn };
    warn.push('config.json 的 port 无效（' + cfg.port + '），已使用默认端口 ' + DEFAULT_PORT);
  }
  return { port: DEFAULT_PORT, from: '默认', warn: warn };
}

module.exports = {
  DEFAULT_PORT: DEFAULT_PORT,
  validPort: validPort,
  readConfig: readConfig,
  resolvePort: resolvePort
};
