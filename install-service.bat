@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where nssm >nul 2>nul || (echo 未找到 nssm.exe，请先放到本目录或加入 PATH。 & pause & exit /b 1)
nssm stop Qicheng >nul 2>nul
nssm remove Qicheng confirm >nul 2>nul
nssm install Qicheng "%CD%\start-service.bat" >nul
nssm set Qicheng AppDirectory "%CD%" >nul
nssm set Qicheng DisplayName "启程 Qicheng" >nul
nssm set Qicheng Start SERVICE_AUTO_START >nul
nssm start Qicheng
echo 服务 Qicheng 已安装并启动。
pause
