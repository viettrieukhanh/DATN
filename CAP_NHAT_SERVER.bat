@echo off
title Nap code moi ^& Khoi dong lai Server WebGIS Thai Nguyen
setlocal EnableDelayedExpansion
color 0B

:: Tu dong xin quyen Administrator (can de Stop/Start Task Scheduler duoi SYSTEM)
net session >nul 2>nul
if %errorlevel% neq 0 (
    echo [THONG BAO] Dang xin quyen Administrator...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b 0
)

cd /d "%~dp0"
set "ROOT=%~dp0"
set "TASK_NAME=WebGIS-ThaiNguyen-Server"
set "PATH=C:\Program Files\nodejs;C:\Program Files\Git\cmd;%PATH%"

echo ======================================================================
echo       NAP CODE CUC BO ^& KHOI DONG LAI SERVER WEBGIS THAI NGUYEN
echo ======================================================================
echo.

:: 1. Build Frontend production tu code hien tai tren may (map/dist)
echo [1/3] Dang build Frontend (map/dist)...
call npm.cmd --prefix "%ROOT%map" run build
if %errorlevel% neq 0 (
    echo [LOI] Build Frontend that bai! Server cu van giu nguyen.
    pause
    exit /b 1
)
echo.

:: 2. Restart Task Scheduler WebGIS-ThaiNguyen-Server de nap code Backend moi
echo [2/3] Dang khoi dong lai tac vu %TASK_NAME%...
powershell -NoProfile -Command "$t = Get-ScheduledTask -TaskName '%TASK_NAME%' -ErrorAction SilentlyContinue; if ($t) { Stop-ScheduledTask -TaskName '%TASK_NAME%' -ErrorAction SilentlyContinue }"
ping 127.0.0.1 -n 3 >nul
powershell -NoProfile -Command "$procs = Get-CimInstance Win32_Process -Filter 'Name=''node.exe'''; foreach ($p in $procs) { if ($p.CommandLine -match 'server\.js') { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }"
ping 127.0.0.1 -n 2 >nul
powershell -NoProfile -Command "$t = Get-ScheduledTask -TaskName '%TASK_NAME%' -ErrorAction SilentlyContinue; if ($t) { Start-ScheduledTask -TaskName '%TASK_NAME%' } else { Write-Host '[CANH BAO] Khong tim thay Task %TASK_NAME%'; exit 2 }"
if %errorlevel% neq 0 (
    echo [LOI] Khong khoi dong duoc Task %TASK_NAME%.
    pause
    exit /b 1
)
echo.

:: 3. Kiem tra /health
echo [3/3] Dang cho server san sang va kiem tra /health...
powershell -NoProfile -Command "$ok=$false; for ($i=0; $i -lt 15; $i++) { Start-Sleep -Seconds 1; try { $r = Invoke-WebRequest -Uri 'http://localhost:3001/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { Write-Host '[OK] /health ->' $r.Content; $ok=$true; break } } catch {} }; if (-not $ok) { Write-Host '[LOI] Server chua phan hoi /health! Kiem tra D:\DATN\logs\server.err.log'; exit 1 }"
set "HC=%errorlevel%"

echo.
echo ======================================================================
if "%HC%"=="0" (
    echo [XONG] Da nap code moi va server chay on dinh!
    echo   - Noi bo:   http://localhost:3001
    echo   - Internet: https://viettrieukhanh.tech
    echo   - Log:      D:\DATN\logs\server.log
) else (
    echo [CANH BAO] Kiem tra health that bai. Xem D:\DATN\logs\server.err.log
)
echo ======================================================================
pause
exit /b %HC%
