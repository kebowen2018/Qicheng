@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo [ERROR] Node.js not found. Install Node.js 12+ and add it to PATH. & pause & exit /b 1)
node scripts\deploy-msg.js banner
for /f "delims=" %%v in ('node -v') do set NODEVER=%%v
node scripts\deploy-msg.js step1 %NODEVER%
if not exist data mkdir data
if not exist "data\db.json" goto firstrun
node scripts\deploy-msg.js exists
goto port
:firstrun
node scripts\deploy-msg.js step2
set ISFIRST=1
:port
for /f "delims=" %%p in ('node scripts\port-info.js') do set QCPORT=%%p
if "%QCPORT%"=="" set QCPORT=8081
node scripts\deploy-msg.js step3 %QCPORT%
where nssm >nul 2>nul
if errorlevel 1 goto foreground
nssm stop Qicheng >nul 2>nul
nssm remove Qicheng confirm >nul 2>nul
nssm install Qicheng "%CD%\start-service.bat" >nul
nssm set Qicheng AppDirectory "%CD%" >nul
nssm set Qicheng DisplayName "Qicheng" >nul
nssm set Qicheng Start SERVICE_AUTO_START >nul
nssm start Qicheng
node scripts\deploy-msg.js nssm-ok
goto wait
:foreground
node scripts\wait-ready.js 1 >nul 2>nul
if not errorlevel 1 goto wait
node scripts\deploy-msg.js fg
start "Qicheng Server" /d "%CD%" cmd /k "chcp 65001 >nul & node src\server.js"
:wait
node scripts\deploy-msg.js wait
node scripts\wait-ready.js 45
if errorlevel 1 goto failed
node scripts\deploy-msg.js done
node scripts\net-info.js
node scripts\deploy-msg.js account
node scripts\show-account.js
if "%ISFIRST%"=="1" node scripts\deploy-msg.js tip
pause
exit /b 0
:failed
node scripts\deploy-msg.js failed %QCPORT%
pause
exit /b 1
