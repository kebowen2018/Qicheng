@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo [ERROR] Node.js not found. Install Node.js 12+ and add it to PATH. & pause & exit /b 1)
node scripts\deploy-msg.js reset-tip
node scripts\reset-admin.js %1
pause
