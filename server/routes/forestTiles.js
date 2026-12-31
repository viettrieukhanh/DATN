const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const express = require('express');
const { renderForestRangeTile, renderTerrainClassTile, inspectForestPatch, hasCachedTile } = require('../services/forestTileService');

const MIN_YEAR = 2017;
const MAX_YEAR = 2025;
const MIN_ZOOM = 7;
const MAX_ZOOM = 19;
const ZONES_ROOT = path.resolve(__dirname, '../../tiles/forest_zones');

function parseStrictInt(raw) {
  if (!/^\d+$/.test(String(raw))) return null;
  return Number.parseInt(String(raw), 10);
}

function isZxyInBounds(z, x, y) {
  const maxIdx = 1 << z;
  return x >= 0 && y >= 0 && x < maxIdx && y < maxIdx;
}

const ALLOWED_SHOW_MODES = ['all', 'loss', 'gain'];

function createForestTilesRouter({ pool = null, tileLimiter } = {}) {
  const router = express.Router();

  router.get('/tiles/terrain-layer/:layer/:z/:x/:y.png', async (req, res, next) => {
    try {
      const layer = String(req.params.layer || '');
      const z = parseStrictInt(req.params.z);
      const x = parseStrictInt(req.params.x);
      const y = parseStrictInt(req.params.y);

      if (
        !['elevation_bands', 'slope'].includes(layer)
        || z === null || x === null || y === null
        || z < MIN_ZOOM || z > MAX_ZOOM
      ) {
        return res.status(400).json({ error: 'Tham số tile địa hình không hợp lệ.' });
      }
      if (!isZxyInBounds(z, x, y)) {
        return res.status(204).end();
      }

      const cacheKey = `t:${layer}:${z}/${x}/${y}`;
      if (!hasCachedTile(cacheKey) && tileLimiter && !tileLimiter.enforce(req, res)) {
        return undefined;
      }

      const pngBuffer = await renderTerrainClassTile(layer, z, x, y);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(pngBuffer);
    } catch (error) {
      return next(error);
    }
  });

  router.get('/tiles/forest-range/:from/:to/:z/:x/:y.png', async (req, res, next) => {
    try {
      const fromYear = parseStrictInt(req.params.from);
      const toYear = parseStrictInt(req.params.to);
      const z = parseStrictInt(req.params.z);
      const x = parseStrictInt(req.params.x);
      const y = parseStrictInt(req.params.y);

      if (
        fromYear === null || toYear === null || z === null || x === null || y === null
        || fromYear < MIN_YEAR || fromYear > MAX_YEAR
        || toYear < MIN_YEAR || toYear > MAX_YEAR
        || fromYear > toYear
        || z < MIN_ZOOM || z > MAX_ZOOM
      ) {
        return res.status(400).json({ error: 'Tham số tile khoảng năm lớp phủ rừng không hợp lệ.' });
      }

      const show = String(req.query.show || 'all');
      if (!ALLOWED_SHOW_MODES.includes(show)) {
        return res.status(400).json({ error: 'Tham số show phải là all, loss hoặc gain.' });
      }
      if (!isZxyInBounds(z, x, y)) {
        return res.status(204).end();
      }

      const cacheKey = `f:${fromYear}:${toYear}:${show}:${z}/${x}/${y}`;
      if (!hasCachedTile(cacheKey) && tileLimiter && !tileLimiter.enforce(req, res)) {
        return undefined;
      }

      const pngBuffer = await renderForestRangeTile(fromYear, toYear, z, x, y, show);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(pngBuffer);
    } catch (error) {
      return next(error);
    }
  });

  router.get('/api/forest/inspect', async (req, res, next) => {
    try {
      const rawLng = typeof req.query.lng === 'string' ? req.query.lng.trim() : '';
      const rawLat = typeof req.query.lat === 'string' ? req.query.lat.trim() : '';
      const lng = rawLng !== '' ? Number(rawLng) : NaN;
      const lat = rawLat !== '' ? Number(rawLat) : NaN;
      const fromYear = parseStrictInt(req.query.from);
      const toYear = parseStrictInt(req.query.to);
      const show = String(req.query.show || 'all');

      if (
        !Number.isFinite(lng) || !Number.isFinite(lat)
        || lng < -180 || lng > 180 || lat < -90 || lat > 90
        || fromYear === null || toYear === null
        || fromYear < MIN_YEAR || fromYear > MAX_YEAR
        || toYear < MIN_YEAR || toYear > MAX_YEAR
        || fromYear >= toYear
        || !ALLOWED_SHOW_MODES.includes(show)
      ) {
        return res.status(400).json({ error: 'Tham số inspect khoảnh rừng không hợp lệ.' });
      }

      const result = await inspectForestPatch(lng, lat, fromYear, toYear, show, { pool });
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  router.get('/api/forest/zones/summary', async (req, res, next) => {
    try {
      const summaryPath = path.join(ZONES_ROOT, 'summary.json');
      const raw = await fs.promises.readFile(summaryPath, 'utf8');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(raw);
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        return res.status(404).json({ error: 'Chưa có dữ liệu tổng hợp biến động rừng.' });
      }
      return next(error);
    }
  });

  router.get('/api/forest/zones', async (req, res, next) => {
    try {
      const fromYear = parseStrictInt(req.query.from);
      const toYear = parseStrictInt(req.query.to);

      if (
        fromYear === null || toYear === null
        || fromYear < MIN_YEAR || fromYear > MAX_YEAR
        || toYear < MIN_YEAR || toYear > MAX_YEAR
        || fromYear >= toYear
      ) {
        return res.status(400).json({ error: 'Tham số from/to phải hợp lệ (2017 <= from < to <= 2025).' });
      }

      const gzPath = path.join(ZONES_ROOT, `${fromYear}_${toYear}.geojson.gz`);
      try {
        await fs.promises.access(gzPath, fs.constants.R_OK);
      } catch (err) {
        if (err && err.code === 'ENOENT') {
          return res.status(404).json({ error: `Chưa có dữ liệu khoanh vùng ${fromYear}-${toYear}.` });
        }
        throw err;
      }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('Vary', 'Accept-Encoding');
      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      if (acceptEncoding.includes('gzip')) {
        res.setHeader('Content-Encoding', 'gzip');
        const gzStream = fs.createReadStream(gzPath);
        gzStream.on('error', (err) => {
          if (!res.headersSent) next(err);
          else res.destroy(err);
        });
        return gzStream.pipe(res);
      }

      const gzStream = fs.createReadStream(gzPath);
      const gunzip = zlib.createGunzip();
      const onStreamErr = (err) => {
        if (!res.headersSent) next(err);
        else res.destroy(err);
      };
      gzStream.on('error', onStreamErr);
      gunzip.on('error', onStreamErr);
      return gzStream.pipe(gunzip).pipe(res);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createForestTilesRouter };
