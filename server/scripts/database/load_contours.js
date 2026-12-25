const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
const { Pool } = require('pg');

function resolvePgTool(toolName) {
  const exe = process.platform === 'win32' ? `${toolName}.exe` : toolName;
  if (process.env.PG_BIN_DIR) {
    const candidate = path.join(process.env.PG_BIN_DIR, exe);
    if (fs.existsSync(candidate)) return candidate;
  }
  if (process.platform === 'win32') {
    const winDefault = path.join('C:\\Program Files\\PostgreSQL\\18\\bin', exe);
    if (fs.existsSync(winDefault)) return winDefault;
  }
  return exe;
}

const SHP2PGSQL = resolvePgTool('shp2pgsql');
const PSQL = resolvePgTool('psql');
const SHP_PATH = path.resolve(__dirname, '..', '..', '..', 'DuLieuTongHop', 'DATA', 'XuLyData', 'Raster', 'CaoDo_ThaiNguyen.shp');
const MAJOR_STEP_M = 200;

function streamShpToRawTable() {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(SHP_PATH)) {
      return reject(new Error(`Không tìm thấy file: ${SHP_PATH}`));
    }
    const dbHost = process.env.DB_HOST || 'localhost';
    const dbPort = String(process.env.DB_PORT || 5432);
    const dbName = process.env.DB_NAME || 'DATN_TN';
    const dbUser = process.env.DB_USER || 'postgres';

    let settled = false;
    const failOnce = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const shp = spawn(SHP2PGSQL, ['-s', '3857:4326', '-D', '-c', '-W', 'UTF-8', SHP_PATH, 'duong_dong_muc_raw']);
    const psql = spawn(PSQL, ['-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', dbPort, '-U', dbUser, '-d', dbName, '-q'], {
      env: { ...process.env, PGPASSWORD: process.env.DB_PASSWORD || '' }
    });

    shp.on('error', (err) => {
      psql.kill();
      failOnce(new Error(`Không chạy được ${SHP2PGSQL}: ${err.message}`));
    });
    psql.on('error', (err) => {
      shp.kill();
      failOnce(new Error(`Không chạy được ${PSQL}: ${err.message}`));
    });
    psql.stdin.on('error', () => { /* handled via close/error codes */ });
    shp.stdout.pipe(psql.stdin);

    let shpErr = '';
    let psqlErr = '';
    shp.stderr.on('data', (d) => { shpErr += d.toString(); });
    psql.stderr.on('data', (d) => { psqlErr += d.toString(); });

    let shpCode = null;
    let psqlCode = null;
    const maybeDone = () => {
      if (settled || shpCode === null || psqlCode === null) return;
      if (psqlCode !== 0) return failOnce(new Error(`psql exited ${psqlCode}: ${psqlErr || shpErr}`));
      if (shpCode !== 0) return failOnce(new Error(`shp2pgsql exited ${shpCode}: ${shpErr}`));
      settled = true;
      resolve();
    };
    shp.on('close', (code) => { shpCode = code; maybeDone(); });
    psql.on('close', (code) => { psqlCode = code; maybeDone(); });
  });
}

(async () => {
  const t0 = Date.now();
  console.log('1/3 Đang nạp CaoDo_ThaiNguyen.shp (EPSG:3857 -> EPSG:4326) vào bảng tạm...');
  const pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME || 'DATN_TN',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD
  });

  try {
    await pool.query('DROP TABLE IF EXISTS duong_dong_muc_raw');
    await pool.query('DROP TABLE IF EXISTS duong_dong_muc_new');
    await streamShpToRawTable();
    console.log('2/3 Đang chuẩn hóa bảng duong_dong_muc_new, tạo index GiST & hoán đổi nguyên tử...');
    await pool.query(`
      CREATE TABLE duong_dong_muc_new (
        id        SERIAL PRIMARY KEY,
        source_id BIGINT,
        contour   DOUBLE PRECISION NOT NULL,
        is_major  BOOLEAN NOT NULL,
        geom      GEOMETRY(MultiLineString, 4326) NOT NULL
      );
      INSERT INTO duong_dong_muc_new (source_id, contour, is_major, geom)
      SELECT id, contour, (MOD(ROUND(contour)::int, ${MAJOR_STEP_M}) = 0), ST_Multi(geom)
      FROM duong_dong_muc_raw
      WHERE geom IS NOT NULL AND contour IS NOT NULL;
      DROP TABLE duong_dong_muc_raw;
      CREATE INDEX sidx_duong_dong_muc_new_geom ON duong_dong_muc_new USING GIST (geom);
      CREATE INDEX idx_duong_dong_muc_new_major ON duong_dong_muc_new(is_major, contour);
      ANALYZE duong_dong_muc_new;
    `);
    await pool.query(`
      BEGIN;
      DROP TABLE IF EXISTS duong_dong_muc;
      ALTER TABLE duong_dong_muc_new RENAME TO duong_dong_muc;
      ALTER INDEX sidx_duong_dong_muc_new_geom RENAME TO sidx_duong_dong_muc_geom;
      ALTER INDEX idx_duong_dong_muc_new_major RENAME TO idx_duong_dong_muc_major;
      COMMIT;
    `);

    const stats = await pool.query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE is_major)::int AS major,
        MIN(contour) AS min_m,
        MAX(contour) AS max_m
      FROM duong_dong_muc
    `);
    console.log(`3/3 Hoàn tất trong ${((Date.now() - t0) / 1000).toFixed(1)}s:`, stats.rows[0]);
  } finally {
    await pool.end();
  }
})().catch((err) => {
  console.error('LOI:', err.message);
  process.exit(1);
});
