const express = require('express');
const { isPlaceTable, normalizeTableName, buildValidNameCondition, buildNameExpr } = require('../utils/placeTables');
const { tableExists } = require('../utils/dbHelpers');

const MAX_CACHE_ENTRIES = 2500;
const tileCache = new Map();

function invalidatePlaceTilesCache(tableName) {
  const prefix = `place:${normalizeTableName(tableName)}:`;
  for (const key of tileCache.keys()) {
    if (key.startsWith(prefix)) tileCache.delete(key);
  }
}

function getCachedTile(key) {
  if (!tileCache.has(key)) return undefined;
  const val = tileCache.get(key);
  tileCache.delete(key);
  tileCache.set(key, val);
  return val;
}

function setCachedTile(key, buf) {
  if (tileCache.has(key)) {
    tileCache.delete(key);
  } else if (tileCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = tileCache.keys().next().value;
    tileCache.delete(oldest);
  }
  tileCache.set(key, buf);
}

const VALID_XA_TTL_MS = 5 * 60 * 1000;

function isValidZxy(z, x, y, minZ, maxZ) {
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) return false;
  if (z < minZ || z > maxZ) return false;
  const maxIdx = 1 << z;
  return x >= 0 && y >= 0 && x < maxIdx && y < maxIdx;
}

/**
 * Vector Tiles động (.pbf) cho ranh giới 92 xã và 7 lớp địa danh bằng PostGIS ST_AsMVT.
 * Chỉ xuất thuộc tính hiển thị tối thiểu (không trả nguyên file GeoJSON thô cho khách)
 * giúp vừa chống tải hàng loạt vừa giảm mạnh băng thông qua Ngrok/LAN.
 */
