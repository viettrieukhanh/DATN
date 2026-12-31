const express = require('express');
const { getForestStats, getForestAnalytics, getForestHotspots } = require('../services/forestService');
const { findPlacesInBuffer } = require('../services/nearestPlaceService');

function parseYearParam(raw, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const s = String(raw).trim();
  if (!/^\d{4}$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isInteger(n) || n < 2000 || n > 2100) return null;
  return n;
}

function createForestRouter({ pool }) {
  const router = express.Router();

  router.get('/api/forest/stats', async (req, res, next) => {
    try {
      const maXa = typeof req.query.ma_xa === 'string' && req.query.ma_xa.trim()
        ? req.query.ma_xa.trim()
        : null;
      const fromYear = parseYearParam(req.query.from, 2017);
      const toYear = parseYearParam(req.query.to, 2025);
      if (fromYear === null || toYear === null) {
        return res.status(400).json({ error: 'Tham số from và to phải là số nguyên năm trong khoảng 2000–2100.' });
      }
      if (fromYear > toYear) {
        return res.status(400).json({ error: 'Tham số from không được lớn hơn to.' });
      }

      const result = await getForestStats(pool, { maXa, fromYear, toYear });
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  router.get('/api/forest/analytics', async (req, res, next) => {
    try {
      const maXa = typeof req.query.ma_xa === 'string' && req.query.ma_xa.trim()
        ? req.query.ma_xa.trim()
        : null;
      const fromYear = parseYearParam(req.query.from, 2017);
      const toYear = parseYearParam(req.query.to, 2025);
      if (
        fromYear === null || toYear === null
        || fromYear < 2017 || fromYear > 2025
        || toYear < 2017 || toYear > 2025
        || fromYear >= toYear
      ) {
        return res.status(400).json({ error: 'Tham số from và to phải hợp lệ (2017 ≤ from < to ≤ 2025).' });
      }

      const result = await getForestAnalytics(pool, { maXa, fromYear, toYear });
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  router.get('/api/forest/hotspots', async (req, res, next) => {
    try {
      const maXa = typeof req.query.ma_xa === 'string' && req.query.ma_xa.trim()
        ? req.query.ma_xa.trim()
        : null;
      const fromYear = parseYearParam(req.query.from, 2017);
      const toYear = parseYearParam(req.query.to, 2025);
      if (
        fromYear === null || toYear === null
        || fromYear < 2017 || fromYear > 2025
        || toYear < 2017 || toYear > 2025
        || fromYear >= toYear
      ) {
        return res.status(400).json({ error: 'Tham số from và to phải hợp lệ (2017 ≤ from < to ≤ 2025).' });
      }
      const kind = req.query.kind !== undefined ? String(req.query.kind).trim() : 'loss';
      if (kind !== 'loss' && kind !== 'gain') {
        return res.status(400).json({ error: 'Tham số kind phải là loss hoặc gain.' });
      }
      const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 10;
      const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), 30) : 10;

      const result = await getForestHotspots(pool, { maXa, fromYear, toYear, kind, limit });
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  router.get('/api/forest/buffer-places', async (req, res, next) => {
    try {
      const rawLng = typeof req.query.lng === 'string' ? req.query.lng.trim() : '';
      const rawLat = typeof req.query.lat === 'string' ? req.query.lat.trim() : '';
      const rawRadius = typeof req.query.radius_m === 'string' ? req.query.radius_m.trim() : '';
      const lng = rawLng !== '' ? Number(rawLng) : NaN;
      const lat = rawLat !== '' ? Number(rawLat) : NaN;
      const radiusM = rawRadius !== '' ? Number(rawRadius) : NaN;

      if (
        !Number.isFinite(lng) || lng < -180 || lng > 180
        || !Number.isFinite(lat) || lat < -90 || lat > 90
        || !Number.isFinite(radiusM) || radiusM <= 0 || radiusM > 10000
      ) {
        return res.status(400).json({ error: 'Tham số lng, lat hoặc radius_m (1–10000 m) không hợp lệ.' });
      }

      const result = await findPlacesInBuffer(pool, lng, lat, radiusM);
      return res.json(result);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createForestRouter };
