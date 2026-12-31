@echo off
title Khoi dong He thong WebGIS Thai Nguyen
color 0A

echo ======================================================================
echo       HE THONG WEBGIS VA DANH GIA RUI RO THIEN TAI THAI NGUYEN
echo ======================================================================
echo.

:: 1. Kiem tra Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong tim thay Node.js tren may tinh!
    echo Vui long cai dat Node.js tu https://nodejs.org truoc khi chay.
    echo.
    pause
    exit /b 1
)

:: 1.5. Dong cua so Dev cu truoc, roi kiem tra cong 3001 / Task Production
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'cmd.exe' -and $_.CommandLine -match 'WebGIS (Backend Server|Frontend Map|Frontend Preview)' } | ForEach-Object { taskkill /f /t /pid $_.ProcessId | Out-Null }" >nul 2>nul

set "DEV_PORT=3001"
set "KEEP_PROD=0"
powershell -NoProfile -Command "$t = Get-ScheduledTask -TaskName 'WebGIS-ThaiNguyen-Server' -ErrorAction SilentlyContinue; if ($t -and $t.State -eq 'Running') { exit 10 }" >nul 2>nul
if %errorlevel% equ 10 goto :use_dev_3002

:check_port_3001
netstat -aon | findstr /C:":3001 " | findstr "LISTENING" >nul 2>nul
if not errorlevel 1 goto :use_dev_3002
goto :after_port_check

:use_dev_3002
set "DEV_PORT=3002"
set "KEEP_PROD=1"

:after_port_check
if "%KEEP_PROD%"=="1" (
    echo [THONG BAO] Phat hien Production/dich vu khac dang giu cong 3001.
    echo             Giu nguyen domain online, chay Dev doc lap tai Backend 3002 + Frontend 5173.
    echo.
)

:: 1.6. Chi don dep cong Dev (%DEV_PORT% va 5173) - tuyet doi khong dung cong 3001 khi KEEP_PROD=1
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :%DEV_PORT% ^| findstr LISTENING') do (
    taskkill /f /t /pid %%a >nul 2>nul
)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :5173 ^| findstr LISTENING') do (
    taskkill /f /t /pid %%a >nul 2>nul
)

:: 2. Khoi chay Backend Server Dev (watch mode, tu dong reload khi sua code)
echo [1/3] Dang khoi dong Backend API Server Dev (Port %DEV_PORT%, watch mode)...
start "WebGIS Backend Server [%DEV_PORT%]" /D "%~dp0server" cmd /c "title WebGIS Backend Server [%DEV_PORT%] && set PORT=%DEV_PORT%&& node --watch server.js"

:: Cho 2 giay de Backend ket noi CSDL
ping 127.0.0.1 -n 3 >nul

:: 3. Khoi chay Frontend Map (Port 5173, proxy sang Backend Dev)
echo [2/3] Dang khoi dong Frontend Ban do WebGIS (Port 5173 -^> Backend %DEV_PORT%)...
start "WebGIS Frontend Map [5173]" /D "%~dp0map" cmd /c "title WebGIS Frontend Map [5173] && set VITE_PROXY_TARGET=http://localhost:%DEV_PORT%&& npm.cmd run dev"

:: Cho 3 giay de Vite san sang
ping 127.0.0.1 -n 4 >nul

:: 4. Mo trinh duyet Web
echo [3/3] Dang mo trinh duyet web...
start http://localhost:5173

echo.
echo ======================================================================
echo  KHOI DONG HE THONG THANH CONG!
echo ======================================================================
echo  - Ban do WebGIS (Dev): http://localhost:5173
echo  - Trang Quan tri (Dev):http://localhost:%DEV_PORT%/admin
if "%KEEP_PROD%"=="1" (
    echo  - Production/Domain:   Giu nguyen tren cong 3001 ^(https://viettrieukhanh.tech^)
    echo  - Khi test OK, chay CAP_NHAT_SERVER.bat de build va day len domain.
)
echo  - Xac thuc:            Tai khoan/Mat khau ^(AUTH_TOKEN_SECRET trong server\.env^)
echo.
echo  * De dung he thong, chay file DUNG_DU_AN.bat hoac tat 2 cua so CMD.
echo ======================================================================
echo.
echo * Cua so nay se tu dong dong sau 2 giay...
ping 127.0.0.1 -n 3 >nul
exit /b 0
