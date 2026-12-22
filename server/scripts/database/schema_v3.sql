-- ============================================================================
-- WebGIS 3D Thai Nguyen - Tra cuu dia danh 1:25.000 & Giam sat lop phu rung
-- Luoc do PostgreSQL / PostGIS v3 (Khoi tao phan nen hanh chinh: tinh, xa)
-- Cac bang dia_hinh, lop_phu_rung_nam, dia_danh_diem, dia_danh_tuyen va
-- hang doi de xuat se duoc bo sung khi nap du lieu dau vao.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. Bang cap tinh (Ma tinh: '19' - Thai Nguyen)
CREATE TABLE IF NOT EXISTS tinh (
    ma_tinh        VARCHAR(20) PRIMARY KEY,
    ten_tinh       VARCHAR(150) NOT NULL,
    so_xa          INTEGER NOT NULL DEFAULT 0,
    dien_tich_km2  NUMERIC(12, 2) NOT NULL DEFAULT 0,
    created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Bang ranh gioi hanh chinh cap xa (92 xa/phuong sau sap nhap)
CREATE TABLE IF NOT EXISTS xa (
    ma_xa          VARCHAR(20) PRIMARY KEY,
    ma_tinh        VARCHAR(20) NOT NULL DEFAULT '19',
    ten_xa         VARCHAR(150) NOT NULL,
    dien_tich_km2  NUMERIC(12, 2) NOT NULL DEFAULT 0,
    tru_so         VARCHAR(255),
    sap_nhap_tu    TEXT,
    geom           GEOMETRY(MultiPolygon, 4326) NOT NULL,
    CONSTRAINT fk_xa_tinh FOREIGN KEY (ma_tinh) REFERENCES tinh(ma_tinh) ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_xa_geom ON xa USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_xa_ma_tinh ON xa(ma_tinh);
