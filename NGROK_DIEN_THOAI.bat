@echo off
title Khoi dong va Lay link Ngrok tu Dien thoai RMX2032
setlocal EnableDelayedExpansion
set "ADB=C:\Users\viett\Downloads\App\platform-tools-latest-windows\platform-tools\adb.exe"
set "SSH_HOST=127.0.0.1"
set "SSH_PORT=8022"
set "SSH_USER=u0_a197"

echo ======================================================================
echo       QUAN LY LINK NGROK TREN DIEN THOAI REALME (PORT 8080)
echo ======================================================================
echo.

"%ADB%" -s 24e13c74 forward tcp:8022 tcp:8022 >nul 2>nul
if %errorlevel% neq 0 (
    echo [Thong bao] Khong thay cap USB ADB, thu ket noi qua Wi-Fi 192.168.137.80...
    set "SSH_HOST=192.168.137.80"
) else (
    "%ADB%" -s 24e13c74 shell dumpsys deviceidle disable >nul 2>nul
    "%ADB%" -s 24e13c74 shell "run-as com.termux /data/data/com.termux/files/usr/bin/bash -c 'export PATH=/data/data/com.termux/files/usr/bin:$PATH; pgrep sshd >/dev/null || sshd'" >nul 2>nul
    echo [USB ADB] Da tat Doze va kiem tra sshd tren dien thoai.
)

ssh -o StrictHostKeyChecking=no -o ConnectTimeout=5 -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "pgrep sshd >/dev/null || sshd" >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong ket noi duoc SSH toi dien thoai [%SSH_HOST%:%SSH_PORT%].
    echo Hay kiem tra cap USB hoac cung mang Wi-Fi va mo app Termux tren dien thoai.
    pause
    exit /b 1
)

ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "test -s ~/.config/ngrok/ngrok.yml"
if %errorlevel% neq 0 (
    echo [LAN DAU] Dien thoai chua co Ngrok Authtoken.
    echo Lay token tai: https://dashboard.ngrok.com/get-started/your-authtoken
    echo.
    set /p "NG_TOKEN=Dan Ngrok Authtoken cua ban vao day roi nhan Enter: "
    if "!NG_TOKEN!"=="" (
        echo Token trong, da huy.
        pause
        exit /b 1
    )
    ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "~/bin/ngrok-cli.sh config add-authtoken !NG_TOKEN!"
)

echo.
echo Dang kiem tra / khoi dong Ngrok Tunnel tren dien thoai...
ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "export PATH=/data/data/com.termux/files/usr/bin:$PATH; node /data/data/com.termux/files/usr/bin/pm2 describe ngrok-tunnel >/dev/null 2>&1 || (node /data/data/com.termux/files/usr/bin/pm2 start ~/bin/run-ngrok.sh --name ngrok-tunnel --interpreter none && node /data/data/com.termux/files/usr/bin/pm2 save >/dev/null && sleep 4)"

echo.
echo ================= LINK TRUY CAP WEB DUY NHAT =================
set "PUB_URL="
for /f "delims=" %%U in ('ssh -o "StrictHostKeyChecking=no" -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "~/bin/get-ngrok-url.sh"') do set "PUB_URL=%%U"

if not "!PUB_URL!"=="" (
    echo   WebGIS + Admin + API : !PUB_URL!
    echo   Trang Quan tri       : !PUB_URL!/admin
    echo !PUB_URL!| clip
    echo   [Da tu dong copy link vao Clipboard!]
) else (
    echo   Chua lay duoc URL, xem log ngrok tren dien thoai:
    ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "node /data/data/com.termux/files/usr/bin/pm2 logs ngrok-tunnel --lines 15 --nostream"
)
echo ==============================================================
echo.
pause
