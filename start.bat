@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo 未找到 Node.js，请先安装 Node 12 及以上版本并加入 PATH & pause & exit /b 1)
node -v
echo 正在启动启程（默认端口 8080，可用 set PORT=8081 修改）...
node src\server.js
pause
