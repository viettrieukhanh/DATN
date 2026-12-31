@echo off
title Dung He thong WebGIS Thai Nguyen
color 0C

echo ======================================================================
echo           DUNG HE THONG WEBGIS THAI NGUYEN (PORTS 3001 VA 5173)
echo ======================================================================
echo.

echo Dang kiem tra tac vu nen Task Scheduler (WebGIS-ThaiNguyen-Server)...
powershell -NoProfile -Command "$t = Get-ScheduledTask -TaskName 'WebGIS-ThaiNguyen-Server' -ErrorAction SilentlyContinue; if ($t -and $t.State -eq 'Running') { try { Stop-ScheduledTask -TaskName 'WebGIS-ThaiNguyen-Server' -ErrorAction Stop; Write-Host '[OK] Da dung Task WebGIS-ThaiNguyen-Server.' } catch { Write-Host '[CANH BAO] Khong du quyen dung Task WebGIS-ThaiNguyen-Server. Hay chay DUNG_DU_AN.bat bang Run as administrator, neu khong watchdog se tu bat lai sau 5 giay!' } }"

echo Dang dong cua so Backend va Frontend cu (ke ca tren Windows Terminal)...
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'cmd.exe' -and $_.CommandLine -match 'WebGIS (Backend Server|Frontend Map|Frontend Preview)' } | ForEach-Object { taskkill /f /t /pid $_.ProcessId | Out-Null }" >nul 2>nul

echo Dang giai phong cong 3001 va 3002 (Backend Server)...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :3001 ^| findstr LISTENING') do (
    taskkill /f /t /pid %%a >nul 2>nul
)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :3002 ^| findstr LISTENING') do (
    taskkill /f /t /pid %%a >nul 2>nul
)

echo Dang giai phong cong 5173 (Frontend Vite Map)...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :5173 ^| findstr LISTENING') do (
    taskkill /f /t /pid %%a >nul 2>nul
)

echo.
echo ======================================================================
echo [OK] Da dung va giai phong thanh cong toan bo tien trinh cua du an.
echo ======================================================================
echo.
ping 127.0.0.1 -n 3 >nul
exit /b 0
