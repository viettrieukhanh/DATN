@echo off
title Quan ly May chu Dien thoai RMX2032 - WebGIS Thai Nguyen
setlocal EnableDelayedExpansion
color 0A

set "ADB=C:\Users\viett\Downloads\App\platform-tools-latest-windows\platform-tools\adb.exe"
set "ADB_SERIAL=24e13c74"
set "WIFI_HOST=192.168.137.80"
set "SSH_PORT=8022"
set "SSH_USER=u0_a197"
set "PG_DUMP=C:\Program Files\PostgreSQL\18\bin\pg_dump.exe"
set "PM2=/data/data/com.termux/files/usr/bin/pm2"
set "TERMUX_PATH=export PATH=/data/data/com.termux/files/usr/bin:$PATH"

:MENU
cls
echo ======================================================================
echo       QUAN LY DIEN THOAI RMX2032 (DEPLOY / DB / NGROK / CLOUDFLARE)
echo ======================================================================
echo   [1] Day code moi tu D:\DATN sang dien thoai (server, admin, dist, tiles)
echo   [2] Dong bo CSDL PostgreSQL/PostGIS tu PC sang dien thoai
echo   [3] Ngrok Tunnel tren dien thoai      (bat va lay link du phong)
echo   [4] Cloudflare Tunnel tren dien thoai (co dinh viettrieukhanh.tech / tam)
echo   [0] Thoat
echo ======================================================================
set /p "CHOICE=Chon chuc nang [0-4]: "

if "%CHOICE%"=="1" goto DO_DEPLOY
if "%CHOICE%"=="2" goto DO_SYNC_DB
if "%CHOICE%"=="3" goto DO_NGROK
if "%CHOICE%"=="4" goto DO_CLOUDFLARE
if "%CHOICE%"=="0" exit /b 0
goto MENU

:CONNECT_PHONE
set "SSH_HOST=127.0.0.1"
"%ADB%" -s %ADB_SERIAL% forward tcp:%SSH_PORT% tcp:%SSH_PORT% >nul 2>nul
if %errorlevel% neq 0 (
    echo [Thong bao] Khong thay cap USB ADB, dung Wi-Fi %WIFI_HOST%...
    set "SSH_HOST=%WIFI_HOST%"
) else (
    "%ADB%" -s %ADB_SERIAL% shell dumpsys deviceidle disable >nul 2>nul
    "%ADB%" -s %ADB_SERIAL% shell "run-as com.termux /data/data/com.termux/files/usr/bin/bash -c '%TERMUX_PATH%; pgrep sshd >/dev/null || sshd'" >nul 2>nul
)

ssh -o StrictHostKeyChecking=no -o ConnectTimeout=5 -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "pgrep sshd >/dev/null || sshd" >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong ket noi duoc SSH toi dien thoai [%SSH_HOST%:%SSH_PORT%].
    echo Hay kiem tra cap USB hoac cung mang Wi-Fi va mo app Termux tren dien thoai.
    exit /b 1
)
exit /b 0

:DO_DEPLOY
echo.
echo [1/4] Dang build Frontend (map/dist)...
pushd "%~dp0map"
call npm.cmd run build
set "BUILD_ERR=%errorlevel%"
popd
if %BUILD_ERR% neq 0 (
    echo [LOI] Build frontend that bai!
    pause
    goto MENU
)

echo.
echo [2/4] Dang ket noi toi dien thoai...
call :CONNECT_PHONE
if %errorlevel% neq 0 (
    pause
    goto MENU
)

echo.
echo [3/4] Dang dong goi va day code (server, admin, map/dist, tiles)...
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
    goto MENU
)

echo.
echo [4/4] Dang giai nen, cap nhat thu vien va reload Backend...
ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "%TERMUX_PATH%; tar -xzf ~/webgis_update.tar.gz -C ~/webgis && rm -f ~/webgis_update.tar.gz && cd ~/webgis/server && npm install --omit=dev --no-audit --no-fund && node %PM2% reload webgis-api"
del /f /q "%TEMP%\webgis_update.tar.gz" >nul 2>nul
rmdir /s /q "%STAGE%" >nul 2>nul

echo.
echo [OK] CAP NHAT CODE SANG DIEN THOAI THANH CONG!
pause
goto MENU

:DO_SYNC_DB
echo.
set "ENV_FILE=%~dp0server\.env"
if not exist "%PG_DUMP%" (
    for /f "delims=" %%P in ('where pg_dump 2^>nul') do set "PG_DUMP=%%P"
)
if not exist "%PG_DUMP%" (
    echo [LOI] Khong tim thay pg_dump.exe tren PC!
    pause
    goto MENU
)
if not exist "%ENV_FILE%" (
    echo [LOI] Khong tim thay file cau hinh: %ENV_FILE%
    pause
    goto MENU
)

