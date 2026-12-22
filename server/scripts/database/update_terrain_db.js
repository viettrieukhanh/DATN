/**
 * update_terrain_db.js
 * Đọc ranh giới xã trực tiếp từ PostgreSQL (bảng xa), chạy extract_terrain.py
 * qua thư mục tạm của hệ điều hành (os.tmpdir) để trích xuất DEM/Slope từ GeoTIFF
 * rồi lưu thẳng vào bảng dia_hinh và cập nhật View chi_so_rui_ro.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createPool } = require('../../config/db');
const { applyRiskView } = require('../../apply_formulas');

async function updateTerrain() {
  console.log('======================================================================');
  console.log('   CẬP NHẬT ĐỊA HÌNH (DEM & SLOPE) TRỰC TIẾP VÀO POSTGRESQL');
  console.log('======================================================================');

  const pool = createPool();
  const client = await pool.connect();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'thainguyen-terrain-'));
  const tempGeoJsonPath = path.join(tempDir, 'communes.geojson');
  const tempResultPath = path.join(tempDir, 'terrain_result.json');
  const extractScriptPath = path.join(__dirname, 'extract_terrain.py');

  let committed = false;

  try {
    console.log('[1/4] Đang xuất ranh giới xã trực tiếp từ bảng xa (PostgreSQL)...');
    const geoRes = await client.query(`
      SELECT jsonb_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE(jsonb_agg(
          jsonb_build_object(
            'type', 'Feature',
            'geometry', ST_AsGeoJSON(geom)::jsonb,
            'properties', jsonb_build_object('ma_xa', ma_xa, 'ten_xa', ten_xa)
          )
        ), '[]'::jsonb)
      ) AS geojson
      FROM xa
      WHERE geom IS NOT NULL;
    `);

    const geojson = geoRes.rows[0]?.geojson;
    if (!geojson || !Array.isArray(geojson.features) || geojson.features.length === 0) {
      throw new Error('Không tìm thấy dữ liệu hình học xã hợp lệ trong bảng xa.');
    }
    fs.writeFileSync(tempGeoJsonPath, JSON.stringify(geojson), 'utf8');
    console.log(`      -> Đã lấy ${geojson.features.length} xã/phường từ PostgreSQL.`);

    console.log('[2/4] Đang trích xuất DEM & Slope từ ảnh Raster qua Python...');
    execFileSync('python', [extractScriptPath, tempGeoJsonPath, tempResultPath], {
      stdio: 'inherit'
    });

    const data = JSON.parse(fs.readFileSync(tempResultPath, 'utf8'));
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Không có bản ghi địa hình nào được trích xuất.');
    }

    console.log('[3/4] Đang lưu dữ liệu vào bảng dia_hinh trong Transaction...');
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS dia_hinh (
        ma_xa VARCHAR(20) PRIMARY KEY REFERENCES xa(ma_xa) ON DELETE CASCADE,
        do_cao FLOAT DEFAULT 0,
        do_doc FLOAT DEFAULT 0,
        loai_dia_hinh VARCHAR(50) DEFAULT 'trung_du'
      );
    `);

    const maXas = data.map((item) => item.ma_xa);
    const doCaos = data.map((item) => item.do_cao);
    const doDocs = data.map((item) => item.do_doc);
    const loaiDiaHinhs = data.map((item) => item.loai_dia_hinh);

    await client.query(
      `
      INSERT INTO dia_hinh (ma_xa, do_cao, do_doc, loai_dia_hinh)
      SELECT u.ma_xa, u.do_cao, u.do_doc, u.loai_dia_hinh
      FROM UNNEST($1::varchar[], $2::float8[], $3::float8[], $4::varchar[])
        AS u(ma_xa, do_cao, do_doc, loai_dia_hinh)
      ON CONFLICT (ma_xa) DO UPDATE SET
        do_cao = EXCLUDED.do_cao,
        do_doc = EXCLUDED.do_doc,
        loai_dia_hinh = EXCLUDED.loai_dia_hinh;
      `,
      [maXas, doCaos, doDocs, loaiDiaHinhs]
    );

    await client.query('COMMIT');
    committed = true;
    console.log(`      -> [THÀNH CÔNG] Đã cập nhật ${data.length} xã/phường vào bảng dia_hinh.`);

    console.log('[4/4] Đang đồng bộ View chi_so_rui_ro...');
    await applyRiskView(client);

    console.log('\n======================================================================');
    console.log('   HOÀN TẤT CẬP NHẬT ĐỊA HÌNH & CHỈ SỐ RỦI RO THIÊN TAI!');
    console.log('======================================================================\n');
  } catch (err) {
    if (!committed) {
      await client.query('ROLLBACK').catch(() => {});
    }
    console.error('Lỗi trong quá trình cập nhật CSDL:', err);
    throw err;
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  updateTerrain().catch(() => {
    process.exit(1);
  });
}

module.exports = { updateTerrain };
