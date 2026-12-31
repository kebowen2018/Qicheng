@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 将重置管理员密码并解锁账号，原有会话全部失效。
node scripts\reset-admin.js %1
pause
