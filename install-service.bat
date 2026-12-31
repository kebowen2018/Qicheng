@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo [ERROR] Node.js not found. Install Node.js 12+ and add it to PATH. & pause & exit /b 1)
where nssm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] nssm.exe not found. Put nssm.exe in this folder or add it to PATH.
  pause
  exit /b 1
)
nssm stop Qicheng >nul 2>nul
nssm remove Qicheng confirm >nul 2>nul
nssm install Qicheng "%CD%\start-service.bat" >nul
nssm set Qicheng AppDirectory "%CD%" >nul
nssm set Qicheng DisplayName "Qicheng" >nul
nssm set Qicheng Start SERVICE_AUTO_START >nul
nssm start Qicheng
node scripts\deploy-msg.js isvc-done
pause
