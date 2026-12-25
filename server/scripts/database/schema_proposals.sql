-- ============================================================================
-- WebGIS Thai Nguyen - Hang doi yeu cau hieu chinh dia danh 1:25.000
-- Luong 3 buoc:
--   1. Dia chinh gui yeu cau (them / sua / xoa) -> cho_xu_ly
--   2. Ben xu ly dia danh xuat GeoJSON ve ArcGIS/QGIS -> dang_xu_ly
--   3. Quan tri danh dau da_xu_ly / tu_choi va cap nhat lo GeoJSON vao 7 bang goc
-- Khong bao gio ghi truc tiep vao 7 bang goc tu luong dia chinh.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS postgis;

-- 1. Bang de xuat hieu chinh 5 lop diem dia danh
CREATE TABLE IF NOT EXISTS de_xuat_hieu_chinh_diem (
    id              SERIAL PRIMARY KEY,
    source_table    VARCHAR(30) NOT NULL
        CHECK (source_table IN ('dan_cu', 'hanh_chinh', 'kx_diem', 'sv_diem', 'tv_diem')),
    object_id       INTEGER,
    loai_thao_tac   VARCHAR(10) NOT NULL
        CHECK (loai_thao_tac IN ('them', 'sua', 'xoa')),
    ma_xa           VARCHAR(20) REFERENCES xa(ma_xa) ON UPDATE CASCADE ON DELETE SET NULL,
    ten_hien_thi    VARCHAR(255),
    geom_cu         GEOMETRY(Point, 4326),
    geom_moi        GEOMETRY(Point, 4326),
    du_lieu_cu      JSONB,
    du_lieu_moi     JSONB,
    trang_thai      VARCHAR(20) NOT NULL DEFAULT 'cho_xu_ly'
        CHECK (trang_thai IN ('cho_xu_ly', 'dang_xu_ly', 'da_xu_ly', 'tu_choi')),
    ghi_chu         TEXT,
    ly_do_tu_choi   TEXT,
    nguoi_gui_id    INTEGER REFERENCES nguoi_dung(id) ON DELETE SET NULL,
    nguoi_gui       VARCHAR(100) NOT NULL DEFAULT 'Can bo dia chinh',
    nguoi_xu_ly     VARCHAR(100),
    ngay_tao        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ngay_cap_nhat   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_dx_diem_action_fields CHECK (
        (loai_thao_tac = 'them' AND object_id IS NULL AND geom_moi IS NOT NULL)
        OR (loai_thao_tac = 'sua' AND object_id IS NOT NULL)
        OR (loai_thao_tac = 'xoa' AND object_id IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_dx_diem_status_tbl ON de_xuat_hieu_chinh_diem(trang_thai, source_table);
CREATE INDEX IF NOT EXISTS idx_dx_diem_target ON de_xuat_hieu_chinh_diem(source_table, object_id);
CREATE INDEX IF NOT EXISTS idx_dx_diem_maxa ON de_xuat_hieu_chinh_diem(ma_xa);
CREATE INDEX IF NOT EXISTS idx_dx_diem_nguoi_gui_id ON de_xuat_hieu_chinh_diem(nguoi_gui_id);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_dx_diem_active_target
    ON de_xuat_hieu_chinh_diem (source_table, object_id)
    WHERE object_id IS NOT NULL AND trang_thai IN ('cho_xu_ly', 'dang_xu_ly');
CREATE INDEX IF NOT EXISTS sidx_dx_diem_geom_moi ON de_xuat_hieu_chinh_diem USING GIST (geom_moi);
CREATE INDEX IF NOT EXISTS sidx_dx_diem_geom_cu ON de_xuat_hieu_chinh_diem USING GIST (geom_cu);

-- 2. Bang de xuat hieu chinh 2 lop tuyen dia danh
CREATE TABLE IF NOT EXISTS de_xuat_tuyen (
    id              SERIAL PRIMARY KEY,
    source_table    VARCHAR(30) NOT NULL
        CHECK (source_table IN ('kx_tuyen', 'tv_tuyen')),
    object_id       INTEGER,
    loai_thao_tac   VARCHAR(10) NOT NULL
        CHECK (loai_thao_tac IN ('them', 'sua', 'xoa')),
    ma_xa           VARCHAR(20) REFERENCES xa(ma_xa) ON UPDATE CASCADE ON DELETE SET NULL,
    ten_hien_thi    VARCHAR(255),
    geom_cu         GEOMETRY(MultiLineString, 4326),
    geom_moi        GEOMETRY(MultiLineString, 4326),
    du_lieu_cu      JSONB,
    du_lieu_moi     JSONB,
    trang_thai      VARCHAR(20) NOT NULL DEFAULT 'cho_xu_ly'
        CHECK (trang_thai IN ('cho_xu_ly', 'dang_xu_ly', 'da_xu_ly', 'tu_choi')),
    ghi_chu         TEXT,
    ly_do_tu_choi   TEXT,
    nguoi_gui_id    INTEGER REFERENCES nguoi_dung(id) ON DELETE SET NULL,
    nguoi_gui       VARCHAR(100) NOT NULL DEFAULT 'Can bo dia chinh',
    nguoi_xu_ly     VARCHAR(100),
    ngay_tao        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ngay_cap_nhat   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_dx_tuyen_action_fields CHECK (
        (loai_thao_tac = 'them' AND object_id IS NULL AND geom_moi IS NOT NULL)
        OR (loai_thao_tac = 'sua' AND object_id IS NOT NULL)
        OR (loai_thao_tac = 'xoa' AND object_id IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_dx_tuyen_status_tbl ON de_xuat_tuyen(trang_thai, source_table);
CREATE INDEX IF NOT EXISTS idx_dx_tuyen_target ON de_xuat_tuyen(source_table, object_id);
CREATE INDEX IF NOT EXISTS idx_dx_tuyen_maxa ON de_xuat_tuyen(ma_xa);
CREATE INDEX IF NOT EXISTS idx_dx_tuyen_nguoi_gui_id ON de_xuat_tuyen(nguoi_gui_id);
CREATE UNIQUE INDEX IF NOT EXISTS uidx_dx_tuyen_active_target
    ON de_xuat_tuyen (source_table, object_id)
    WHERE object_id IS NOT NULL AND trang_thai IN ('cho_xu_ly', 'dang_xu_ly');
CREATE INDEX IF NOT EXISTS sidx_dx_tuyen_geom_moi ON de_xuat_tuyen USING GIST (geom_moi);
CREATE INDEX IF NOT EXISTS sidx_dx_tuyen_geom_cu ON de_xuat_tuyen USING GIST (geom_cu);

-- 3. Bang luu tru lich su ra soat de xuat (khong chua hinh hoc de giu ban do & hang doi gon nhe)
CREATE TABLE IF NOT EXISTS lich_su_de_xuat (
    id              SERIAL PRIMARY KEY,
    proposal_id     INTEGER,
    loai_de_xuat    VARCHAR(10) NOT NULL
        CHECK (loai_de_xuat IN ('points', 'lines')),
    source_table    VARCHAR(30) NOT NULL,
    object_id       INTEGER,
    loai_thao_tac   VARCHAR(10) NOT NULL
        CHECK (loai_thao_tac IN ('them', 'sua', 'xoa')),
    ma_xa           VARCHAR(20) REFERENCES xa(ma_xa) ON UPDATE CASCADE ON DELETE SET NULL,
    ten_hien_thi    VARCHAR(255),
    du_lieu_cu      JSONB,
    du_lieu_moi     JSONB,
    ket_qua         VARCHAR(20) NOT NULL
        CHECK (ket_qua IN ('da_cap_nhat', 'tu_choi')),
    batch_id        INTEGER,
    ghi_chu         TEXT,
    ly_do_tu_choi   TEXT,
    nguoi_gui_id    INTEGER REFERENCES nguoi_dung(id) ON DELETE SET NULL,
    nguoi_gui       VARCHAR(120) NOT NULL,
    nguoi_xu_ly     VARCHAR(120),
    nguoi_duyet_lo  VARCHAR(120),
    lng             DOUBLE PRECISION,
    lat             DOUBLE PRECISION,
    ngay_gui        TIMESTAMPTZ NOT NULL,
    ngay_xu_ly      TIMESTAMPTZ,
    ngay_luu_tru    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lich_su_dx_ket_qua ON lich_su_de_xuat(ket_qua, source_table);
CREATE INDEX IF NOT EXISTS idx_lich_su_dx_ngay ON lich_su_de_xuat(ngay_luu_tru DESC);
CREATE INDEX IF NOT EXISTS idx_lich_su_dx_nguoi_gui ON lich_su_de_xuat(nguoi_gui);
CREATE INDEX IF NOT EXISTS idx_lich_su_dx_nguoi_gui_id ON lich_su_de_xuat(nguoi_gui_id);
