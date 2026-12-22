const express = require('express');
const { getForestStats } = require('../services/forestService');

function createForestRouter({ pool }) {
  const router = express.Router();

  router.get('/api/forest/stats', async (req, res, next) => {
    try {
      const maXa = typeof req.query.ma_xa === 'string' && req.query.ma_xa.trim()
        ? req.query.ma_xa.trim()
        : null;
      const fromYear = Number(req.query.from) || 2019;
      const toYear = Number(req.query.to) || 2025;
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
