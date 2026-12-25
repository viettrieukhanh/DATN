@echo off
title Don dep & Khoi dong lai WebGIS Thai Nguyen
color 0E

echo ======================================================================
echo       DON SACH DU LIEU THU NGHIEM & KHOI DONG LAI HE THONG
echo ======================================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong tim thay Node.js tren may tinh!
    echo Vui long cai dat Node.js tu https://nodejs.org truoc khi chay.
    echo.
    pause
    exit /b 1
)

echo  [SE XOA]
echo   - De xuat diem / tuyen (de_xuat_hieu_chinh_diem, de_xuat_tuyen)
echo   - Lich su ra soat & lo GeoJSON (lich_su_de_xuat, lo_cap_nhat_geojson)
echo   - Bang sao luu tam (_backup_*) & phien dang nhap dang treo
echo   - File tam trong server\uploads_staging\ & bo dem Vite (.vite\)
echo   - Bo dem RAM cua Backend & Frontend
echo.
echo  [GIU NGUYEN 100%%]
echo   - Tai khoan nguoi dung (nguoi_dung)
echo   - Toan bo du lieu ban do (7 lop dia danh, xa, tinh, duong_dong_muc)
echo   - Thu muc tiles\ va .backup\
echo ======================================================================
echo.

set /p CONFIRM=Nhap Y de xac nhan don sach va khoi dong lai (phim khac de huy): 
if /i not "%CONFIRM%"=="Y" (
    echo.
    echo Da huy thao tac. Khong co du lieu nao bi xoa.
    ping 127.0.0.1 -n 2 >nul
    exit /b 0
)

echo.
echo [1/3] Dang dung he thong de giai phong bo dem RAM va khoa file...
call "%~dp0DUNG_DU_AN.bat"
title Don dep & Khoi dong lai WebGIS Thai Nguyen
color 0E

echo.
echo [2/3] Dang don dep CSDL van hanh va bo dem tren o dia...
node "%~dp0server\scripts\database\clean_runtime.js"
if %errorlevel% neq 0 (
    echo.
    echo [LOI] Don dep that bai. Vui long kiem tra lai PostgreSQL va server\.env.
    pause
    exit /b 1
)

echo.
echo [3/3] Dang khoi dong lai Backend (3001) va Frontend (5173)...
call "%~dp0CHAY_DU_AN.bat"
exit /b %errorlevel%
