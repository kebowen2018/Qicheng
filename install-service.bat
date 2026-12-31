@echo off
rem ==========================================================================
rem Qicheng - install as a Windows service (bundled NSSM 2.24, no install needed)
rem Modeled on ProjectGanttBoard install-service.bat:
rem   Step 1/4 stop old instances -> Step 2/4 register the service
rem   -> Step 3/4 firewall rule -> Step 4/4 start and verify (logs\service.log)
rem Usage:
rem   right click -> "Run as administrator"     (interactive, waits for a key)
rem   called by deploy.bat / one click deploy   (QC_NO_PAUSE=1, exit code checked)
rem Exit codes: 0 ok / 1 failed / 2 not administrator / 4 port occupied by other program
rem Pure ASCII on purpose; Chinese messages come from scripts\deploy-msg.js
rem ==========================================================================
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"
set "APPDIR=%CD%"
set "SVCN=Qicheng"

fltmc >nul 2>&1
if not errorlevel 1 goto isadmin
net session >nul 2>&1
if errorlevel 1 goto noadmin
:isadmin

where node >nul 2>&1
if errorlevel 1 goto nonode
set "NODE_BIN="
for /f "delims=" %%i in ('where node') do if not defined NODE_BIN set "NODE_BIN=%%i"
if not defined NODE_BIN goto nonode
>"%APPDIR%\node_path.txt" echo %NODE_BIN%

set "NSSM="
if defined QC_NSSM set "NSSM=%QC_NSSM%"
if not defined NSSM if /i "%PROCESSOR_ARCHITECTURE%"=="AMD64" set "NSSM=%APPDIR%\vendor\nssm\win64\nssm.exe"
if not defined NSSM if defined PROCESSOR_ARCHITEW6432 set "NSSM=%APPDIR%\vendor\nssm\win64\nssm.exe"
if not defined NSSM set "NSSM=%APPDIR%\vendor\nssm\win32\nssm.exe"
if not exist "%NSSM%" node scripts\ensure-nssm.js >nul 2>&1
if not exist "%NSSM%" goto nonssm

set "QCPORT="
for /f "delims=" %%p in ('node scripts\port-info.js 2^>nul') do set "QCPORT=%%p"
if not defined QCPORT set "QCPORT=8081"
set "QC_PORT=%QCPORT%"
set "QC_APPDIR=%APPDIR%"
set "QC_NSSM=%NSSM%"

if not exist "%APPDIR%\logs" mkdir "%APPDIR%\logs" >nul 2>&1
if not exist "%APPDIR%\data" mkdir "%APPDIR%\data" >nul 2>&1

echo.
node scripts\deploy-msg.js svc-step1
node scripts\stop-old.js --check
if errorlevel 3 goto portbusy
call sc query %SVCN% >nul 2>&1
if errorlevel 1 goto stop_leftover
call net stop %SVCN% >nul 2>&1
call "%NSSM%" stop %SVCN% >nul 2>&1
call "%NSSM%" remove %SVCN% confirm >nul 2>&1
:stop_leftover
node scripts\stop-old.js
if errorlevel 3 goto portbusy

echo.
node scripts\deploy-msg.js svc-step2
call "%NSSM%" install %SVCN% "%NODE_BIN%" >nul 2>&1
if errorlevel 1 goto regfail
call "%NSSM%" set %SVCN% AppDirectory "%APPDIR%" >nul 2>&1
call "%NSSM%" set %SVCN% AppParameters "src\server.js" >nul 2>&1
call "%NSSM%" set %SVCN% DisplayName "Qicheng" >nul 2>&1
call "%NSSM%" set %SVCN% Description "Qicheng - integrated R&D collaboration platform (Node.js), managed by NSSM" >nul 2>&1
call "%NSSM%" set %SVCN% Start SERVICE_AUTO_START >nul 2>&1
call "%NSSM%" set %SVCN% AppStdout "%APPDIR%\logs\service.log" >nul 2>&1
call "%NSSM%" set %SVCN% AppStderr "%APPDIR%\logs\service.log" >nul 2>&1
call "%NSSM%" set %SVCN% AppRotateFiles 1 >nul 2>&1
call "%NSSM%" set %SVCN% AppRotateBytes 1048576 >nul 2>&1
call "%NSSM%" set %SVCN% AppRestartDelay 3000 >nul 2>&1
call "%NSSM%" set %SVCN% AppExit Default Restart >nul 2>&1
call "%NSSM%" set %SVCN% AppStopMethodConsole 5000 >nul 2>&1
call "%NSSM%" set %SVCN% AppEnvironmentExtra QICHENG_SERVICE=1 >nul 2>&1
call sc config %SVCN% start= auto >nul 2>&1
call sc failure %SVCN% reset= 86400 actions= restart/3000/restart/3000/restart/3000 >nul 2>&1
node scripts\deploy-msg.js svc-reg-ok

echo.
node scripts\deploy-msg.js svc-step3
netsh advfirewall firewall delete rule name="Qicheng" >nul 2>&1
netsh advfirewall firewall add rule name="Qicheng" dir=in action=allow protocol=TCP localport=%QCPORT% >nul 2>&1
if errorlevel 1 node scripts\deploy-msg.js svc-fw-warn

echo.
node scripts\deploy-msg.js svc-step4
node scripts\deploy-msg.js svc-starting
call net start %SVCN% >nul 2>&1
node scripts\wait-ready.js 45
if errorlevel 1 goto svcfail
call sc query %SVCN% 2>nul | findstr /i "RUNNING" >nul 2>&1
if errorlevel 1 goto svcfail
node scripts\deploy-msg.js svc-ready
if defined QC_NO_PAUSE exit /b 0
node scripts\deploy-msg.js blank
node scripts\deploy-msg.js svc-done
echo.
pause
exit /b 0

:noadmin
node scripts\deploy-msg.js no-admin-svc
if not defined QC_NO_PAUSE pause
exit /b 2

:nonode
echo [ERROR] Node.js not found. Install Node.js 12+ and add it to PATH.
if not defined QC_NO_PAUSE pause
exit /b 1

:nonssm
node scripts\deploy-msg.js no-nssm
if not defined QC_NO_PAUSE pause
exit /b 1

:portbusy
node scripts\deploy-msg.js svc-port-busy
if not defined QC_NO_PAUSE pause
exit /b 4

:regfail
node scripts\deploy-msg.js svc-regfail
if not defined QC_NO_PAUSE pause
exit /b 1

:svcfail
node scripts\deploy-msg.js svc-fail
if not defined QC_NO_PAUSE pause
exit /b 1
