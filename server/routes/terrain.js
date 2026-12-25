const express = require('express');
const { getElevationAt, getElevationProfile } = require('../services/terrainService');

function createTerrainRouter({ pool } = {}) {
  const router = express.Router();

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
      const result = await getElevationProfile(coords);
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createTerrainRouter };
