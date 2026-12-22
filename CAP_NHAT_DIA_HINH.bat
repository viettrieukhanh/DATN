@echo off
title Cap nhat Dia hinh (DEM va Slope) - WebGIS Thai Nguyen
color 0E

echo ======================================================================
echo    TIEN TRINH TRICH XUAT VA CAP NHAT DIA HINH (DEM VA SLOPE)
echo ======================================================================
echo  Nguon DEM:   DuLieuTongHop\ThaiNguyen_34Tinh_DEM_SRTM_30m.tif
echo  Nguon Slope: DuLieuTongHop\SlopeThaiNguyen.tif
echo ======================================================================
echo.

:: 1. Kiem tra Python va Node.js
where python >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong tim thay Python tren may tinh!
    pause
    exit /b 1
)

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong tim thay Node.js tren may tinh!
    pause
    exit /b 1
)

:: 2. Chay trich xuat Raster tu ranh gioi PostGIS va luu truc tiep PostgreSQL
echo [*] Dang trich xuat DEM/Slope va cap nhat truc tiep vao PostgreSQL...
cd /d "%~dp0server"
node scripts\database\update_terrain_db.js

if %errorlevel% neq 0 (
    echo.
    echo [CANH BAO] Cap nhat dia hinh gap loi. Vui long kiem tra Python (geopandas, rasterstats) va ket noi PostgreSQL.
    echo.
    pause
    exit /b 1
)

echo.
echo ======================================================================
echo  CAP NHAT DIA HINH VA TINH RUI RO HOAN TAT!
echo ======================================================================
echo.
pause
