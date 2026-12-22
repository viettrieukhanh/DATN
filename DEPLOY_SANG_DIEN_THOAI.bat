@echo off
title Cap nhat code D:\TEST sang Dien thoai RMX2032
setlocal EnableDelayedExpansion
set "ADB=C:\Users\viett\Downloads\App\platform-tools-latest-windows\platform-tools\adb.exe"
set "SSH_HOST=127.0.0.1"
set "SSH_PORT=8022"
set "SSH_USER=u0_a197"

echo ======================================================================
echo       DONG BO CODE MOI TU D:\TEST SANG DIEN THOAI RMX2032
echo ======================================================================
echo.

echo [1/4] Dang build Frontend (map/dist)...
cd /d "%~dp0map"
call npm.cmd run build
if %errorlevel% neq 0 (
    echo [LOI] Build frontend that bai!
    pause
    exit /b 1
)

echo.
echo [2/4] Dang ket noi toi dien thoai...
"%ADB%" -s 24e13c74 forward tcp:8022 tcp:8022 >nul 2>nul
if %errorlevel% neq 0 (
    echo [Thong bao] Khong thay cap USB ADB, dung Wi-Fi 192.168.137.80...
    set "SSH_HOST=192.168.137.80"
)

ssh -o StrictHostKeyChecking=no -o ConnectTimeout=5 -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "echo OK" >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong ket noi duoc SSH toi dien thoai [%SSH_HOST%:%SSH_PORT%].
    pause
    exit /b 1
)

echo.
echo [3/4] Dang dong goi va day code (server, admin, map/dist)...
set "STAGE=%TEMP%\webgis_deploy_stage"
if exist "%STAGE%" rmdir /s /q "%STAGE%"
mkdir "%STAGE%\server" "%STAGE%\admin" "%STAGE%\map\dist"
robocopy "%~dp0server" "%STAGE%\server" /E /XD node_modules .git /XF .env >nul
robocopy "%~dp0admin" "%STAGE%\admin" /E >nul
robocopy "%~dp0map\dist" "%STAGE%\map\dist" /E >nul
if exist "%~dp0tiles" robocopy "%~dp0tiles" "%STAGE%\tiles" /E >nul

tar.exe -czf "%TEMP%\webgis_update.tar.gz" -C "%STAGE%" .
scp -o StrictHostKeyChecking=no -P %SSH_PORT% "%TEMP%\webgis_update.tar.gz" %SSH_USER%@%SSH_HOST%:~/webgis_update.tar.gz
if %errorlevel% neq 0 (
    echo [LOI] Day file qua SCP that bai!
    pause
    exit /b 1
)

echo.
echo [4/4] Dang giai nen, cap nhat thu vien va khoi dong lai Backend...
ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "export PATH=/data/data/com.termux/files/usr/bin:$PATH; tar -xzf ~/webgis_update.tar.gz -C ~/webgis && rm -f ~/webgis_update.tar.gz && cd ~/webgis/server && npm install --omit=dev --no-audit --no-fund && node /data/data/com.termux/files/usr/bin/pm2 reload webgis-api"
del /f /q "%TEMP%\webgis_update.tar.gz" >nul 2>nul
rmdir /s /q "%STAGE%" >nul 2>nul

echo.
echo ======================================================================
echo  CAP NHAT SANG DIEN THOAI THANH CONG!
echo ======================================================================
pause
