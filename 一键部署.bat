@echo off
rem ==========================================================================
rem Qicheng - one click deploy entry (Windows 7 / 10 / 11)
rem Modeled on ProjectGanttBoard "one click deploy":
rem   - entry that never closes by itself: runs deploy.bat inside "cmd /k"
rem   - auto requests administrator rights via UAC when possible
rem   - deploy.bat alone does the same work and waits for a key at the end
rem Pure ASCII on purpose: cmd.exe mis-parses multi-byte Chinese inside .bat;
rem all Chinese messages are printed by node scripts.
rem ==========================================================================
title Qicheng Deploy
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

fltmc >nul 2>&1
if not errorlevel 1 goto run
net session >nul 2>&1
if not errorlevel 1 goto run

if not defined QC_NO_ELEVATE (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs" >nul 2>&1
  if not errorlevel 1 exit /b 0
)

where node >nul 2>&1
if errorlevel 1 goto no_node
node scripts\deploy-msg.js fail-admin
echo   [ERROR] Right click this file and choose "Run as administrator".
pause
exit /b 1

:no_node
echo [ERROR] Node.js not found. Install Node.js 12+ and add it to PATH.
pause
exit /b 1

:run
set "QC_KEEP_OPEN=1"
cmd /k "deploy.bat & node scripts\deploy-msg.js keep-open"
exit /b 0
