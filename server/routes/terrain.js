const express = require('express');
const { getElevationAt, getElevationProfile, getTerrainStats } = require('../services/terrainService');

const MAX_PROFILE_POINTS = 200;

function isValidCoordPair(pair) {
  if (!Array.isArray(pair) || pair.length < 2) return false;
  const lng = Number(pair[0]);
  const lat = Number(pair[1]);
  return Number.isFinite(lng) && Number.isFinite(lat) && lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90;
}

function createTerrainRouter({ pool } = {}) {
  const router = express.Router();

  router.get('/api/terrain/stats', async (req, res, next) => {
    try {
      const maXa = typeof req.query.ma_xa === 'string' && req.query.ma_xa.trim()
        ? req.query.ma_xa.trim()
        : null;
      const result = await getTerrainStats(pool, { maXa });
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  router.get('/api/terrain/elevation', async (req, res, next) => {
    try {
      const rawLng = typeof req.query.lng === 'string' ? req.query.lng.trim() : '';
      const rawLat = typeof req.query.lat === 'string' ? req.query.lat.trim() : '';
      const lng = rawLng !== '' ? Number(rawLng) : NaN;
      const lat = rawLat !== '' ? Number(rawLat) : NaN;
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || lng < -180 || lng > 180 || lat < -90 || lat > 90) {
        return res.status(400).json({ error: 'Tham số lng và lat phải là tọa độ WGS84 hợp lệ.' });
      }
      const result = await getElevationAt(lng, lat, { pool });
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  router.post('/api/terrain/profile', async (req, res, next) => {
    try {
      const coords = req.body?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) {
        return res.status(400).json({ error: 'Cần tối thiểu 2 cặp tọa độ [lng, lat] để dựng mặt cắt địa hình.' });
      }
      if (coords.length > MAX_PROFILE_POINTS) {
        return res.status(400).json({ error: `Tuyến mặt cắt tối đa ${MAX_PROFILE_POINTS} đỉnh.` });
      }
      if (!coords.every(isValidCoordPair)) {
        return res.status(400).json({ error: 'Mỗi đỉnh mặt cắt phải là cặp tọa độ [lng, lat] WGS84 hợp lệ.' });
      }
      const rawSamples = req.body?.samples;
      const sampleCount = Number.isInteger(rawSamples) ? rawSamples : null;

      let forestFrom = null;
      let forestTo = null;
      if (req.body?.from !== undefined || req.body?.to !== undefined) {
        const f = Number(req.body?.from);
        const t = Number(req.body?.to);
        if (
          !Number.isInteger(f) || !Number.isInteger(t)
          || f < 2017 || f > 2025 || t < 2017 || t > 2025 || f > t
        ) {
          return res.status(400).json({ error: 'Tham số from và to phải là năm nguyên trong khoảng 2017–2025 (from ≤ to).' });
        }
        forestFrom = f;
        forestTo = t;
      }

      const result = await getElevationProfile(coords, { sampleCount, forestFrom, forestTo, pool });
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createTerrainRouter };
