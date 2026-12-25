@echo off
title Chia se WebGIS Thai Nguyen (Production / Cloudflare / Ngrok)
setlocal EnableDelayedExpansion
color 0B

:MENU
cls
echo ======================================================================
echo           CHIA SE WEBGIS THAI NGUYEN (CLOUDFLARE VA NGROK)
echo ======================================================================
echo   [1] Bat web che do Production tren PC (build + vite preview :5173)
echo   [2] Mo Cloudflare co dinh  (https://viettrieukhanh.tech)
echo   [3] Mo Cloudflare tam      (https://xxxx.trycloudflare.com)
echo   [4] Mo Ngrok co dinh       (https://glacier-wimp-frayed.ngrok-free.dev)
echo   [5] Dong cong chia se      (tat Cloudflare va Ngrok)
echo   [0] Thoat
echo ======================================================================
set /p "CHOICE=Chon chuc nang [0-5]: "

if "%CHOICE%"=="1" goto RUN_PROD
if "%CHOICE%"=="2" goto RUN_CF_NAMED
if "%CHOICE%"=="3" goto RUN_CF_QUICK
if "%CHOICE%"=="4" goto RUN_NGROK
if "%CHOICE%"=="5" goto STOP_TUNNELS
if "%CHOICE%"=="0" exit /b 0
goto MENU

:RUN_PROD
echo.
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong tim thay Node.js tren may tinh!
    pause
    exit /b 1
)

echo [1/3] Dang build ban production cho Frontend (map/dist)...
call npm.cmd --prefix "%~dp0map" run build
if %errorlevel% neq 0 (
    echo [LOI] Build Frontend that bai!
    pause
    goto MENU
)

echo Dang dong cua so va tien trinh cu tren cong 3001 va 5173...
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'cmd.exe' -and $_.CommandLine -match 'WebGIS (Backend Server|Frontend Map|Frontend Preview)' } | ForEach-Object { taskkill /f /t /pid $_.ProcessId | Out-Null }" >nul 2>nul
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :3001 ^| findstr LISTENING') do taskkill /f /t /pid %%a >nul 2>nul
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :5173 ^| findstr LISTENING') do taskkill /f /t /pid %%a >nul 2>nul

echo [2/3] Dang khoi dong Backend API Server (Port 3001)...
start "WebGIS Backend Server [3001]" /D "%~dp0server" cmd /c "title WebGIS Backend Server [3001] && node server.js"
ping 127.0.0.1 -n 3 >nul

echo [3/3] Dang khoi dong Frontend Production Preview (Port 5173)...
start "WebGIS Frontend Preview [5173]" /D "%~dp0map" cmd /c "title WebGIS Frontend Preview [5173] && npm.cmd run preview"
ping 127.0.0.1 -n 3 >nul

echo.
echo [OK] Web Production da san sang tai http://localhost:5173
echo      Ban co the chon tiep [2], [3] hoac [4] de mo link ra internet.
pause
goto MENU

:FIND_CF
set "CF_BIN="
where cloudflared >nul 2>nul
if %errorlevel% equ 0 (
    set "CF_BIN=cloudflared"
) else if exist "C:\Program Files (x86)\cloudflared\cloudflared.exe" (
    set "CF_BIN=C:\Program Files (x86)\cloudflared\cloudflared.exe"
) else if exist "C:\Program Files\cloudflared\cloudflared.exe" (
    set "CF_BIN=C:\Program Files\cloudflared\cloudflared.exe"
)
exit /b 0

:ENSURE_LOCAL_WEB
netstat -ano | findstr ":3001" | findstr "LISTENING" >nul 2>nul
set "BE_OK=%errorlevel%"
netstat -ano | findstr ":5173" | findstr "LISTENING" >nul 2>nul
set "FE_OK=%errorlevel%"
if "%BE_OK%"=="0" if "%FE_OK%"=="0" exit /b 0

echo [THONG BAO] Chua thay du Backend (3001) / Frontend (5173).
set /p "AUTOSTART=Ban co muon tu khoi dong che do Dev (CHAY_DU_AN.bat)? [Y/n]: "
if /i "%AUTOSTART%"=="n" exit /b 0
call "%~dp0CHAY_DU_AN.bat"
ping 127.0.0.1 -n 4 >nul
exit /b 0

:RUN_CF_NAMED
echo.
call :FIND_CF
if "%CF_BIN%"=="" (
    echo [CHUA CAI] Khong tim thay cloudflared. Cai nhanh bang PowerShell:
    echo   winget install --id Cloudflare.cloudflared -e
    pause
    goto MENU
)

sc query cloudflared 2>nul | findstr /I "RUNNING" >nul 2>nul
if %errorlevel% equ 0 (
    echo [OK] Dich vu Windows "cloudflared" dang chay nen.
    echo Domain https://viettrieukhanh.tech da duoc ket noi qua dich vu nay.
    pause
    goto MENU
)

set "TOKEN_FILE=%~dp0.cloudflared.token"
set "CF_TOKEN=%CLOUDFLARE_TUNNEL_TOKEN%"
if "%CF_TOKEN%"=="" (
    if exist "%TOKEN_FILE%" (
        for /f "usebackq delims=" %%t in ("%TOKEN_FILE%") do if not defined CF_TOKEN set "CF_TOKEN=%%t"
    )
)
if defined CF_TOKEN set "CF_TOKEN=%CF_TOKEN: =%"

if "%CF_TOKEN%"=="" (
    echo [THIEU TOKEN] Chua tim thay tunnel token.
    echo Dan duy nhat chuoi token tu Cloudflare Zero Trust vao file:
    echo   %TOKEN_FILE%
    pause
    goto MENU
)

call :ENSURE_LOCAL_WEB
echo.
echo Dang ket noi Cloudflare Named Tunnel...
echo   -^> BAN DO WEBGIS:   https://viettrieukhanh.tech
echo   -^> TRANG QUAN TRI:  https://viettrieukhanh.tech/admin
echo   -^> HEALTH CHECK:    https://viettrieukhanh.tech/health
echo (Giu cua so nay mo; nhan Ctrl+C de dung tunnel)
echo ======================================================================
"%CF_BIN%" tunnel run --protocol http2 --token "%CF_TOKEN%"
pause
goto MENU

:RUN_CF_QUICK
echo.
call :FIND_CF
if "%CF_BIN%"=="" (
    echo [CHUA CAI] Khong tim thay cloudflared. Cai nhanh bang PowerShell:
    echo   winget install --id Cloudflare.cloudflared -e
    pause
    goto MENU
)

call :ENSURE_LOCAL_WEB
echo.
echo Dang mo Cloudflare Quick Tunnel tro vao http://localhost:5173 ...
echo Copy link https://xxxx.trycloudflare.com xuat hien ben duoi.
echo (Nhan Ctrl+C de dung tunnel)
echo ======================================================================
"%CF_BIN%" tunnel --protocol http2 --url http://localhost:5173
pause
goto MENU

:RUN_NGROK
echo.
set "NGROK_BIN="
where ngrok >nul 2>nul
if %errorlevel% equ 0 (
    set "NGROK_BIN=ngrok"
) else if exist "%~dp0ngrok.exe" (
    set "NGROK_BIN=%~dp0ngrok.exe"
) else if exist "%LOCALAPPDATA%\Microsoft\WindowsApps\ngrok.exe" (
    set "NGROK_BIN=%LOCALAPPDATA%\Microsoft\WindowsApps\ngrok.exe"
)

if "%NGROK_BIN%"=="" (
    echo [CANH BAO] Khong tim thay ngrok tren may.
    pause
    goto MENU
)

call :ENSURE_LOCAL_WEB
echo.
echo Dang ket noi Ngrok co dinh...
echo   -^> BAN DO WEBGIS:   https://glacier-wimp-frayed.ngrok-free.dev
echo   -^> TRANG QUAN TRI:  https://glacier-wimp-frayed.ngrok-free.dev/admin
echo (Giu cua so nay mo; nhan Ctrl+C de dung tunnel)
echo ======================================================================
"%NGROK_BIN%" http --url=glacier-wimp-frayed.ngrok-free.dev 5173
pause
goto MENU

:STOP_TUNNELS
echo.
echo Dang dong cac cong chia se Internet (Cloudflare Tunnel va Ngrok)...
taskkill /f /im cloudflared.exe >nul 2>nul
if %errorlevel% equ 0 echo [OK] Da tat tien trinh cloudflared.exe.
taskkill /f /im ngrok.exe >nul 2>nul
if %errorlevel% equ 0 echo [OK] Da tat tien trinh ngrok.exe.

sc query cloudflared 2>nul | findstr /I "RUNNING" >nul 2>nul
if %errorlevel% equ 0 (
    echo Phat hien dich vu nen Windows "cloudflared" dang chay. Dang thu dung...
    net stop cloudflared >nul 2>nul
    if %errorlevel% equ 0 (
        echo [OK] Da dung dich vu Windows "cloudflared".
    ) else (
        echo [CANH BAO] Khong du quyen dung dich vu "cloudflared".
        echo            Hay mo CMD/CHIA_SE.bat bang "Run as administrator" roi chon lai [5].
    )
)
echo [XONG] Web noi bo (3001/5173) van giu nguyen; muon tat han hay chay DUNG_DU_AN.bat.
pause
goto MENU
