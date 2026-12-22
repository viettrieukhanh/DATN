@echo off
title Chia se WebGIS Thai Nguyen (Link Co Dinh Ngrok)
color 0A

echo ======================================================================
echo    CHIA SE WEBGIS THAI NGUYEN (TEN MIEN CO DINH VINH VIEN)
echo ======================================================================
echo.

:: 1. Kiem tra xem Port 5173 da bat chua
netstat -ano | findstr :5173 | findstr LISTENING >nul 2>nul
if %errorlevel% equ 0 goto CHECK_NGROK

echo [THONG BAO] He thong WebGIS chua bat. Dang tu dong khoi dong...
start "WebGIS Starter" /D "%~dp0" cmd /c "%~dp0CHAY_DU_AN.bat"
echo Vui long cho 5 giay de he thong san sang...
ping 127.0.0.1 -n 6 >nul

:CHECK_NGROK
:: 2. Tim duong dan thuc thi ngrok trong PATH, thu muc du an hoac WindowsApps
set "NGROK_BIN="

where ngrok >nul 2>nul
if %errorlevel% equ 0 (
    set "NGROK_BIN=ngrok"
    goto RUN_NGROK
)

if exist "%~dp0ngrok.exe" (
    set "NGROK_BIN=%~dp0ngrok.exe"
    goto RUN_NGROK
)

if exist "%LOCALAPPDATA%\Microsoft\WindowsApps\ngrok.exe" (
    set "NGROK_BIN=%LOCALAPPDATA%\Microsoft\WindowsApps\ngrok.exe"
    goto RUN_NGROK
)

echo [CANH BAO] Khong tim thay ngrok!
echo Vui long kiem tra lai cai dat ngrok tren may.
echo.
pause
exit /b 1

:RUN_NGROK
echo ======================================================================
echo  DANG KET NOI VAO TEN MIEN CO DINH...
echo ======================================================================
echo.
echo   ^>^> BAN DO WEBGIS:    https://glacier-wimp-frayed.ngrok-free.dev
echo   ^>^> TRANG QUAN TRI:   https://glacier-wimp-frayed.ngrok-free.dev/admin
echo.
echo ======================================================================
echo  (Giu nguyen cua so nay de duy tri ket noi chia se)
echo ======================================================================
echo.
"%NGROK_BIN%" http --url=glacier-wimp-frayed.ngrok-free.dev 5173

echo.
echo Da dung chia se WebGIS.
pause
