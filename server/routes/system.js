const express = require('express');
const { tableExists } = require('../utils/dbHelpers');

const MODULE_TABLES = [
  'tinh',
  'xa',
  'dan_cu',
  'hanh_chinh',
  'kx_diem',
  'kx_tuyen',
  'sv_diem',
  'tv_diem',
  'tv_tuyen',
  'dia_hinh',
  'duong_dong_muc',
  'lop_phu_rung_nam',
  'de_xuat_hieu_chinh_diem',
  'de_xuat_tuyen',
  'nguoi_dung',
  'lo_cap_nhat_geojson'
];

function createSystemRouter({ pool }) {
  const router = express.Router();

  // Trả về trạng thái sẵn sàng của từng bảng dữ liệu trong schema_v3
  router.get('/api/system/data-status', async (req, res, next) => {
    try {
      const checks = await Promise.all(
        MODULE_TABLES.map(async (tableName) => {
          const exists = await tableExists(pool, tableName);
          if (!exists) return [tableName, { ready: false, count: 0 }];
          const cntRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM ${tableName}`);
          const count = Number(cntRes.rows[0]?.cnt || 0);
          return [tableName, { ready: count > 0, table_exists: true, count }];
        })
      );

      return res.json({
        database: process.env.DB_NAME || 'DATN_TN',
        tables: Object.fromEntries(checks)
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createSystemRouter };
