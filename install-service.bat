@echo off
rem ==========================================================================
rem Qicheng - install as a Windows service (bundled NSSM 2.24, no install needed)
rem Usage:
rem   right click -> "Run as administrator"      (interactive)
rem   install-service.bat --auto                 (called by the deploy script)
rem Exit codes: 0 ok / 1 failed / 2 not administrator
rem All user-visible Chinese messages are printed by scripts\deploy-msg.js so
rem that this file stays pure ASCII (cmd.exe mis-parses UTF-8 Chinese in .bat).
rem ==========================================================================
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"
set "APPDIR=%CD%"
set "SVCN=Qicheng"
set "AUTO="
if /i "%~1"=="--auto" set "AUTO=1"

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
for /f "delims=" %%p in ('node scripts\port-info.js') do set "QCPORT=%%p"
if not defined QCPORT set "QCPORT=8081"

node scripts\stop-existing.js
if errorlevel 3 goto portbusy
node scripts\deploy-msg.js svc-stop
call "%NSSM%" stop %SVCN% >nul 2>&1
call "%NSSM%" remove %SVCN% confirm >nul 2>&1

node scripts\deploy-msg.js svc-reg
call "%NSSM%" install %SVCN% "%NODE_BIN%" "src\server.js" >nul 2>&1
if errorlevel 1 goto regfail
call "%NSSM%" set %SVCN% AppDirectory "%APPDIR%" >nul 2>&1
call "%NSSM%" set %SVCN% AppParameters "src\server.js" >nul 2>&1
call "%NSSM%" set %SVCN% DisplayName "Qicheng" >nul 2>&1
call "%NSSM%" set %SVCN% Description "Qicheng - integrated R&D collaboration platform (Node.js), managed by NSSM" >nul 2>&1
call "%NSSM%" set %SVCN% Start SERVICE_AUTO_START >nul 2>&1
if not exist "%APPDIR%\logs" mkdir "%APPDIR%\logs" >nul 2>&1
call "%NSSM%" set %SVCN% AppStdout "%APPDIR%\logs\service.log" >nul 2>&1
call "%NSSM%" set %SVCN% AppStderr "%APPDIR%\logs\service.log" >nul 2>&1
call "%NSSM%" set %SVCN% AppRotateFiles 1 >nul 2>&1
call "%NSSM%" set %SVCN% AppRotateBytes 1048576 >nul 2>&1
call "%NSSM%" set %SVCN% AppRestartDelay 3000 >nul 2>&1
call "%NSSM%" set %SVCN% AppExit Default Restart >nul 2>&1
call "%NSSM%" set %SVCN% AppStopMethodConsole 5000 >nul 2>&1

netsh advfirewall firewall delete rule name="Qicheng" >nul 2>&1
netsh advfirewall firewall add rule name="Qicheng" dir=in action=allow protocol=TCP localport=%QCPORT% >nul 2>&1
if errorlevel 1 node scripts\deploy-msg.js svc-warn-fw

node scripts\deploy-msg.js svc-ok
node scripts\deploy-msg.js svc-wait
call "%NSSM%" start %SVCN% >nul 2>&1
node scripts\wait-ready.js 45
if errorlevel 1 goto svcfail
if defined AUTO exit /b 0
node scripts\deploy-msg.js isvc-done
pause
exit /b 0

:noadmin
if defined AUTO exit /b 2
node scripts\deploy-msg.js no-admin-svc
pause
exit /b 2

:nonode
echo [ERROR] Node.js not found. Install Node.js 12+ and add it to PATH.
if not defined AUTO pause
exit /b 1

:nonssm
node scripts\deploy-msg.js no-nssm
if not defined AUTO pause
exit /b 1

:portbusy
node scripts\deploy-msg.js svc-port-busy %QCPORT%
if not defined AUTO pause
exit /b 4

:regfail
node scripts\deploy-msg.js svc-regfail
if not defined AUTO pause
exit /b 1

:svcfail
node scripts\deploy-msg.js svc-fail %QCPORT%
if not defined AUTO pause
exit /b 1
