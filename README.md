# Hệ thống WebGIS Tra cứu Thông tin Địa lý & Giám sát Lớp phủ Rừng Tỉnh Thái Nguyên

Khung dự án được tái cấu trúc theo [KE_HOACH_PHAT_TRIEN_HE_THONG.md](KE_HOACH_PHAT_TRIEN_HE_THONG.md), sử dụng cơ sở dữ liệu PostgreSQL/PostGIS mới (`DATN_TN`).

## Cấu trúc thư mục chính

- `server/` — Backend `Node.js / Express` (cổng `3001`), kết nối `DATN_TN`, phục vụ REST API, `/tiles/*` và `/admin/`.
- `map/` — Frontend `React + TypeScript + Vite + MapLibre GL JS` (cổng `5173`).
- `admin/` — Phân hệ quản trị kiểm duyệt đề xuất chỉnh sửa điểm/tuyến (`/admin/`).
- `tiles/` — Thư mục chứa static tiles (`terrain/`, `slope/`, `elevation_bands/`, `forest/`).
- `DuLieuTongHop/` — Dữ liệu đầu vào gốc (ranh giới 92 xã, DEM/Slope, Sentinel-2, `.gdb` 1:25.000).
- `BaoCao/` — Đề cương ĐATN và sơ đồ kiến trúc/ERD (`BaoCao/diagrams/`).

## Chạy nhanh trên Windows

- Khởi chạy hệ thống: `CHAY_DU_AN.bat` (Frontend: `http://localhost:5173`, Backend/Admin: `http://localhost:3001/admin`).
- Dừng hệ thống: `DUNG_DU_AN.bat`.
- Đồng bộ & triển khai sang điện thoại: `DEPLOY_SANG_DIEN_THOAI.bat`, `DONG_BO_DB_SANG_DIEN_THOAI.bat`, `NGROK_DIEN_THOAI.bat`.
