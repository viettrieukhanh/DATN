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

- Khởi chạy Dev local: `CHAY_DU_AN.bat` (Frontend: `http://localhost:5173`, Backend/Admin: `http://localhost:3001/admin`, tự reload cả FE & BE).
- Dừng hệ thống: `DUNG_DU_AN.bat`.
- Chia sẻ internet (Production, Cloudflare cố định/tạm, Ngrok dự phòng): `CHIA_SE.bat`.

## Cập nhật mới nhất

*(Giữ tối đa **10 mốc gần nhất**, xem toàn bộ lịch sử tại [GitHub Commits](https://github.com/viettrieukhanh/DATN/commits/main).)*

- **2026-12-31** — Xây dựng cổng quản trị React (`/admin`, `/xu-ly`, `/phe-duyet`) và phân tích rừng `/kiem-lam` (chuỗi 2017–2025, điểm nóng, vùng đệm địa danh); bổ sung mặt cắt cao độ, `ToolsRibbon`, đổi mật khẩu, chuẩn hóa 5 vai trò nội bộ (bỏ `x-admin-key`), script nạp thống kê & vận hành/sao lưu Windows (`37/37` test).
- **2026-12-25** — Nâng cấp WebSocket phiên tức thì (`/ws/session`), xuất Shapefile (`.zip`) chuẩn ArcGIS, khóa FK `nguoi_gui_id` & tọa độ lịch sử, tối ưu bảo mật/hiệu năng/GeoJSON 1 transaction, tách `admin.js`/`admin.css` offline và dọn script điện thoại/bot Telegram (30/30 test).
- **2026-12-25** — Bổ sung mục **Cập nhật mới nhất** (tối đa 10 mốc) trong `README.md` và quy ước cập nhật khi commit trong `AGENTS.md`.
- **2026-12-25** — Hợp nhất hướng dẫn cài đặt máy mới trong [SETUP.md](SETUP.md) (DB `DATN_TN`, 5 tài khoản nội bộ, 23/23 test, lệnh chép/clone plugin AI).
- **2026-12-25** — Vẽ lại 3 sơ đồ [Use Case, ERD & Luồng xử lý](BaoCao/diagrams/) theo kiến trúc MVT, RBAC 6 vai trò và duyệt lô 2 cấp mới nhất.
- **2026-12-25** — Đóng gói plugin `critical` + 3 skill cục bộ vào `skills/` và chốt [SKILLS.md](SKILLS.md) chỉ giữ 15 plugin đang bật (kèm `diagram-design`).
- **2026-12-25** — Nâng cấp công cụ chỉnh sửa/đo đạc bản đồ (`EditToolbar`, `MeasureToolbar`, `BatchPreviewBar`, `PlaceListDrawer`), xác thực 1 phiên đơn qua SSE, giám sát server (`monitor.js`, `monitor_bot.js`) và gộp script vận hành (`CHIA_SE.bat`, `DIEN_THOAI.bat`, `DON_DEP.bat`).
- **2026-12-22** — Khởi tạo mã nguồn nền WebGIS Thái Nguyên (Vector Tiles MVT, luồng đề xuất, phân quyền, đường đồng mức, Map4D) và tài liệu `SETUP.md`.
