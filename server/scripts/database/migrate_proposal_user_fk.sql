-- ============================================================================
-- Migration: Bo sung khoa ngoai nguoi_gui_id (ON DELETE SET NULL) cho 3 bang
-- de xuat & lich su de tranh gan nham du lieu khi xoa / trung ho ten tai khoan.
-- Chay nhieu lan an toan (idempotent).
-- ============================================================================

ALTER TABLE de_xuat_hieu_chinh_diem
    ADD COLUMN IF NOT EXISTS nguoi_gui_id INTEGER REFERENCES nguoi_dung(id) ON DELETE SET NULL;

ALTER TABLE de_xuat_tuyen
    ADD COLUMN IF NOT EXISTS nguoi_gui_id INTEGER REFERENCES nguoi_dung(id) ON DELETE SET NULL;

ALTER TABLE lich_su_de_xuat
    ADD COLUMN IF NOT EXISTS nguoi_gui_id INTEGER REFERENCES nguoi_dung(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_dx_diem_nguoi_gui_id ON de_xuat_hieu_chinh_diem(nguoi_gui_id);
CREATE INDEX IF NOT EXISTS idx_dx_tuyen_nguoi_gui_id ON de_xuat_tuyen(nguoi_gui_id);
CREATE INDEX IF NOT EXISTS idx_lich_su_dx_nguoi_gui_id ON lich_su_de_xuat(nguoi_gui_id);

-- Backfill an toan: chi dien nguoi_gui_id khi ho_ten khop DUY NHAT 1 tai khoan
WITH unique_users AS (
    SELECT ho_ten, MIN(id) AS id
    FROM nguoi_dung
    GROUP BY ho_ten
    HAVING COUNT(*) = 1
)
UPDATE de_xuat_hieu_chinh_diem p
SET nguoi_gui_id = u.id
FROM unique_users u
WHERE p.nguoi_gui_id IS NULL AND p.nguoi_gui = u.ho_ten;

WITH unique_users AS (
    SELECT ho_ten, MIN(id) AS id
    FROM nguoi_dung
    GROUP BY ho_ten
    HAVING COUNT(*) = 1
)
UPDATE de_xuat_tuyen p
SET nguoi_gui_id = u.id
FROM unique_users u
WHERE p.nguoi_gui_id IS NULL AND p.nguoi_gui = u.ho_ten;

WITH unique_users AS (
    SELECT ho_ten, MIN(id) AS id
    FROM nguoi_dung
    GROUP BY ho_ten
    HAVING COUNT(*) = 1
)
UPDATE lich_su_de_xuat h
SET nguoi_gui_id = u.id
FROM unique_users u
WHERE h.nguoi_gui_id IS NULL AND h.nguoi_gui = u.ho_ten;
