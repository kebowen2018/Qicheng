@echo off
title Qicheng Deploy
rem ==========================================================================
rem Qicheng - one click deploy (Windows 7 / 10 / 11), modeled on the proven
rem ProjectGanttBoard deploy.bat flow:
rem   checks -> call install-service.bat (full log: logs\install-detail.log)
rem   -> show install detail -> verify service / autostart / port / version
rem   -> archive the same list to "deploy result.txt" (Chinese name written
rem      by scripts\deploy-report.js, never typed inside this .bat)
rem The window is kept open by the wrapper "one click deploy.bat" (cmd /k).
rem Pure ASCII on purpose: cmd.exe mis-parses multi-byte Chinese inside .bat;
rem all Chinese messages are printed by node scripts.
rem ==========================================================================
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"
set "APPDIR=%CD%"
set "SVCN=Qicheng"
set "ALL_OK=1"
set "DEPLOY_RC=0"
if not exist "logs" mkdir "logs" >nul 2>&1
set "DETAIL=%APPDIR%\logs\install-detail.log"
set "ARCHIVE=%APPDIR%\logs\deploy-text.tmp"
if exist "%ARCHIVE%" del "%ARCHIVE%" >nul 2>&1

where node >nul 2>&1
if errorlevel 1 goto no_node_bat

set "QCPORT="
for /f "delims=" %%p in ('node scripts\port-info.js 2^>nul') do set "QCPORT=%%p"
if not defined QCPORT set "QCPORT=8081"
set "QC_PORT=%QCPORT%"
set "QC_APPDIR=%APPDIR%"
set "QC_ARCHIVE=%ARCHIVE%"

node scripts\deploy-msg.js banner

rem ---------- check 1/5 : administrator rights ----------
node scripts\deploy-msg.js check1
fltmc >nul 2>&1
if not errorlevel 1 goto admin_ok
net session >nul 2>&1
if not errorlevel 1 goto admin_ok
node scripts\deploy-msg.js fail-admin
goto fail
:admin_ok
node scripts\deploy-msg.js ok-admin

rem ---------- check 2/5 : Node.js and core files ----------
node scripts\deploy-msg.js check2
set "NODE_BIN="
for /f "delims=" %%i in ('where node') do if not defined NODE_BIN set "NODE_BIN=%%i"
if not defined NODE_BIN goto no_node
set "QC_NODE=%NODE_BIN%"
node scripts\deploy-msg.js ok-node
if not exist "install-service.bat" goto bad_files
if not exist "src\server.js" goto bad_files
if not exist "config.json" goto bad_files
if not exist "src\public\index.html" goto bad_files
node scripts\deploy-msg.js ok-files
goto check3
:no_node
node scripts\deploy-msg.js fail-node
goto fail
:bad_files
node scripts\deploy-msg.js fail-files
goto fail

rem ---------- check 3/5 : data dir and admin account ----------
:check3
node scripts\deploy-msg.js check3
if not exist "data" mkdir "data" >nul 2>&1
if exist "data\db.json" goto data_exists
node scripts\deploy-msg.js ok-new
goto check4
:data_exists
node scripts\deploy-msg.js ok-exists

rem ---------- check 4/5 : bundled NSSM ----------
:check4
node scripts\deploy-msg.js check4
set "NSSM="
if /i "%PROCESSOR_ARCHITECTURE%"=="AMD64" set "NSSM=%APPDIR%\vendor\nssm\win64\nssm.exe"
if defined PROCESSOR_ARCHITEW6432 set "NSSM=%APPDIR%\vendor\nssm\win64\nssm.exe"
if not defined NSSM set "NSSM=%APPDIR%\vendor\nssm\win32\nssm.exe"
if not exist "%NSSM%" node scripts\ensure-nssm.js >nul 2>&1
if not exist "%NSSM%" goto no_nssm
node scripts\deploy-msg.js ok-nssm
goto check5
:no_nssm
node scripts\deploy-msg.js fail-nssm
goto fail

