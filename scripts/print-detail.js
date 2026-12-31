#!/usr/bin/env node
'use strict';
/* 把 logs\install-detail.log 全文打印到窗口（一键部署时由 deploy.bat 调用），
   若设置了环境变量 QC_ARCHIVE，同时追加到归档文件（显示在窗口什么，存档就有什么）。 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const detail = path.join(ROOT, 'logs', 'install-detail.log');
let txt = '';
try { txt = fs.readFileSync(detail, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\n$/, ''); } catch (e) { txt = ''; }

if (txt) {
  console.log(txt);
} else {
  txt = '[提示] 未生成安装明细 logs\\install-detail.log';
  console.log(txt);
}
const arc = process.env.QC_ARCHIVE;
if (arc) {
  try { fs.appendFileSync(arc, txt.replace(/\n/g, '\r\n') + '\r\n', 'utf8'); } catch (e) {}
}
