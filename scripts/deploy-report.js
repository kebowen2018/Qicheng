#!/usr/bin/env node
'use strict';
/* 生成 部署结果.txt 存档（与一键部署窗口显示内容一致，仅作存档）并清理临时归档文件。
   由 deploy.bat 在所有校验与账号信息输出完毕后调用；窗口内容由 deploy-msg.js / net-info.js /
   show-account.js / print-detail.js 在设置 QC_ARCHIVE 时逐行追加到临时归档文件。 */
const fs = require('fs');
const path = require('path');
const portLib = require('../src/lib/port');

const ROOT = path.join(__dirname, '..');
const PORT = portLib.resolvePort(ROOT, process.argv, process.env).port;
const arc = process.env.QC_ARCHIVE || path.join(ROOT, 'logs', 'deploy-text.tmp');

let body = '';
try { body = fs.readFileSync(arc, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'); } catch (e) { body = ''; }

const d = new Date();
function p2(n) { return n < 10 ? '0' + n : '' + n; }
const stamp = d.getFullYear() + '/' + p2(d.getMonth() + 1) + '/' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());

const head = [
  '启程 Qicheng · 部署结果（与命令行窗口显示内容一致，仅作存档）',
  '执行时间：' + stamp,
  '程序目录：' + ROOT,
  '服务名称：Qicheng',
  '服务端口：' + PORT,
  ''
].join('\r\n');

const outFile = path.join(ROOT, '部署结果.txt');
try {
  fs.writeFileSync(outFile, head + '\r\n' + body.replace(/\n/g, '\r\n'), 'utf8');
  console.log('  以上结果已完整显示在本窗口，无需另开文件；同一份清单存档于 ' + outFile);
} catch (e) {
  console.log('  [提示] 写入 部署结果.txt 失败：' + ((e && e.message) || e));
}
try { fs.unlinkSync(arc); } catch (e) {}
