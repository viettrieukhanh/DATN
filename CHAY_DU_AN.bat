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

:: 1.5. Dong cua so cu (ke ca tren Windows Terminal) va don dep cong 3001/5173
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'cmd.exe' -and $_.CommandLine -match 'WebGIS (Backend Server|Frontend Map|Frontend Preview)' } | ForEach-Object { taskkill /f /t /pid $_.ProcessId | Out-Null }" >nul 2>nul
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :3001 ^| findstr LISTENING') do (
    taskkill /f /t /pid %%a >nul 2>nul
)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :5173 ^| findstr LISTENING') do (
    taskkill /f /t /pid %%a >nul 2>nul
)

:: 2. Khoi chay Backend Server (Port 3001, tu dong reload khi sua code)
echo [1/3] Dang khoi dong Backend API Server (Port 3001, watch mode)...
start "WebGIS Backend Server [3001]" /D "%~dp0server" cmd /c "title WebGIS Backend Server [3001] && node --watch server.js"

:: Cho 2 giay de Backend ket noi CSDL
ping 127.0.0.1 -n 3 >nul

:: 3. Khoi chay Frontend Map (Port 5173)
echo [2/3] Dang khoi dong Frontend Ban do WebGIS (Port 5173)...
start "WebGIS Frontend Map [5173]" /D "%~dp0map" cmd /c "title WebGIS Frontend Map [5173] && npm.cmd run dev"

:: Cho 3 giay de Vite san sang
ping 127.0.0.1 -n 4 >nul

:: 4. Mo trinh duyet Web
echo [3/3] Dang mo trinh duyet web...
start http://localhost:5173

echo.
echo ======================================================================
echo  KHOI DONG HE THONG THANH CONG!
echo ======================================================================
echo  - Ban do WebGIS:       http://localhost:5173
echo  - Trang Quan tri:      http://localhost:3001/admin
echo  - Khoa Admin Key:      Cau hinh tai server\.env (bien ADMIN_SECRET_KEY)
echo.
echo  * De dung he thong, chay file DUNG_DU_AN.bat hoac tat 2 cua so CMD.
echo ======================================================================
echo.
echo * Cua so nay se tu dong dong sau 2 giay...
ping 127.0.0.1 -n 3 >nul
exit /b 0
