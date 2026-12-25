const express = require('express');
const { requireAuthRole } = require('../middlewares/auth');
const { tableExists, buildPendingDataResponse } = require('../utils/dbHelpers');
const {
  POINT_TABLES,
  LINE_TABLES,
  ALL_PLACE_TABLES,
  normalizeTableName,
  normalizeViText,
  buildUnaccentSqlExpr,
  buildValidNameCondition,
  buildNameExpr
} = require('../utils/placeTables');

const TABLE_SET = new Set(ALL_PLACE_TABLES);
const SIMPLIFY_LINE_TOL = 0.00015;

function parseRequestedTables(raw, allowed) {
  const allowedSet = new Set(allowed);
  if (!raw || typeof raw !== 'string') return allowed;
  const items = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => allowedSet.has(s));
  return items.length > 0 ? items : allowed;
}

function createPlacesRouter({ pool, searchLimiter }) {
  const router = express.Router();
  const limitSearch = searchLimiter || ((req, res, next) => next());

  async function queryExistingTables(candidates) {
    const checks = await Promise.all(
      candidates.map(async (t) => ((await tableExists(pool, t)) ? t : null))
    );
    return checks.filter(Boolean);
  }

  // Khóa xuất GeoJSON toàn lớp (bản đồ công khai dùng Vector Tiles /tiles/places/:table/*)
  router.get('/api/places/layer/:table.geojson', requireAuthRole(['bien_tap', 'quan_ly', 'quan_tri']), async (req, res, next) => {
    try {
      const table = String(req.params.table || '').trim().toLowerCase();
      if (!TABLE_SET.has(table)) {
        return res.status(400).json({ error: 'Tên bảng địa danh không hợp lệ.' });
      }
      if (!(await tableExists(pool, table))) {
        return res.status(404).json(buildPendingDataResponse(table, `Chưa nạp bảng ${table}.`));
      }

      const isLine = LINE_TABLES.includes(table);
      const simplify = isLine && req.query.simplify !== '0';
      const geomExpr = simplify
        ? `ST_AsGeoJSON(ST_SimplifyPreserveTopology(t.geom, ${SIMPLIFY_LINE_TOL}), 6)::jsonb`
        : `ST_AsGeoJSON(t.geom, 6)::jsonb`;

      const params = [];
      const conditions = ['t.geom IS NOT NULL', buildValidNameCondition('t')];
      if (req.query.ma_xa) {
        params.push(String(req.query.ma_xa).trim());
        conditions.push(`t.maxa = $${params.length}`);
      }

      const sql = `
        SELECT jsonb_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(jsonb_agg(
            jsonb_build_object(
              'type', 'Feature',
              'id', t.id,
              'geometry', ${geomExpr},
              'properties', jsonb_build_object(
                'id', t.id,
                'source_table', '${table}',
                'ten', ${buildNameExpr('t')},
                'ma_xa', t.maxa,
                'ten_xa', x.ten_xa,
                'danh_tu_chung', t.danhtuchung,
                'nhom_doi_tuong', t.nhomdoituong,
                'ma_doi_tuong', t.madoituong,
                'phm', ${table === 'kx_diem' || table === 'kx_tuyen' ? 'NULL' : 't.phm'}
              )
            )
          ), '[]'::jsonb)
        ) AS geojson
        FROM "${table}" t
        LEFT JOIN xa x ON x.ma_xa = t.maxa
        WHERE ${conditions.join(' AND ')}
      `;

      const { rows } = await pool.query(sql, params);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=30');
      return res.json(rows[0].geojson);
    } catch (error) {
      return next(error);
    }
  });

  // Khóa chi tiết thuộc tính địa danh khi chưa đăng nhập
  router.get('/api/places/feature/:table/:id', requireAuthRole(['dia_chinh', 'bien_tap', 'quan_ly', 'kiem_lam', 'quan_tri', 'giao_vien']), async (req, res, next) => {
    try {
      const table = normalizeTableName(req.params.table);
      const id = Number(req.params.id);
      if (!TABLE_SET.has(table)) {
        return res.status(400).json({ error: 'Tên bảng địa danh không hợp lệ.' });
      }
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'ID đối tượng không hợp lệ.' });
      }
      if (!(await tableExists(pool, table))) {
        return res.status(404).json(buildPendingDataResponse(table, `Chưa nạp bảng ${table}.`));
      }
      const { rows } = await pool.query(
        `
          SELECT t.id, '${table}'::text AS source_table, t.maxa AS ma_xa, x.ten_xa,
                 to_jsonb(t) - 'geom' AS properties,
                 ST_AsGeoJSON(t.geom, 8)::jsonb AS geometry
          FROM "${table}" t
          LEFT JOIN xa x ON x.ma_xa = t.maxa
          WHERE t.id = $1
        `,
        [id]
      );
      if (rows.length === 0) {
        return res.status(404).json({ error: 'Không tìm thấy đối tượng.' });
      }
      return res.json({ ready: true, data: rows[0] });
    } catch (error) {
      return next(error);
    }
  });

  // Tra cứu gộp 5 bảng điểm địa danh 1:25.000 (chặn dump hàng loạt khi chưa đăng nhập)
  router.get('/api/places/points', limitSearch, async (req, res, next) => {
    try {
      const requested = parseRequestedTables(req.query.tables || req.query.nhom_lop, POINT_TABLES);
      const existing = await queryExistingTables(requested);
      if (existing.length === 0) {
        return res.json(buildPendingDataResponse('dan_cu', 'Chưa nạp các bảng điểm địa danh 1:25.000.'));
      }

      const isAuthed = Boolean(req.authUser);
      const qStr = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!isAuthed && qStr.length < 2) {
        return res.status(400).json({ error: 'Vui lòng nhập ít nhất 2 ký tự để tìm kiếm.' });
      }

      const conditions = [];
      const params = [];
      if (req.query.ma_xa && isAuthed) {
        params.push(String(req.query.ma_xa).trim());
        conditions.push(`u.ma_xa = $${params.length}`);
      }
      if (qStr) {
        const normalizedQ = normalizeViText(qStr);
        if (normalizedQ) {
          params.push(`%${normalizedQ}%`);
          conditions.push(`${buildUnaccentSqlExpr('u.ten_dia_danh')} LIKE $${params.length}`);
        }
      }

      const maxLimit = isAuthed ? 2000 : 12;
      const limit = Math.min(Math.max(Number(req.query.limit) || (isAuthed ? 200 : 6), 1), maxLimit);
      params.push(limit);

      const unions = existing.map(
        (t) => isAuthed
          ? `
            SELECT t.id, '${t}'::text AS source_table, t.maxa AS ma_xa, t.nhomdoituong AS nhom_lop,
                   ${buildNameExpr('t')} AS ten_dia_danh,
                   t.danhtuchung AS danh_tu_chung,
                   t.madoituong AS ma_doi_tuong,
                   ST_AsGeoJSON(t.geom, 8)::jsonb AS geometry
            FROM "${t}" t
            WHERE t.geom IS NOT NULL AND ${buildValidNameCondition('t')}
          `
          : `
            SELECT t.id, '${t}'::text AS source_table, t.maxa AS ma_xa,
                   ${buildNameExpr('t')} AS ten_dia_danh,
                   ST_AsGeoJSON(t.geom, 5)::jsonb AS geometry
            FROM "${t}" t
            WHERE t.geom IS NOT NULL AND ${buildValidNameCondition('t')}
          `
      );

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const result = await pool.query(
        `
          SELECT u.*, x.ten_xa
          FROM (${unions.join(' UNION ALL ')}) u
          LEFT JOIN xa x ON x.ma_xa = u.ma_xa
          ${whereClause}
          ORDER BY u.ten_dia_danh ASC
          LIMIT $${params.length}
        `,
        params
      );

      return res.json({ ready: true, total: result.rows.length, tables: existing, data: result.rows });
    } catch (error) {
      return next(error);
    }
  });

  // Tra cứu gộp 2 bảng tuyến địa danh 1:25.000 (chặn dump hàng loạt khi chưa đăng nhập)
  router.get('/api/places/lines', limitSearch, async (req, res, next) => {
    try {
      const requested = parseRequestedTables(req.query.tables || req.query.nhom_lop, LINE_TABLES);
      const existing = await queryExistingTables(requested);
      if (existing.length === 0) {
        return res.json(buildPendingDataResponse('tv_tuyen', 'Chưa nạp các bảng tuyến địa danh 1:25.000.'));
      }

      const isAuthed = Boolean(req.authUser);
      const qStr = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (!isAuthed && qStr.length < 2) {
        return res.status(400).json({ error: 'Vui lòng nhập ít nhất 2 ký tự để tìm kiếm.' });
      }

      const conditions = [];
      const params = [];
      if (req.query.ma_xa && isAuthed) {
        params.push(String(req.query.ma_xa).trim());
        conditions.push(`u.ma_xa = $${params.length}`);
      }
      if (qStr) {
        const normalizedQ = normalizeViText(qStr);
        if (normalizedQ) {
          params.push(`%${normalizedQ}%`);
          conditions.push(`${buildUnaccentSqlExpr('u.ten_tuyen')} LIKE $${params.length}`);
        }
      }

      const maxLimit = isAuthed ? 1000 : 12;
      const limit = Math.min(Math.max(Number(req.query.limit) || (isAuthed ? 200 : 6), 1), maxLimit);
      params.push(limit);

      const unions = existing.map(
        (t) => isAuthed
          ? `
            SELECT t.id, '${t}'::text AS source_table, t.maxa AS ma_xa, t.nhomdoituong AS nhom_lop,
                   ${buildNameExpr('t')} AS ten_tuyen,
                   t.shape_length AS chieu_dai_m,
                   ST_AsGeoJSON(ST_SimplifyPreserveTopology(t.geom, ${SIMPLIFY_LINE_TOL}), 6)::jsonb AS geometry
            FROM "${t}" t
            WHERE t.geom IS NOT NULL AND ${buildValidNameCondition('t')}
          `
          : `
            SELECT t.id, '${t}'::text AS source_table, t.maxa AS ma_xa,
                   ${buildNameExpr('t')} AS ten_tuyen,
                   ST_AsGeoJSON(ST_SimplifyPreserveTopology(t.geom, 0.0005), 5)::jsonb AS geometry
            FROM "${t}" t
            WHERE t.geom IS NOT NULL AND ${buildValidNameCondition('t')}
          `
      );

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const result = await pool.query(
        `
          SELECT u.*, x.ten_xa
          FROM (${unions.join(' UNION ALL ')}) u
          LEFT JOIN xa x ON x.ma_xa = u.ma_xa
          ${whereClause}
          ORDER BY u.ten_tuyen ASC
          LIMIT $${params.length}
        `,
        params
      );

      return res.json({ ready: true, total: result.rows.length, tables: existing, data: result.rows });
    } catch (error) {
      return next(error);
    }
  });

  // Danh sách cuộn tải dần cho bảng trượt từng lớp (không trả kèm geometry để nhẹ & chống tải hàng loạt)
  router.get('/api/places/list/:table', requireAuthRole(['dia_chinh', 'bien_tap', 'quan_ly', 'kiem_lam', 'quan_tri', 'giao_vien']), async (req, res, next) => {
    try {
      const table = normalizeTableName(req.params.table);
      if (!TABLE_SET.has(table)) {
        return res.status(400).json({ error: 'Tên bảng địa danh không hợp lệ.' });
      }
      if (!(await tableExists(pool, table))) {
        return res.json(buildPendingDataResponse(table, `Chưa nạp bảng ${table}.`));
      }

      const isLine = LINE_TABLES.includes(table);
      const qStr = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const maXa = typeof req.query.ma_xa === 'string' ? req.query.ma_xa.trim() : '';
      const limit = Math.min(Math.max(parseInt(String(req.query.limit || '100'), 10) || 100, 1), 100);
      const offset = Math.max(parseInt(String(req.query.offset || '0'), 10) || 0, 0);

      const params = [];
      const conditions = ['t.geom IS NOT NULL', buildValidNameCondition('t')];

      if (maXa) {
        params.push(maXa);
        conditions.push(
          isLine
            ? `(t.maxa = $${params.length} OR EXISTS (SELECT 1 FROM xa xf WHERE xf.ma_xa = $${params.length} AND ST_Intersects(t.geom, xf.geom)))`
            : `t.maxa = $${params.length}`
        );
      }
      if (qStr) {
        const normalizedQ = normalizeViText(qStr);
        if (normalizedQ) {
          params.push(`%${normalizedQ}%`);
          conditions.push(
            `(${buildUnaccentSqlExpr('t.tendiadanh')} LIKE $${params.length}`
            + ` OR ${buildUnaccentSqlExpr('x.ten_xa')} LIKE $${params.length}`
            + ` OR ${buildUnaccentSqlExpr('t.danhtuchung')} LIKE $${params.length})`
          );
        }
      }

      const whereClause = `WHERE ${conditions.join(' AND ')}`;
      const countRes = await pool.query(
        `SELECT COUNT(*)::int AS total FROM "${table}" t LEFT JOIN xa x ON x.ma_xa = t.maxa ${whereClause}`,
        params
      );
      const total = Number(countRes.rows[0]?.total || 0);

      const extraCol = isLine ? 't.shape_length AS chieu_dai_m' : 'NULL::numeric AS chieu_dai_m';
      const dataParams = [...params, limit, offset];
      const dataRes = await pool.query(
        `
          SELECT
            t.id,
            '${table}'::text AS source_table,
            ${buildNameExpr('t')} AS ten,
            t.danhtuchung AS danh_tu_chung,
            t.madoituong AS ma_doi_tuong,
            t.maxa AS ma_xa,
            x.ten_xa,
            ${extraCol}
          FROM "${table}" t
          LEFT JOIN xa x ON x.ma_xa = t.maxa
          ${whereClause}
          ORDER BY ${buildNameExpr('t')} ASC, t.id ASC
          LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `,
        dataParams
      );

      return res.json({
        ready: true,
        table,
        total,
        limit,
        offset,
        has_more: offset + dataRes.rows.length < total,
        data: dataRes.rows
      });
    } catch (error) {
      return next(error);
    }
  });

  // Giữ khung xác nhận cho bảng đề xuất/xác nhận sẽ bổ sung ở bước tiếp theo
  router.post('/api/places/points/:id/verify', requireAuthRole(['dia_chinh', 'quan_tri']), async (req, res, next) => {
    try {
      if (!(await tableExists(pool, 'dia_danh_diem'))) {
        return res.status(503).json(buildPendingDataResponse('dia_danh_diem', 'Chưa tạo bảng lưu trạng thái xác nhận điểm.'));
      }
      return res.status(501).json({ error: 'Chức năng xác nhận điểm trên 7 bảng sẽ cập nhật cùng hàng đợi kiểm duyệt.' });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/api/places/lines/:id/verify', requireAuthRole(['dia_chinh', 'quan_tri']), async (req, res, next) => {
    try {
      if (!(await tableExists(pool, 'dia_danh_tuyen'))) {
        return res.status(503).json(buildPendingDataResponse('dia_danh_tuyen', 'Chưa tạo bảng lưu trạng thái xác nhận tuyến.'));
      }
      return res.status(501).json({ error: 'Chức năng xác nhận tuyến trên 7 bảng sẽ cập nhật cùng hàng đợi kiểm duyệt.' });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createPlacesRouter };
