const express = require('express');
const { tableExists } = require('../utils/dbHelpers');

const MAX_CACHE_ENTRIES = 1000;
const contoursTileCache = new Map();

function invalidateContoursCache() {
  contoursTileCache.clear();
}

function getSimplifyTolerance(z) {
  if (z <= 10) return 60;
  if (z === 11) return 30;
  if (z === 12) return 15;
  if (z === 13) return 8;
  return 4;
}

/**
 * Phục vụ Vector Tiles động (.pbf) đường đồng mức từ bảng PostGIS duong_dong_muc bằng ST_AsMVT.
 * zoom < 12 chỉ trả đường đồng mức cái (is_major = true, bội số 200 m) để nhẹ và rõ.
 */
function createContoursRouter({ pool, tileLimiter }) {
  const router = express.Router();

  router.get('/tiles/contours/:z/:x/:y.pbf', async (req, res, next) => {
    try {
      const z = Number(req.params.z);
      const x = Number(req.params.x);
      const y = Number(req.params.y);
      if (
        !Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)
        || z < 8 || z > 18
      ) {
        return res.status(204).end();
      }
      const maxIndex = 1 << z;
      if (x < 0 || y < 0 || x >= maxIndex || y >= maxIndex) {
        return res.status(204).end();
      }

      const key = `${z}/${x}/${y}`;
      if (contoursTileCache.has(key)) {
        const cached = contoursTileCache.get(key);
        contoursTileCache.delete(key);
        contoursTileCache.set(key, cached);
        if (!cached) return res.status(204).end();
        res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return res.send(cached);
      }

      if (tileLimiter && !tileLimiter.enforce(req, res)) return undefined;

      if (!(await tableExists(pool, 'duong_dong_muc'))) {
        return res.status(204).end();
      }

      const majorOnly = z < 12;
      const tol = getSimplifyTolerance(z);
      // Cắt sơ bộ theo hộp 4326 (nới nhẹ làm buffer) TRƯỚC khi transform/simplify để tăng tốc mạnh với đường dài
      const clippedExpr = 'ST_Transform(ST_ClipByBox2D(d.geom, ST_Expand(bounds.geom4326, 0.002)), 3857)';
      const geomExpr = `ST_Simplify(${clippedExpr}, ${tol})`;

      // Xuất kèm layer điểm nhãn 'contour_labels' (tâm đoạn đường đồng mức cái trong tile)
      // để nhãn cao độ luôn hiển thị sắc nét kể cả khi đường đồng mức gấp khúc hoặc nghiêng 3D.
      const sql = `
        WITH bounds AS (
          SELECT
            ST_TileEnvelope($1, $2, $3) AS geom3857,
            ST_Transform(ST_TileEnvelope($1, $2, $3), 4326) AS geom4326
        ),
        clipped AS (
          SELECT
            d.contour::int AS elev,
            d.is_major,
            ${geomExpr} AS g3857
          FROM duong_dong_muc d, bounds
          WHERE d.geom && bounds.geom4326
            ${majorOnly ? 'AND d.is_major = true' : ''}
        ),
        line_mvt AS (
          SELECT ST_AsMVT(q.*, 'contours', 4096, 'geom') AS mvt
          FROM (
            SELECT
              c.elev,
              c.is_major,
              ST_AsMVTGeom(c.g3857, bounds.geom3857, 4096, 64, true) AS geom
            FROM clipped c, bounds
          ) q
          WHERE q.geom IS NOT NULL AND NOT ST_IsEmpty(q.geom)
        ),
        label_mvt AS (
          SELECT ST_AsMVT(q.*, 'contour_labels', 4096, 'geom') AS mvt
          FROM (
            SELECT
              c.elev,
              ST_AsMVTGeom(
                ST_PointOnSurface(c.g3857),
                bounds.geom3857,
                4096,
                0,
                true
              ) AS geom
            FROM clipped c, bounds
            WHERE c.is_major = true
              AND c.g3857 IS NOT NULL
              AND NOT ST_IsEmpty(c.g3857)
              AND ST_Length(c.g3857) > 80
            ORDER BY ST_Length(c.g3857) DESC
            LIMIT 25
          ) q
          WHERE q.geom IS NOT NULL AND NOT ST_IsEmpty(q.geom)
        )
        SELECT COALESCE((SELECT mvt FROM line_mvt), ''::bytea)
             || COALESCE((SELECT mvt FROM label_mvt), ''::bytea) AS tile
      `;

      const { rows } = await pool.query(sql, [z, x, y]);
      const tileBuf = rows[0]?.tile && rows[0].tile.length > 0 ? rows[0].tile : null;

      if (contoursTileCache.has(key)) {
        contoursTileCache.delete(key);
      } else if (contoursTileCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = contoursTileCache.keys().next().value;
        contoursTileCache.delete(oldestKey);
      }
      contoursTileCache.set(key, tileBuf);

      if (!tileBuf) {
        return res.status(204).end();
      }
      res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(tileBuf);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createContoursRouter, invalidateContoursCache };
