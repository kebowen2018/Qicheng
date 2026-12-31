@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo [ERROR] Node.js not found. Install Node.js 12+ and add it to PATH. & pause & exit /b 1)
node -v
node scripts\deploy-msg.js start-tip
node src\server.js
pause