rem ---------- check 5/5 : port ----------
:check5
node scripts\deploy-msg.js check5
node scripts\deploy-msg.js ok-port

rem ---------- install : install-service.bat in a child cmd, output -> detail log ----------
node scripts\deploy-msg.js install-start
set "QC_NO_PAUSE=1"
set "QC_ARCHIVE="
cmd /c ""%APPDIR%\install-service.bat" > "%DETAIL%" 2>&1 < nul"
set "QC_RC=%ERRORLEVEL%"
set "QC_ARCHIVE=%ARCHIVE%"
set "QC_NO_PAUSE="
node scripts\deploy-msg.js install-rc
node scripts\deploy-msg.js detail-title
node scripts\print-detail.js

rem ---------- verify ----------
node scripts\deploy-msg.js blank
node scripts\deploy-msg.js result-title
if "%QC_RC%"=="4" goto rc4_fail

call sc query %SVCN% 2>nul | findstr /i "RUNNING" >nul 2>&1
if errorlevel 1 goto svc_down
node scripts\deploy-msg.js ok-running
goto check_auto
:svc_down
node scripts\deploy-msg.js fail-running
set "ALL_OK=0"

:check_auto
call sc qc %SVCN% 2>nul | findstr /i "AUTO_START" >nul 2>&1
if errorlevel 1 goto no_auto
node scripts\deploy-msg.js ok-autostart
goto check_listen
:no_auto
node scripts\deploy-msg.js warn-autostart
set "ALL_OK=0"

:check_listen
netstat -ano 2>nul | findstr /i /c:":%QCPORT% " | findstr /i "LISTENING" >nul 2>&1
if errorlevel 1 goto listen_down
node scripts\deploy-msg.js ok-listen
goto check_meta
:listen_down
node scripts\deploy-msg.js fail-listen
set "ALL_OK=0"

:check_meta
if exist "%APPDIR%\logs\version.tmp" del "%APPDIR%\logs\version.tmp" >nul 2>&1
node scripts\version-check.js "%APPDIR%\logs\version.tmp" >nul 2>&1
if errorlevel 1 goto no_meta
node scripts\deploy-msg.js ok-meta
goto info
:no_meta
node scripts\deploy-msg.js warn-meta

:rc4_fail
node scripts\deploy-msg.js fail-portbusy
set "ALL_OK=0"
goto info

:info
node scripts\deploy-msg.js blank
node scripts\deploy-msg.js info-title
node scripts\deploy-msg.js info-svc
node scripts\deploy-msg.js info-url
node scripts\deploy-msg.js info-dir
node scripts\deploy-msg.js info-data
node scripts\deploy-msg.js info-log
node scripts\deploy-msg.js info-detail
node scripts\deploy-msg.js info-lan
node scripts\net-info.js
node scripts\deploy-msg.js blank
node scripts\deploy-msg.js account-title
node scripts\show-account.js

if "%ALL_OK%"=="0" goto not_all_ok
node scripts\deploy-msg.js blank
node scripts\deploy-msg.js success
goto report

:not_all_ok
set "DEPLOY_RC=1"
node scripts\deploy-msg.js blank
node scripts\deploy-msg.js fail-title
node scripts\deploy-msg.js fail-tips
goto report

:fail
set "DEPLOY_RC=1"
node scripts\deploy-msg.js blank
node scripts\deploy-msg.js aborted

:report
node scripts\deploy-report.js
goto halt

:no_node_bat
echo.
echo [ERROR] Node.js not found. Install Node.js 12+ and add it to PATH.
echo [ERROR] Windows 7: install v12.22.12 and tick "Add to PATH".
echo [ERROR] Then run this script again.
pause
exit /b 1

:halt
if defined QC_KEEP_OPEN exit /b %DEPLOY_RC%
echo.
node scripts\deploy-msg.js press-key
pause
exit /b %DEPLOY_RC%
