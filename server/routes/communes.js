const express = require('express');
const { getCommunesGeoJson, getCommuneBordersGeoJson } = require('../services/geoJsonCache');
const { requireAuthRole } = require('../middlewares/auth');
const { tableExists } = require('../utils/dbHelpers');

function createCommunesRouter({ pool }) {
  const router = express.Router();
  let provinceBoundaryCache = null;
  let provinceBoundaryInflight = null;

  // Đường bao ngoài toàn tỉnh Thái Nguyên (gộp chính xác từ 92 xã, không làm phẳng) để khớp khít ranh xã & mask mờ
  router.get('/api/map/province-boundary.geojson', async (req, res, next) => {
    try {
      if (!provinceBoundaryCache) {
        if (!provinceBoundaryInflight) {
          provinceBoundaryInflight = pool.query(`
            SELECT jsonb_build_object(
              'type', 'Feature',
              'properties', jsonb_build_object('ma_tinh', '19', 'ten_tinh', 'Thái Nguyên'),
              'geometry', ST_AsGeoJSON(
                ST_UnaryUnion(ST_Collect(geom)),
                6
              )::jsonb
            ) AS feature
            FROM xa
            WHERE geom IS NOT NULL
          `).then((result) => {
            const feat = result.rows[0]?.feature;
            if (feat && feat.geometry) {
              provinceBoundaryCache = JSON.stringify(feat);
            }
            return provinceBoundaryCache;
          }).finally(() => {
            provinceBoundaryInflight = null;
          });
        }
        await provinceBoundaryInflight;
        if (!provinceBoundaryCache) {
          return res.status(404).json({ error: 'Chưa có dữ liệu ranh giới tỉnh.' });
        }
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(provinceBoundaryCache);
    } catch (error) {
      return next(error);
    }
  });

  // Khóa endpoint GeoJSON ranh giới thô (bản đồ công khai dùng Vector Tiles /tiles/communes/*)
  router.get('/api/map/communes.geojson', requireAuthRole(['quan_tri']), async (req, res, next) => {
    try {
      const { serialized, etag } = await getCommunesGeoJson(pool);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('ETag', etag);

      if (req.headers['if-none-match'] === etag) {
        return res.status(304).end();
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.send(serialized);
    } catch (error) {
      return next(error);
    }
  });

  // Khóa endpoint đường ranh giới GeoJSON thô (bản đồ công khai dùng Vector Tiles /tiles/communes/*)
  router.get('/api/map/commune-borders.geojson', requireAuthRole(['quan_tri']), async (req, res, next) => {
    try {
      const { serialized, etag } = await getCommuneBordersGeoJson(pool);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('ETag', etag);

      if (req.headers['if-none-match'] === etag) {
        return res.status(304).end();
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.send(serialized);
    } catch (error) {
      return next(error);
    }
  });

  // Danh sách 92 xã/phường kèm thông tin tổng hợp cấp tỉnh
  router.get('/api/communes', async (req, res, next) => {
    try {
      const hasTerrain = await tableExists(pool, 'dia_hinh');
      const [provinceRes, communesRes] = await Promise.all([
        pool.query('SELECT ma_tinh, ten_tinh, so_xa, dien_tich_km2 FROM tinh LIMIT 1'),
        hasTerrain
          ? pool.query(`
              SELECT x.ma_xa, x.ma_tinh, x.ten_xa, x.dien_tich_km2, x.tru_so, x.sap_nhap_tu,
                     ST_AsGeoJSON(ST_PointOnSurface(x.geom), 5)::jsonb AS centroid,
                     dh.do_cao_tb, dh.do_cao_max, dh.do_doc_tb, dh.pct_doc_cao
              FROM xa x
              LEFT JOIN dia_hinh dh ON dh.ma_xa = x.ma_xa
              ORDER BY x.ten_xa ASC
            `)
          : pool.query(`
              SELECT ma_xa, ma_tinh, ten_xa, dien_tich_km2, tru_so, sap_nhap_tu,
                     ST_AsGeoJSON(ST_PointOnSurface(geom), 5)::jsonb AS centroid,
                     NULL::numeric AS do_cao_tb, NULL::numeric AS do_cao_max,
                     NULL::numeric AS do_doc_tb, NULL::numeric AS pct_doc_cao
              FROM xa
              ORDER BY ten_xa ASC
            `)
      ]);

      return res.json({
        province: provinceRes.rows[0] || null,
        total: communesRes.rows.length,
        terrain_ready: hasTerrain,
        communes: communesRes.rows
      });
    } catch (error) {
      return next(error);
    }
  });

  // Chi tiết 1 xã/phường theo ma_xa
  router.get('/api/communes/:ma_xa', async (req, res, next) => {
    try {
      const maXa = String(req.params.ma_xa || '').trim();
      if (!maXa) {
        return res.status(400).json({ error: 'Thiếu mã xã (ma_xa).' });
      }

      const hasTerrain = await tableExists(pool, 'dia_hinh');
      const query = hasTerrain
        ? `
            SELECT x.ma_xa, x.ma_tinh, x.ten_xa, x.dien_tich_km2, x.tru_so, x.sap_nhap_tu,
                   ST_AsGeoJSON(ST_PointOnSurface(x.geom))::jsonb AS centroid,
                   dh.do_cao_tb, dh.do_cao_max, dh.do_doc_tb, dh.pct_doc_cao
            FROM xa x
            LEFT JOIN dia_hinh dh ON dh.ma_xa = x.ma_xa
            WHERE x.ma_xa = $1
            LIMIT 1
          `
        : `
            SELECT ma_xa, ma_tinh, ten_xa, dien_tich_km2, tru_so, sap_nhap_tu,
                   ST_AsGeoJSON(ST_PointOnSurface(geom))::jsonb AS centroid
            FROM xa
            WHERE ma_xa = $1
            LIMIT 1
          `;

      const result = await pool.query(query, [maXa]);
      if (result.rows.length === 0) {
        return res.status(404).json({ error: `Không tìm thấy xã/phường mã "${maXa}".` });
      }

      return res.json({ commune: result.rows[0], terrain_ready: hasTerrain });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createCommunesRouter };
