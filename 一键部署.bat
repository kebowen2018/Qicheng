@echo off
rem ==========================================================================
rem Qicheng - one click deploy for Windows 7 / 10 / 11
rem   - installs the Windows service "Qicheng" (NSSM is bundled under vendor\nssm)
rem   - auto requests administrator rights via UAC when possible
rem   - falls back to a foreground window when not administrator / service fails
rem This file is pure ASCII on purpose: cmd.exe mis-parses UTF-8 Chinese inside
rem .bat files. All Chinese messages are printed by scripts\deploy-msg.js.
rem ==========================================================================
title Qicheng Deploy
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

rem --- elevate to administrator (UAC) when not yet elevated ---
fltmc >nul 2>&1
if not errorlevel 1 goto elevated
net session >nul 2>&1
if not errorlevel 1 goto elevated
if not defined QC_NO_ELEVATE (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs" >nul 2>&1
  if not errorlevel 1 exit /b 0
)
:elevated

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install Node.js 12+ and add it to PATH.
  pause
  exit /b 1
)
node scripts\deploy-msg.js banner
set "NODEVER="
for /f "delims=" %%v in ('node -v') do set "NODEVER=%%v"
node scripts\deploy-msg.js step1 %NODEVER%

if not exist data mkdir data
set "ISFIRST="
if exist "data\db.json" goto have_data
node scripts\deploy-msg.js step2
set "ISFIRST=1"
goto portstep
:have_data
node scripts\deploy-msg.js exists

:portstep
set "QCPORT="
for /f "delims=" %%p in ('node scripts\port-info.js') do set "QCPORT=%%p"
if not defined QCPORT set "QCPORT=8081"
node scripts\deploy-msg.js step3 %QCPORT%

call "%~dp0install-service.bat" --auto
set "SVCRC=%errorlevel%"
if "%SVCRC%"=="2" goto fg_noadmin
if "%SVCRC%"=="4" goto port_busy
if "%SVCRC%"=="1" goto fg_failed
goto showinfo

:port_busy
rem port occupied by another program: message already printed by install-service.bat
pause
exit /b 1

:fg_noadmin
node scripts\deploy-msg.js no-admin
goto fg

:fg_failed
rem service mode failed -> fall back to a foreground window (message printed in :fg)

:fg
node scripts\wait-ready.js 1 >nul 2>nul
if not errorlevel 1 goto showinfo
node scripts\deploy-msg.js fg
start "Qicheng Server" /d "%CD%" cmd /k "chcp 65001 >nul & node src\server.js"
node scripts\deploy-msg.js wait
node scripts\wait-ready.js 45
if errorlevel 1 goto failed
goto showinfo

:failed
node scripts\deploy-msg.js failed %QCPORT%
pause
exit /b 1

:showinfo
node scripts\deploy-msg.js done
node scripts\net-info.js
node scripts\deploy-msg.js account
node scripts\show-account.js
if "%ISFIRST%"=="1" node scripts\deploy-msg.js tip
pause
exit /b 0
