-- ============================================================================
-- Migration v4 (idempotent):
--   1. Partial unique index chong tao trung de xuat dang mo (cho_xu_ly / dang_xu_ly)
--   2. Bo sung toa do nhe (lng, lat) cho lich_su_de_xuat de xem lai vi tri tren ban do
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS uidx_dx_diem_active_target
    ON de_xuat_hieu_chinh_diem (source_table, object_id)
    WHERE object_id IS NOT NULL AND trang_thai IN ('cho_xu_ly', 'dang_xu_ly');

CREATE UNIQUE INDEX IF NOT EXISTS uidx_dx_tuyen_active_target
    ON de_xuat_tuyen (source_table, object_id)
    WHERE object_id IS NOT NULL AND trang_thai IN ('cho_xu_ly', 'dang_xu_ly');

ALTER TABLE lich_su_de_xuat
    ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;

ALTER TABLE lich_su_de_xuat
    ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
