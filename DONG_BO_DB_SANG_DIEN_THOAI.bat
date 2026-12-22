@echo off
title Dong bo CSDL PostgreSQL/PostGIS tu PC sang Dien thoai RMX2032
setlocal EnableDelayedExpansion
set "ADB=C:\Users\viett\Downloads\App\platform-tools-latest-windows\platform-tools\adb.exe"
set "PG_DUMP=C:\Program Files\PostgreSQL\18\bin\pg_dump.exe"
set "SSH_HOST=127.0.0.1"
set "SSH_PORT=8022"
set "SSH_USER=u0_a197"
set "ENV_FILE=%~dp0server\.env"

echo ======================================================================
echo       DONG BO CSDL POSTGRESQL / POSTGIS SANG DIEN THOAI RMX2032
echo ======================================================================
echo.

if not exist "%PG_DUMP%" (
    for /f "delims=" %%P in ('where pg_dump 2^>nul') do set "PG_DUMP=%%P"
)
if not exist "%PG_DUMP%" (
    echo [LOI] Khong tim thay pg_dump.exe tren PC!
    pause
    exit /b 1
)

if not exist "%ENV_FILE%" (
    echo [LOI] Khong tim thay file cau hinh: %ENV_FILE%
    pause
    exit /b 1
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

echo [CANH BAO] Thao tac nay se ghi de database "!DB_NAME!" tren dien thoai
echo            bang du lieu hien tai tu PC (%DB_HOST%:%DB_PORT%).
echo            (He thong se tu dong tao ban sao luu DB cu tren dien thoai truoc).
echo.
set /p "CONFIRM=Ban co chac chan muon tiep tuc? [y/N]: "
if /i not "!CONFIRM!"=="y" (
    echo Da huy thao tac dong bo CSDL.
    pause
    exit /b 0
)

echo.
echo [1/4] Dang ket noi SSH toi dien thoai...
"%ADB%" -s 24e13c74 forward tcp:8022 tcp:8022 >nul 2>nul
if %errorlevel% neq 0 (
    echo [Thong bao] Khong thay cap USB ADB, thu ket noi qua Wi-Fi 192.168.137.80...
    set "SSH_HOST=192.168.137.80"
)

ssh -o StrictHostKeyChecking=no -o ConnectTimeout=5 -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "echo OK" >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong ket noi duoc SSH toi dien thoai [%SSH_HOST%:%SSH_PORT%].
    pause
    exit /b 1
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
    exit /b 1
)

echo.
echo [3/4] Dang gui file dump len dien thoai...
scp -o StrictHostKeyChecking=no -P %SSH_PORT% "!DUMP_LOCAL!" %SSH_USER%@%SSH_HOST%:~/incoming_db.dump
set "SCP_ERR=%errorlevel%"
del /f /q "!DUMP_LOCAL!" >nul 2>nul
if %SCP_ERR% neq 0 (
    echo [LOI] Gui file qua SCP that bai!
    pause
    exit /b 1
)

echo.
echo [4/4] Dang sao luu DB cu, khoi phuc DB moi va reload API tren dien thoai...
ssh -o StrictHostKeyChecking=no -p %SSH_PORT% %SSH_USER%@%SSH_HOST% "~/bin/restore-db.sh"
if %errorlevel% neq 0 (
    echo [LOI] Khoi phuc DB tren dien thoai gap su co! Xem ~/logs/pg_restore_sync.log tren dien thoai.
    pause
    exit /b 1
)

echo.
echo ======================================================================
echo  DONG BO CSDL SANG DIEN THOAI THANH CONG!
echo  (Ban sao luu DB cu duoc luu tai ~/backups/ tren dien thoai, giu toi da 3 ban).
echo ======================================================================
pause
