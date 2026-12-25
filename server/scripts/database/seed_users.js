const crypto = require('crypto');
const fs = require('fs');
require('dotenv').config({ path: 'd:/DATN/server/.env' });
const { Pool } = require('pg');
const { hashPassword } = require('../../utils/authToken');

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'DATN_TN',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD
});

const INITIAL_ACCOUNTS = [
  { username: 'admin', ho_ten: 'Quản trị viên hệ thống', vai_tro: 'quan_tri' },
  { username: 'quanly', ho_ten: 'Cán bộ quản lý (Lãnh đạo)', vai_tro: 'quan_ly' },
  { username: 'bientap', ho_ten: 'Cán bộ xử lý địa danh', vai_tro: 'bien_tap' },
  { username: 'diachinh', ho_ten: 'Cán bộ địa chính', vai_tro: 'dia_chinh' },
  { username: 'kiemlam', ho_ten: 'Cán bộ kiểm lâm', vai_tro: 'kiem_lam' }
];

const MIGRATE_ROLES_AND_BATCHES_SQL = `
  DO $$
  DECLARE
    c_name text;
  BEGIN
    SELECT conname INTO c_name
    FROM pg_constraint
    WHERE conrelid = 'nguoi_dung'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%vai_tro%';
    IF c_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE nguoi_dung DROP CONSTRAINT %I', c_name);
    END IF;
    ALTER TABLE nguoi_dung
      ADD CONSTRAINT nguoi_dung_vai_tro_check
      CHECK (vai_tro IN ('dia_chinh', 'kiem_lam', 'bien_tap', 'quan_ly', 'quan_tri', 'giao_vien'));

    ALTER TABLE nguoi_dung ADD COLUMN IF NOT EXISTS active_session_id VARCHAR(64);
    ALTER TABLE nguoi_dung ADD COLUMN IF NOT EXISTS session_last_seen TIMESTAMPTZ;
  END $$;
`;

(async () => {
  const schemaSql = fs.readFileSync('d:/DATN/server/scripts/database/schema_auth.sql', 'utf8');
  await pool.query(schemaSql);
  await pool.query(MIGRATE_ROLES_AND_BATCHES_SQL);

  const customPass = typeof process.env.SEED_PASSWORD === 'string' && process.env.SEED_PASSWORD.trim()
    ? process.env.SEED_PASSWORD.trim()
    : null;

  console.log('=== KHOI TAO TAI KHOAN NGUOI DUNG (DATN_TN) ===');
  for (const acc of INITIAL_ACCOUNTS) {
    const exists = await pool.query('SELECT id FROM nguoi_dung WHERE username = $1', [acc.username]);
    if (exists.rows.length > 0) {
      console.log(`- Bo qua "${acc.username}" (da ton tai)`);
      continue;
    }
    const plainPass = customPass || crypto.randomBytes(9).toString('base64url');
    const hash = hashPassword(plainPass);
    await pool.query(
      `INSERT INTO nguoi_dung (username, password_hash, ho_ten, vai_tro) VALUES ($1, $2, $3, $4)`,
      [acc.username, hash, acc.ho_ten, acc.vai_tro]
    );
    console.log(`+ Tao "${acc.username}" (${acc.vai_tro}) | Mat khau tam: ${plainPass}`);
  }
  console.log('Luu y: Doi mat khau trong /admin sau khi dang nhap lan dau.');
  await pool.end();
})().catch((err) => {
  console.error('LOI:', err.message);
  process.exit(1);
});
