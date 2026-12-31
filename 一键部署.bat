@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
echo ============================================
echo   启程 Qicheng · 一键部署（Windows + Node 12）
echo ============================================
where node >nul 2>nul || (echo [错误] 未找到 Node.js，请先安装 Node 12 及以上版本并加入 PATH。 & pause & exit /b 1)
for /f "delims=" %%v in ('node -v') do set NODEVER=%%v
echo [1/5] Node 版本：%NODEVER%
if not exist data mkdir data
echo [2/5] 首次启动将创建初始管理员 admin（初始密码写入 部署结果.txt）并做哈希计时
node -e "const fs=require('fs');if(!fs.existsSync('data/db.json')){console.log('首次启动：将自动创建数据与初始管理员')}"
echo [3/5] 注册 Windows 服务（需管理员权限与 NSSM）
where nssm >nul 2>nul
if errorlevel 1 (
  echo [提示] 未找到 nssm，跳过服务注册；可用 start.bat 前台启动，或把 nssm.exe 放到本目录后重新运行。
) else (
  nssm stop Qicheng >nul 2>nul
  nssm remove Qicheng confirm >nul 2>nul
  nssm install Qicheng "%CD%\start-service.bat" >nul
  nssm set Qicheng AppDirectory "%CD%" >nul
  nssm set Qicheng DisplayName "启程 Qicheng" >nul
  nssm set Qicheng Start SERVICE_AUTO_START >nul
  nssm start Qicheng
  echo 已注册并启动服务 Qicheng（开机自启）
  timeout /t 3 /nobreak >nul
)
if exist "部署结果.txt" (echo [4/5] 初始账号信息： & type "部署结果.txt") else (echo [4/5] 首次启动后会在本目录生成 部署结果.txt，内含初始管理员密码)
echo [5/5] 访问地址：http://本机IP:8081 （默认端口 8081，修改本目录 config.json 的 port 后重启生效）
echo 部署完成。首次登录后请立即修改管理员密码，并在「设置 → 用户管理」为成员建号。
pause
