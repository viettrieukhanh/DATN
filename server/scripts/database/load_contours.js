const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
const { Pool } = require('pg');

const SHP2PGSQL = 'C:\\Program Files\\PostgreSQL\\18\\bin\\shp2pgsql.exe';
const PSQL = 'C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe';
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

    const shp = spawn(SHP2PGSQL, ['-s', '3857:4326', '-D', '-c', '-W', 'UTF-8', SHP_PATH, 'duong_dong_muc_raw']);
    const psql = spawn(PSQL, ['-v', 'ON_ERROR_STOP=1', '-h', dbHost, '-p', dbPort, '-U', dbUser, '-d', dbName, '-q'], {
      env: { ...process.env, PGPASSWORD: process.env.DB_PASSWORD || '' }
    });

    psql.stdin.on('error', () => { /* handled via close codes */ });
    shp.stdout.pipe(psql.stdin);

    let shpErr = '';
    let psqlErr = '';
    shp.stderr.on('data', (d) => { shpErr += d.toString(); });
    psql.stderr.on('data', (d) => { psqlErr += d.toString(); });

    let shpCode = null;
    let psqlCode = null;
    const maybeDone = () => {
      if (shpCode === null || psqlCode === null) return;
      if (psqlCode !== 0) return reject(new Error(`psql exited ${psqlCode}: ${psqlErr || shpErr}`));
      if (shpCode !== 0) return reject(new Error(`shp2pgsql exited ${shpCode}: ${shpErr}`));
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
    await streamShpToRawTable();
    console.log('2/3 Đang chuẩn hóa bảng duong_dong_muc & tạo index GiST...');
    await pool.query(`
      DROP TABLE IF EXISTS duong_dong_muc;
      CREATE TABLE duong_dong_muc (
        id        SERIAL PRIMARY KEY,
        source_id BIGINT,
        contour   DOUBLE PRECISION NOT NULL,
        is_major  BOOLEAN NOT NULL,
        geom      GEOMETRY(MultiLineString, 4326) NOT NULL
      );
      INSERT INTO duong_dong_muc (source_id, contour, is_major, geom)
      SELECT id, contour, (MOD(ROUND(contour)::int, ${MAJOR_STEP_M}) = 0), ST_Multi(geom)
      FROM duong_dong_muc_raw
      WHERE geom IS NOT NULL AND contour IS NOT NULL;
      DROP TABLE duong_dong_muc_raw;
      CREATE INDEX sidx_duong_dong_muc_geom ON duong_dong_muc USING GIST (geom);
      CREATE INDEX idx_duong_dong_muc_major ON duong_dong_muc(is_major, contour);
      ANALYZE duong_dong_muc;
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