set "DB_USER=postgres"
set "DB_PASSWORD="
set "DB_HOST=localhost"
set "DB_PORT=5432"
set "DB_NAME=DATN_TN"
for /f "usebackq tokens=1,* delims==" %%A in ("%ENV_FILE%") do (
    set "K=%%A"
    set "V=%%B"
    if "!K!"=="DB_USER" set "DB_USER=!V!"
    if "!K!"=="DB_PASSWORD" set "DB_PASSWORD=!V!"
    if "!K!"=="DB_HOST" set "DB_HOST=!V!"
    if "!K!"=="DB_PORT" set "DB_PORT=!V!"
    if "!K!"=="DB_NAME" set "DB_NAME=!V!"
)

echo [CANH BAO] Se ghi de database "!DB_NAME!" tren dien thoai bang du lieu PC (%DB_HOST%:%DB_PORT%).
set /p "CONFIRM=Ban co chac chan muon tiep tuc? [y/N]: "
if /i not "!CONFIRM!"=="y" (
    echo Da huy thao tac dong bo CSDL.
    pause
    goto MENU
)

echo.
echo [1/4] Dang ket noi SSH toi dien thoai...
call :CONNECT_PHONE
if %errorlevel% neq 0 (
    pause
    goto MENU
)

echo.
echo [2/4] Dang xuat database "!DB_NAME!" tren PC...
set "DUMP_LOCAL=%TEMP%\pc_sync_!DB_NAME!.dump"
if exist "%DUMP_LOCAL%" del /f /q "%DUMP_LOCAL%" >nul 2>nul
set "PGPASSWORD=!DB_PASSWORD!"
"%PG_DUMP%" -h !DB_HOST! -p !DB_PORT! -U !DB_USER! -Fc -f "!DUMP_LOCAL!" "!DB_NAME!"
set "DUMP_ERR=%errorlevel%"
set "PGPASSWORD="
if %DUMP_ERR% neq 0 (
    echo [LOI] Xuat database tren PC that bai! Kiem tra PostgreSQL va server\.env.
    pause
    goto MENU
)

echo.
echo [3/4] Dang gui file dump len dien thoai...
scp -o StrictHostKeyChecking=no -P %SSH_PORT% "!DUMP_LOCAL!" %SSH_USER%@%SSH_HOST%:~/incoming_db.dump
set "SCP_ERR=%errorlevel%"
del /f /q "!DUMP_LOCAL!" >nul 2>nul
if %SCP_ERR% neq 0 (
    echo [LOI] Gui file qua SCP that bai!
    pause
    goto MENU
)

echo.
echo [4/4] Dang sao luu DB cu, khoi phuc DB moi va reload API tren dien thoai...
ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "~/bin/restore-db.sh"
if %errorlevel% neq 0 (
    echo [LOI] Khoi phuc DB tren dien thoai gap su co! Xem ~/logs/pg_restore_sync.log tren dien thoai.
    pause
    goto MENU
)

echo.
echo [OK] DONG BO CSDL SANG DIEN THOAI THANH CONG!
pause
goto MENU

:DO_NGROK
echo.
call :CONNECT_PHONE
if %errorlevel% neq 0 (
    pause
    goto MENU
)

ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "test -s ~/.config/ngrok/ngrok.yml"
if %errorlevel% neq 0 (
    echo [LAN DAU] Dien thoai chua co Ngrok Authtoken.
    echo Lay token tai: https://dashboard.ngrok.com/get-started/your-authtoken
    set /p "NG_TOKEN=Dan Ngrok Authtoken cua ban vao day: "
    if "!NG_TOKEN!"=="" (
        echo Token trong, da huy.
        pause
        goto MENU
    )
    ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "~/bin/ngrok-cli.sh config add-authtoken !NG_TOKEN!"
)

echo Dang kiem tra / khoi dong Ngrok Tunnel tren dien thoai...
ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "%TERMUX_PATH%; node %PM2% describe ngrok-tunnel >/dev/null 2>&1 || (node %PM2% start ~/bin/run-ngrok.sh --name ngrok-tunnel --interpreter none && node %PM2% save >/dev/null && sleep 4)"

echo.
echo ================= LINK NGROK DIEN THOAI =================
set "PUB_URL="
for /f "delims=" %%U in ('ssh -o "StrictHostKeyChecking=no" -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "~/bin/get-ngrok-url.sh"') do set "PUB_URL=%%U"
if not "!PUB_URL!"=="" (
    echo   WebGIS + Admin + API : !PUB_URL!
    echo   Trang Quan tri       : !PUB_URL!/admin
    echo !PUB_URL!| clip
    echo   [Da tu dong copy link vao Clipboard!]
) else (
    echo   Chua lay duoc URL, xem log ngrok:
    ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "node %PM2% logs ngrok-tunnel --lines 15 --nostream"
)
echo =========================================================
pause
goto MENU

