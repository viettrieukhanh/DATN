-- ============================================================================
-- WebGIS Thai Nguyen - Phan quyen nguoi dung & Lo cap nhat GeoJSON cho duyet
-- Khong co dang ky cong khai: chi quan_tri tao / khoa tai khoan.
-- Vai tro (khach chua dang nhap la mac dinh chi xem, khong cap tai khoan):
--   - kiem_lam  : chuyen trach lop phu rung / mat cat
--   - dia_chinh : gui yeu cau them/sua/xoa vao 2 bang de xuat
--   - bien_tap  : tiep thu/tu choi de xuat le, xuat ve ArcGIS/QGIS, nop lo .geojson
--   - quan_ly   : doi chieu & phe duyet cuoi cung lo .geojson cap nhat CSDL goc
--   - quan_tri  : quan tri he thong, tai khoan & giam sat CSDL
-- ============================================================================

CREATE TABLE IF NOT EXISTS nguoi_dung (
    id            SERIAL PRIMARY KEY,
    username      VARCHAR(50) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    ho_ten        VARCHAR(120) NOT NULL,
    vai_tro       VARCHAR(20) NOT NULL
        CHECK (vai_tro IN ('dia_chinh', 'kiem_lam', 'bien_tap', 'quan_ly', 'quan_tri')),
    ma_xa         VARCHAR(20) REFERENCES xa(ma_xa) ON UPDATE CASCADE ON DELETE SET NULL,
    trang_thai        VARCHAR(20) NOT NULL DEFAULT 'hoat_dong'
        CHECK (trang_thai IN ('hoat_dong', 'khoa')),
    active_session_id VARCHAR(64),
    session_last_seen TIMESTAMPTZ,
    ngay_tao          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ngay_cap_nhat     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_nguoi_dung_role ON nguoi_dung(vai_tro, trang_thai);

CREATE TABLE IF NOT EXISTS lo_cap_nhat_geojson (
    id              SERIAL PRIMARY KEY,
    source_table    VARCHAR(30) NOT NULL
        CHECK (source_table IN ('dan_cu', 'hanh_chinh', 'kx_diem', 'sv_diem', 'tv_diem', 'kx_tuyen', 'tv_tuyen')),
    file_name       VARCHAR(255) NOT NULL,
    stored_file     VARCHAR(255) NOT NULL,
    so_dong_cu      INTEGER NOT NULL DEFAULT 0,
    so_dong_moi     INTEGER NOT NULL DEFAULT 0,
    thieu_maxa      INTEGER NOT NULL DEFAULT 0,
    ghi_chu         TEXT,
    trang_thai      VARCHAR(20) NOT NULL DEFAULT 'cho_duyet'
        CHECK (trang_thai IN ('cho_duyet', 'da_duyet', 'tu_choi')),
    ly_do_tu_choi   TEXT,
    nguoi_gui_id    INTEGER REFERENCES nguoi_dung(id) ON DELETE SET NULL,
    nguoi_gui       VARCHAR(120) NOT NULL,
    nguoi_duyet_id  INTEGER REFERENCES nguoi_dung(id) ON DELETE SET NULL,
    nguoi_duyet     VARCHAR(120),
    ngay_tao        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ngay_duyet      TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_lo_cap_nhat_status ON lo_cap_nhat_geojson(trang_thai, source_table);