function createVectorTilesRouter({ pool, tileLimiter }) {
  const router = express.Router();
  let validXaSet = null;
  let validXaExpiresAt = 0;

  async function isKnownCommune(maXa) {
    const now = Date.now();
    if (!validXaSet || now >= validXaExpiresAt) {
      const { rows } = await pool.query('SELECT ma_xa FROM xa');
      validXaSet = new Set(rows.map((r) => String(r.ma_xa).trim()));
      validXaExpiresAt = now + VALID_XA_TTL_MS;
    }
    return validXaSet.has(maXa);
  }

  // 1. Tile ranh giới xã: gồm 3 source-layer ('communes', 'commune_borders', 'commune_labels')
  // Chỉ trừ quota tileLimiter khi cache MISS (phải truy vấn PostGIS).
  router.get('/tiles/communes/:z/:x/:y.pbf', async (req, res, next) => {
    try {
      const z = Number(req.params.z);
      const x = Number(req.params.x);
      const y = Number(req.params.y);
      if (!isValidZxy(z, x, y, 6, 18)) return res.status(204).end();

      const key = `communes:${z}/${x}/${y}`;
      const cached = getCachedTile(key);
      if (cached !== undefined) {
        if (!cached) return res.status(204).end();
        res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
        res.setHeader('Cache-Control', 'public, max-age=1800');
        return res.send(cached);
      }

      if (tileLimiter && !tileLimiter.enforce(req, res)) return undefined;

      const tol = z <= 9 ? 40 : z <= 11 ? 15 : z <= 13 ? 5 : 0;
      const polyExpr = tol > 0
        ? `ST_SimplifyPreserveTopology(ST_Transform(ST_ClipByBox2D(x.geom, ST_Expand(bounds.geom4326, 0.005)), 3857), ${tol})`
        : 'ST_Transform(ST_ClipByBox2D(x.geom, ST_Expand(bounds.geom4326, 0.005)), 3857)';
      const borderExpr = tol > 0
        ? `ST_Simplify(ST_Transform(ST_LineMerge(ST_UnaryUnion(ST_Collect(ST_Boundary(ST_ClipByBox2D(x.geom, ST_Expand(bounds.geom4326, 0.005)))))), 3857), ${tol})`
        : 'ST_Transform(ST_LineMerge(ST_UnaryUnion(ST_Collect(ST_Boundary(ST_ClipByBox2D(x.geom, ST_Expand(bounds.geom4326, 0.005)))))), 3857)';

      const sql = `
        WITH bounds AS (
          SELECT
            ST_TileEnvelope($1, $2, $3) AS geom3857,
            ST_Transform(ST_TileEnvelope($1, $2, $3), 4326) AS geom4326
        ),
        hits AS (
          SELECT x.ma_xa, x.ten_xa, x.geom
          FROM xa x, bounds
          WHERE x.geom IS NOT NULL AND x.geom && bounds.geom4326
        ),
        poly_mvt AS (
          SELECT ST_AsMVT(q.*, 'communes', 4096, 'geom') AS mvt
          FROM (
            SELECT
              x.ma_xa,
              x.ten_xa,
              ST_AsMVTGeom(${polyExpr}, bounds.geom3857, 4096, 64, true) AS geom
            FROM hits x, bounds
          ) q
          WHERE q.geom IS NOT NULL AND NOT ST_IsEmpty(q.geom)
        ),
        border_mvt AS (
          SELECT ST_AsMVT(q.*, 'commune_borders', 4096, 'geom') AS mvt
          FROM (
            SELECT
              ST_AsMVTGeom(${borderExpr}, bounds.geom3857, 4096, 64, true) AS geom
            FROM hits x, bounds
            GROUP BY bounds.geom3857, bounds.geom4326
          ) q
          WHERE q.geom IS NOT NULL AND NOT ST_IsEmpty(q.geom)
        ),
        label_mvt AS (
          SELECT ST_AsMVT(q.*, 'commune_labels', 4096, 'geom') AS mvt
          FROM (
            SELECT
              p.ma_xa,
              p.ten_xa,
              ST_AsMVTGeom(ST_Transform(p.pt, 3857), bounds.geom3857, 4096, 64, false) AS geom
            FROM (
              SELECT x.ma_xa, x.ten_xa, ST_PointOnSurface(x.geom) AS pt
              FROM hits x
            ) p, bounds
            WHERE p.pt && bounds.geom4326
          ) q
          WHERE q.geom IS NOT NULL AND NOT ST_IsEmpty(q.geom)
        )
        SELECT COALESCE((SELECT mvt FROM poly_mvt), ''::bytea)
             || COALESCE((SELECT mvt FROM border_mvt), ''::bytea)
             || COALESCE((SELECT mvt FROM label_mvt), ''::bytea) AS tile
      `;

      const { rows } = await pool.query(sql, [z, x, y]);
      const buf = rows[0]?.tile && rows[0].tile.length > 0 ? rows[0].tile : null;
      setCachedTile(key, buf);
      if (!buf) return res.status(204).end();
      res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      return res.send(buf);
    } catch (error) {
      return next(error);
    }
  });

  // 2. Tile 7 lớp địa danh (source-layer: 'places', chỉ trả id, source_table, ten từ tendiadanh)
  router.get('/tiles/places/:table/:z/:x/:y.pbf', async (req, res, next) => {
    try {
      const table = normalizeTableName(req.params.table);
      if (!isPlaceTable(table)) return res.status(400).json({ error: 'Tên bảng địa danh không hợp lệ.' });

      const z = Number(req.params.z);
      const x = Number(req.params.x);
      const y = Number(req.params.y);
      if (!isValidZxy(z, x, y, 8, 19)) return res.status(204).end();

      const rawMaXa = typeof req.query.ma_xa === 'string' ? req.query.ma_xa.trim() : '';
      const maXa = /^\d{3,10}$/.test(rawMaXa) ? rawMaXa : '';

      const key = `place:${table}:${maXa || 'all'}:${z}/${x}/${y}`;
      const cached = getCachedTile(key);
      if (cached !== undefined) {
        if (!cached) return res.status(204).end();
        res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
        res.setHeader('Cache-Control', 'public, max-age=600');
        return res.send(cached);
      }

      if (tileLimiter && !tileLimiter.enforce(req, res)) return undefined;

      if (maXa && !(await isKnownCommune(maXa))) return res.status(204).end();
      if (!(await tableExists(pool, table))) return res.status(204).end();

      const isLine = table === 'kx_tuyen' || table === 'tv_tuyen';
      const tol = isLine ? (z <= 10 ? 15 : z <= 12 ? 5 : 0) : 0;
      const gExpr = isLine
        ? tol > 0
          ? `ST_Simplify(ST_Transform(ST_ClipByBox2D(t.geom, ST_Expand(bounds.geom4326, 0.004)), 3857), ${tol})`
          : 'ST_Transform(ST_ClipByBox2D(t.geom, ST_Expand(bounds.geom4326, 0.004)), 3857)'
        : 'ST_Transform(t.geom, 3857)';

      const params = [z, x, y];
      let communeFilterSql = '';
      if (maXa) {
        params.push(maXa);
        communeFilterSql = isLine
          ? `AND (t.maxa = $4 OR EXISTS (SELECT 1 FROM xa x WHERE x.ma_xa = $4 AND ST_Intersects(t.geom, x.geom)))`
          : `AND t.maxa = $4`;
      }

      const sql = `
        WITH bounds AS (
          SELECT
            ST_TileEnvelope($1, $2, $3) AS geom3857,
            ST_Transform(ST_TileEnvelope($1, $2, $3), 4326) AS geom4326
        ),
        mvtgeom AS (
          SELECT
            t.id,
            '${table}'::text AS source_table,
            ${buildNameExpr('t')} AS ten,
            ST_AsMVTGeom(${gExpr}, bounds.geom3857, 4096, 128, true) AS geom
          FROM "${table}" t, bounds
          WHERE t.geom IS NOT NULL
            AND ${buildValidNameCondition('t')}
            AND t.geom && ST_Expand(bounds.geom4326, 0.004)
            ${communeFilterSql}
        )
        SELECT ST_AsMVT(mvtgeom.*, 'places', 4096, 'geom') AS tile
        FROM mvtgeom
        WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)
      `;

      const { rows } = await pool.query(sql, params);
      const buf = rows[0]?.tile && rows[0].tile.length > 0 ? rows[0].tile : null;
      setCachedTile(key, buf);
      if (!buf) return res.status(204).end();
      res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
      res.setHeader('Cache-Control', 'public, max-age=600');
      return res.send(buf);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = {
  createVectorTilesRouter,
  invalidatePlaceTilesCache
};
