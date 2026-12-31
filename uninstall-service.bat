@echo off
rem ==========================================================================
rem Qicheng - stop and remove the Windows service "Qicheng"
rem Usage: right click -> "Run as administrator"
rem Data (data) and logs (logs) are kept.
rem Pure ASCII on purpose; Chinese messages come from scripts\deploy-msg.js.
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

set "NSSM="
if defined QC_NSSM set "NSSM=%QC_NSSM%"
if not defined NSSM if /i "%PROCESSOR_ARCHITECTURE%"=="AMD64" set "NSSM=%APPDIR%\vendor\nssm\win64\nssm.exe"
if not defined NSSM if defined PROCESSOR_ARCHITEW6432 set "NSSM=%APPDIR%\vendor\nssm\win64\nssm.exe"
if not defined NSSM set "NSSM=%APPDIR%\vendor\nssm\win32\nssm.exe"
if not exist "%NSSM%" node scripts\ensure-nssm.js >nul 2>&1
if not exist "%NSSM%" goto nonssm

call sc query %SVCN% >nul 2>&1
if errorlevel 1 goto none
call net stop %SVCN% >nul 2>&1
call "%NSSM%" stop %SVCN% >nul 2>&1
call "%NSSM%" remove %SVCN% confirm >nul 2>&1
call sc query %SVCN% >nul 2>&1
if errorlevel 1 goto removed
call sc delete %SVCN% >nul 2>&1
call sc query %SVCN% >nul 2>&1
if not errorlevel 1 goto fail
:removed
node scripts\stop-old.js >nul 2>&1
netsh advfirewall firewall delete rule name="Qicheng" >nul 2>&1
if exist "%APPDIR%\node_path.txt" del "%APPDIR%\node_path.txt" >nul 2>&1
node scripts\deploy-msg.js uninst-done
pause
exit /b 0

:none
node scripts\deploy-msg.js uninst-none
pause
exit /b 0

:noadmin
node scripts\deploy-msg.js no-admin-svc
pause
exit /b 1

:nonssm
node scripts\deploy-msg.js no-nssm
pause
exit /b 1

:fail
node scripts\deploy-msg.js uninst-fail
pause
exit /b 1