:DO_CLOUDFLARE
echo.
call :CONNECT_PHONE
if %errorlevel% neq 0 (
    pause
    goto MENU
)

ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "%TERMUX_PATH%; command -v cloudflared >/dev/null 2>&1"
if %errorlevel% neq 0 (
    echo [CHUA CAI] Tren Termux chua co cloudflared.
    echo Mo app Termux tren dien thoai va chay lenh:
    echo   pkg update ^&^& pkg install cloudflared
    pause
    goto MENU
)

echo   [1] Bat Cloudflare Named Tunnel (https://viettrieukhanh.tech)
echo   [2] Bat Cloudflare Quick Tunnel (https://xxxx.trycloudflare.com - port 8080)
echo   [3] Xem trang thai / URL Cloudflare tren dien thoai
echo   [4] Dung Cloudflare Tunnel tren dien thoai
echo   [0] Quay lai
set /p "CF_MODE=Chon thao tac Cloudflare [0-4]: "

if "%CF_MODE%"=="0" goto MENU

if "%CF_MODE%"=="4" (
    ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "%TERMUX_PATH%; node %PM2% delete cloudflare-tunnel >/dev/null 2>&1; node %PM2% save >/dev/null 2>&1; echo [OK] Da dung cloudflare-tunnel."
    pause
    goto MENU
)

if "%CF_MODE%"=="3" (
    ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "%TERMUX_PATH%; node %PM2% describe cloudflare-tunnel >/dev/null 2>&1 && node %PM2% logs cloudflare-tunnel --lines 25 --nostream || echo [INFO] cloudflare-tunnel chua chay."
    pause
    goto MENU
)

if "%CF_MODE%"=="2" (
    echo Dang khoi dong Cloudflare Quick Tunnel (port 8080)...
    ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "%TERMUX_PATH%; mkdir -p ~/bin && printf '%%s\n' '#!/data/data/com.termux/files/usr/bin/bash' 'exec cloudflared tunnel --protocol http2 --url http://127.0.0.1:8080' > ~/bin/run-cf-quick.sh && chmod +x ~/bin/run-cf-quick.sh && node %PM2% delete cloudflare-tunnel >/dev/null 2>&1; node %PM2% start ~/bin/run-cf-quick.sh --name cloudflare-tunnel --interpreter none && node %PM2% save >/dev/null && sleep 6 && node %PM2% logs cloudflare-tunnel --lines 25 --nostream"
    pause
    goto MENU
)

if "%CF_MODE%"=="1" (
    set "TOKEN_FILE=%~dp0.cloudflared.token"
    set "CF_TOKEN=%CLOUDFLARE_TUNNEL_TOKEN%"
    if "!CF_TOKEN!"=="" (
        if exist "!TOKEN_FILE!" (
            for /f "usebackq delims=" %%t in ("!TOKEN_FILE!") do if not defined CF_TOKEN set "CF_TOKEN=%%t"
        )
    )
    if defined CF_TOKEN set "CF_TOKEN=!CF_TOKEN: =!"
    if "!CF_TOKEN!"=="" (
        echo [THIEU TOKEN] Chua tim thay file %~dp0.cloudflared.token
        set /p "CF_TOKEN=Dan Cloudflare Tunnel Token vao day (hoac Enter de huy): "
        if "!CF_TOKEN!"=="" goto MENU
    )
    echo Dang gui token bao mat va khoi dong cloudflare-tunnel tren dien thoai...
    set "TMP_CF_TOK=%TEMP%\cf_phone_tok.tmp"
    > "!TMP_CF_TOK!" <nul set /p="!CF_TOKEN!"
    scp -o StrictHostKeyChecking=no -P %SSH_PORT% "!TMP_CF_TOK!" %SSH_USER%@%SSH_HOST%:~/.cloudflared.token
    del /f /q "!TMP_CF_TOK!" >nul 2>nul
    ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "%TERMUX_PATH%; chmod 600 ~/.cloudflared.token && mkdir -p ~/bin && printf '%%s\n' '#!/data/data/com.termux/files/usr/bin/bash' 'TOK=$(tr -d [:space:] < ~/.cloudflared.token)' 'exec cloudflared tunnel run --protocol http2 --token $TOK' > ~/bin/run-cf.sh && chmod +x ~/bin/run-cf.sh && node %PM2% delete cloudflare-tunnel >/dev/null 2>&1; node %PM2% start ~/bin/run-cf.sh --name cloudflare-tunnel --interpreter none && node %PM2% save >/dev/null && sleep 4 && node %PM2% logs cloudflare-tunnel --lines 20 --nostream"
    echo.
    echo [OK] Da bat Cloudflare Named Tunnel (https://viettrieukhanh.tech).
    echo      Luu y: khong nen bat dong thoi cung 1 named tunnel tren ca PC va dien thoai.
    pause
    goto MENU
)

goto MENU
