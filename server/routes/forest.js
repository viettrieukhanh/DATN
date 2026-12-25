const express = require('express');
const { getForestStats } = require('../services/forestService');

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
      const fromYear = parseYearParam(req.query.from, 2019);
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

  return router;
}

module.exports = { createForestRouter };
