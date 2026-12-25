const express = require('express');
const { requireAuthRole } = require('../middlewares/auth');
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
  'lich_su_de_xuat',
  'nguoi_dung',
  'lo_cap_nhat_geojson'
];

const INTERNAL_TABLES = new Set([
  'nguoi_dung',
  'lo_cap_nhat_geojson',
  'de_xuat_hieu_chinh_diem',
  'de_xuat_tuyen',
  'lich_su_de_xuat'
]);

const DATA_STATUS_TTL_MS = 45 * 1000;

function createSystemRouter({ pool, monitor }) {
  const router = express.Router();
  let cachedTables = null;
  let cacheExpiresAt = 0;
  let inflightPromise = null;

  async function loadAllTableStatuses() {
    const now = Date.now();
    if (cachedTables && now < cacheExpiresAt) {
      return cachedTables;
    }
    if (inflightPromise) {
      return inflightPromise;
    }
    inflightPromise = (async () => {
      const checks = await Promise.all(
        MODULE_TABLES.map(async (tableName) => {
          const exists = await tableExists(pool, tableName);
          if (!exists) return [tableName, { ready: false, count: 0 }];
          const cntRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM ${tableName}`);
          const count = Number(cntRes.rows[0]?.cnt || 0);
          return [tableName, { ready: count > 0, table_exists: true, count }];
        })
      );
      const snapshot = Object.fromEntries(checks);
      cachedTables = snapshot;
      cacheExpiresAt = Date.now() + DATA_STATUS_TTL_MS;
      return snapshot;
    })().finally(() => {
      inflightPromise = null;
    });
    return inflightPromise;
  }

  // Trả về trạng thái sẵn sàng của từng bảng dữ liệu trong schema_v3 (cache RAM 45s)
  router.get('/api/system/data-status', async (req, res, next) => {
    try {
      const fullTables = await loadAllTableStatuses();
      const isAdmin = req.authUser?.vai_tro === 'quan_tri' || req.userRole === 'quan_tri';
      if (isAdmin) {
        return res.json({
          database: process.env.DB_NAME || 'DATN_TN',
          tables: fullTables
        });
      }

      const publicTables = {};
      for (const [name, info] of Object.entries(fullTables)) {
        if (!INTERNAL_TABLES.has(name)) {
          publicTables[name] = info;
        }
      }
      return res.json({ tables: publicTables });
    } catch (error) {
      return next(error);
    }
  });

  // Giám sát tình trạng server, kết nối DB và người dùng truy cập gần đây (chỉ Quản trị viên)
  router.get('/api/admin/server-status', requireAuthRole(['quan_tri']), async (req, res, next) => {
    try {
      let dbStats = { connected: false, total_connections: 0, active_queries: 0 };
      try {
        const dbRes = await pool.query(`
          SELECT
            COUNT(*)::int AS total_connections,
            COUNT(*) FILTER (WHERE state = 'active')::int AS active_queries
          FROM pg_stat_activity
          WHERE datname = current_database()
        `);
        dbStats = {
          connected: true,
          database: process.env.DB_NAME || 'DATN_TN',
          total_connections: Number(dbRes.rows[0]?.total_connections || 0),
          active_queries: Number(dbRes.rows[0]?.active_queries || 0)
        };
      } catch {
        dbStats.connected = false;
      }

      return res.json({
        ...(monitor ? monitor.getSnapshot() : {}),
        database: dbStats
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createSystemRouter };
