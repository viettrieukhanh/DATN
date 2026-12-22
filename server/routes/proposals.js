const express = require('express');
const { requireAuthRole } = require('../middlewares/auth');
const { tableExists, buildPendingDataResponse } = require('../utils/dbHelpers');
const {
  POINT_TABLES,
  LINE_TABLES,
  PROPOSAL_STATUSES,
  PROPOSAL_ACTIONS,
  normalizeTableName
} = require('../utils/placeTables');

const POINT_TABLE_SET = new Set(POINT_TABLES);
const LINE_TABLE_SET = new Set(LINE_TABLES);
const STATUS_SET = new Set(PROPOSAL_STATUSES);
const ACTION_SET = new Set(PROPOSAL_ACTIONS);

const EDITABLE_KEYS = [
  'tendiadanh',
  'danhtuchung',
  'danhturieng',
  'nhomdoituong',
  'madoituong',
  'danso',
  'dientich',
  'diachi',
  'phienhieumanhbando',
  'ghichu'
];

function sanitizeAttributes(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const key of EDITABLE_KEYS) {
    if (key in raw) {
      const val = raw[key];
      out[key] = val === null || val === undefined ? null : String(val).trim().slice(0, 500);
    }
  }
  return out;
}

function validateGeom(geom, kind) {
  if (!geom || typeof geom !== 'object' || !Array.isArray(geom.coordinates)) return false;
  if (kind === 'points') {
    if (geom.type !== 'Point' || geom.coordinates.length < 2) return false;
    const [lng, lat] = geom.coordinates;
    return Number.isFinite(lng) && Number.isFinite(lat) && lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90;
  }
  if (geom.type === 'LineString') {
    return geom.coordinates.length >= 2 && geom.coordinates.every(
      (pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])
        && pt[0] >= -180 && pt[0] <= 180 && pt[1] >= -90 && pt[1] <= 90
    );
  }
  if (geom.type === 'MultiLineString') {
    return geom.coordinates.length >= 1 && geom.coordinates.every(
      (line) => Array.isArray(line) && line.length >= 2 && line.every(
        (pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])
          && pt[0] >= -180 && pt[0] <= 180 && pt[1] >= -90 && pt[1] <= 90
      )
    );
  }
  return false;
}

function deriveDisplayName(attrs, fallbackRow) {
  const candidates = [
    attrs?.tendiadanh,
    attrs?.danhturieng,
    fallbackRow?.tendiadanh,
    fallbackRow?.tt_diadanh,
    fallbackRow?.danhturieng
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) return val.trim().slice(0, 255);
  }
  return null;
}

function getKindConfig(kind) {
  if (kind === 'points') {
    return {
      kind: 'points',
      proposalTable: 'de_xuat_hieu_chinh_diem',
      allowedTables: POINT_TABLE_SET,
      geomWrapSql: (expr) => `ST_SetSRID(ST_GeomFromGeoJSON(${expr}), 4326)`,
      emptyMsg: 'Chưa tạo bảng đề xuất chỉnh sửa điểm.'
    };
  }
  return {
    kind: 'lines',
    proposalTable: 'de_xuat_tuyen',
    allowedTables: LINE_TABLE_SET,
    geomWrapSql: (expr) => `ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${expr}), 4326))`,
    emptyMsg: 'Chưa tạo bảng đề xuất chỉnh sửa tuyến.'
  };
}

function createProposalsRouter({ pool, adminWriteLimiter }) {
  const router = express.Router();

  async function handleList(cfg, req, res, next) {
    try {
      if (!(await tableExists(pool, cfg.proposalTable))) {
        return res.json(buildPendingDataResponse(cfg.proposalTable, cfg.emptyMsg));
      }
      const conditions = [];
      const params = [];
      const status = typeof req.query.trang_thai === 'string' ? req.query.trang_thai.trim() : '';
      if (status && STATUS_SET.has(status)) {
        params.push(status);
        conditions.push(`p.trang_thai = $${params.length}`);
      }
      const sourceTable = normalizeTableName(req.query.source_table);
      if (sourceTable && cfg.allowedTables.has(sourceTable)) {
        params.push(sourceTable);
        conditions.push(`p.source_table = $${params.length}`);
      }
      const maXa = typeof req.query.ma_xa === 'string' ? req.query.ma_xa.trim() : '';
      if (maXa) {
        params.push(maXa);
        conditions.push(`p.ma_xa = $${params.length}`);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const result = await pool.query(
        `
          SELECT p.id, p.source_table, p.object_id, p.loai_thao_tac, p.ma_xa, x.ten_xa,
                 p.ten_hien_thi, p.du_lieu_cu, p.du_lieu_moi, p.trang_thai,
                 p.ghi_chu, p.ly_do_tu_choi, p.nguoi_gui, p.nguoi_xu_ly,
                 p.ngay_tao, p.ngay_cap_nhat,
                 ST_AsGeoJSON(p.geom_cu, 6)::jsonb AS geom_cu,
                 ST_AsGeoJSON(p.geom_moi, 6)::jsonb AS geom_moi
          FROM ${cfg.proposalTable} p
          LEFT JOIN xa x ON x.ma_xa = p.ma_xa
          ${where}
          ORDER BY p.ngay_tao DESC, p.id DESC
          LIMIT 500
        `,
        params
      );
      return res.json({ ready: true, total: result.rows.length, data: result.rows });
    } catch (error) {
      return next(error);
    }
  }

  async function handleCreate(cfg, req, res, next) {
    try {
      if (!(await tableExists(pool, cfg.proposalTable))) {
        return res.status(503).json(buildPendingDataResponse(cfg.proposalTable, cfg.emptyMsg));
      }

      const body = req.body || {};
      const sourceTable = normalizeTableName(body.source_table);
      if (!cfg.allowedTables.has(sourceTable)) {
        return res.status(400).json({ error: 'Bảng địa danh (source_table) không hợp lệ.' });
      }
      const action = typeof body.loai_thao_tac === 'string' ? body.loai_thao_tac.trim().toLowerCase() : '';
      if (!ACTION_SET.has(action)) {
        return res.status(400).json({ error: 'Loại thao tác phải là them, sua hoặc xoa.' });
      }

      const ghiChu = typeof body.ghi_chu === 'string' ? body.ghi_chu.trim().slice(0, 1000) : null;
      const nguoiGui = req.authUser?.ho_ten || 'Cán bộ địa chính';

      const newAttrs = sanitizeAttributes(body.du_lieu_moi);
      let newGeomJson = null;
      if (body.geom_moi !== undefined && body.geom_moi !== null) {
        if (!validateGeom(body.geom_moi, cfg.kind)) {
          return res.status(400).json({ error: 'Hình học mới (geom_moi) không hợp lệ hoặc ngoài chuẩn EPSG:4326.' });
        }
        newGeomJson = JSON.stringify(body.geom_moi);
      }

      let objectId = null;
      let oldRow = null;
      let oldGeomText = null;
      let oldAttrs = null;
      let resolvedMaXa = typeof body.ma_xa === 'string' && body.ma_xa.trim() ? body.ma_xa.trim() : null;

      if (action === 'them') {
        if (!newGeomJson) {
          return res.status(400).json({ error: 'Thao tác thêm mới bắt buộc có tọa độ/hình học (geom_moi).' });
        }
        if (!deriveDisplayName(newAttrs, null)) {
          return res.status(400).json({ error: 'Vui lòng nhập tên địa danh (tendiadanh).' });
        }
      } else {
        const parsedId = Number(body.object_id);
        if (!Number.isInteger(parsedId) || parsedId <= 0) {
          return res.status(400).json({ error: 'Thao tác sửa/xóa bắt buộc có object_id hợp lệ.' });
        }
        objectId = parsedId;

        if (!(await tableExists(pool, sourceTable))) {
          return res.status(404).json({ error: `Chưa có bảng gốc ${sourceTable}.` });
        }
        const origRes = await pool.query(
          `SELECT to_jsonb(t) - 'geom' AS attrs, ST_AsGeoJSON(t.geom, 6) AS geom_text, t.maxa
           FROM "${sourceTable}" t
           WHERE t.id = $1`,
          [objectId]
        );
        if (origRes.rows.length === 0) {
          return res.status(404).json({ error: `Không tìm thấy đối tượng id=${objectId} trong bảng ${sourceTable}.` });
        }
        oldRow = origRes.rows[0].attrs || {};
        oldAttrs = sanitizeAttributes(oldRow);
        oldGeomText = origRes.rows[0].geom_text || null;
        if (!resolvedMaXa && origRes.rows[0].maxa) {
          resolvedMaXa = String(origRes.rows[0].maxa).trim();
        }

        // Chặn tạo trùng yêu cầu đang chờ xử lý cho cùng 1 đối tượng
        const dupRes = await pool.query(
          `SELECT id FROM ${cfg.proposalTable}
           WHERE source_table = $1 AND object_id = $2 AND trang_thai IN ('cho_xu_ly', 'dang_xu_ly')
           LIMIT 1`,
          [sourceTable, objectId]
        );
        if (dupRes.rows.length > 0) {
          return res.status(409).json({
            error: `Đối tượng này đã có yêu cầu #${dupRes.rows[0].id} đang chờ/đang xử lý.`
          });
        }
      }

      // Kiểm tra / tự điền mã xã theo không gian
      if (resolvedMaXa) {
        const xaCheck = await pool.query('SELECT ma_xa FROM xa WHERE ma_xa = $1', [resolvedMaXa]);
        if (xaCheck.rows.length === 0) resolvedMaXa = null;
      }
      if (!resolvedMaXa && (newGeomJson || oldGeomText)) {
        const geomForXa = newGeomJson || oldGeomText;
        const xaSpatial = await pool.query(
          `SELECT ma_xa FROM xa WHERE ST_Intersects(geom, ST_SetSRID(ST_GeomFromGeoJSON($1::text), 4326)) LIMIT 1`,
          [geomForXa]
        );
        resolvedMaXa = xaSpatial.rows[0]?.ma_xa || null;
      }

      const displayName = deriveDisplayName(newAttrs, oldRow);
      const geomCuExpr = `CASE WHEN $5::text IS NULL THEN NULL ELSE ${cfg.geomWrapSql('$5::text')} END`;
      const geomMoiExpr = `CASE WHEN $6::text IS NULL THEN NULL ELSE ${cfg.geomWrapSql('$6::text')} END`;

      const insertRes = await pool.query(
        `
          INSERT INTO ${cfg.proposalTable} (
            source_table, object_id, loai_thao_tac, ma_xa,
            geom_cu, geom_moi, du_lieu_cu, du_lieu_moi,
            ten_hien_thi, ghi_chu, nguoi_gui
          )
          VALUES ($1, $2, $3, $4, ${geomCuExpr}, ${geomMoiExpr}, $7::jsonb, $8::jsonb, $9, $10, $11)
          RETURNING id, source_table, object_id, loai_thao_tac, ma_xa, ten_hien_thi, trang_thai, ngay_tao
        `,
        [
          sourceTable,
          objectId,
          action,
          resolvedMaXa,
          oldGeomText,
          action === 'xoa' ? null : newGeomJson,
          oldAttrs ? JSON.stringify(oldAttrs) : null,
          action === 'xoa' ? null : JSON.stringify(newAttrs),
          displayName,
          ghiChu,
          nguoiGui
        ]
      );

      return res.status(201).json({ success: true, data: insertRes.rows[0] });
    } catch (error) {
      return next(error);
    }
  }

  async function handleUpdateStatus(cfg, req, res, next) {
    try {
      if (!(await tableExists(pool, cfg.proposalTable))) {
        return res.status(503).json(buildPendingDataResponse(cfg.proposalTable, cfg.emptyMsg));
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'ID đề xuất không hợp lệ.' });
      }
      const body = req.body || {};
      const nextStatus = typeof body.trang_thai === 'string' ? body.trang_thai.trim() : '';
      if (!STATUS_SET.has(nextStatus)) {
        return res.status(400).json({ error: `Trạng thái phải thuộc: ${PROPOSAL_STATUSES.join(', ')}.` });
      }
      if (req.userRole === 'bien_tap' && nextStatus !== 'dang_xu_ly') {
        return res.status(403).json({ error: 'Bên xử lý địa danh chỉ được đánh dấu "Đang xử lý". Trạng thái hoàn tất/từ chối do Quản trị viên xác nhận.' });
      }
      const reason = typeof body.ly_do_tu_choi === 'string' ? body.ly_do_tu_choi.trim().slice(0, 1000) : null;
      if (nextStatus === 'tu_choi' && !reason) {
        return res.status(400).json({ error: 'Vui lòng nhập lý do khi từ chối yêu cầu.' });
      }
      const handler = req.authUser?.ho_ten || 'Quản trị viên';

      const result = await pool.query(
        `
          UPDATE ${cfg.proposalTable}
          SET trang_thai = $1::varchar,
              ly_do_tu_choi = CASE WHEN $1::varchar = 'tu_choi' THEN $2 ELSE ly_do_tu_choi END,
              nguoi_xu_ly = $3,
              ngay_cap_nhat = NOW()
          WHERE id = $4
          RETURNING id, source_table, object_id, loai_thao_tac, trang_thai, ly_do_tu_choi, nguoi_xu_ly, ngay_cap_nhat
        `,
        [nextStatus, reason, handler, id]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Không tìm thấy yêu cầu đề xuất.' });
      }
      return res.json({ success: true, data: result.rows[0] });
    } catch (error) {
      return next(error);
    }
  }

  async function handleDelete(cfg, req, res, next) {
    try {
      if (!(await tableExists(pool, cfg.proposalTable))) {
        return res.status(503).json(buildPendingDataResponse(cfg.proposalTable, cfg.emptyMsg));
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'ID đề xuất không hợp lệ.' });
      }

      const role = req.userRole;
      const whereClause = role === 'quan_tri'
        ? 'WHERE id = $1'
        : `WHERE id = $1 AND trang_thai = 'cho_xu_ly'`;

      const result = await pool.query(
        `DELETE FROM ${cfg.proposalTable} ${whereClause} RETURNING id`,
        [id]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Không tìm thấy yêu cầu hoặc yêu cầu đã được tiếp nhận xử lý.' });
      }
      return res.json({ success: true, id: result.rows[0].id });
    } catch (error) {
      return next(error);
    }
  }

  const ptsCfg = getKindConfig('points');
  const linesCfg = getKindConfig('lines');

  router.get('/api/proposals/points', requireAuthRole(['dia_chinh', 'bien_tap', 'quan_tri']), (req, res, next) => handleList(ptsCfg, req, res, next));
  router.get('/api/proposals/lines', requireAuthRole(['dia_chinh', 'bien_tap', 'quan_tri']), (req, res, next) => handleList(linesCfg, req, res, next));

  router.post('/api/proposals/points', adminWriteLimiter, requireAuthRole(['dia_chinh', 'quan_tri']), (req, res, next) => handleCreate(ptsCfg, req, res, next));
  router.post('/api/proposals/lines', adminWriteLimiter, requireAuthRole(['dia_chinh', 'quan_tri']), (req, res, next) => handleCreate(linesCfg, req, res, next));

  router.patch('/api/proposals/points/:id', adminWriteLimiter, requireAuthRole(['bien_tap', 'quan_tri']), (req, res, next) => handleUpdateStatus(ptsCfg, req, res, next));
  router.patch('/api/proposals/lines/:id', adminWriteLimiter, requireAuthRole(['bien_tap', 'quan_tri']), (req, res, next) => handleUpdateStatus(linesCfg, req, res, next));

  router.delete('/api/proposals/points/:id', adminWriteLimiter, requireAuthRole(['dia_chinh', 'quan_tri']), (req, res, next) => handleDelete(ptsCfg, req, res, next));
  router.delete('/api/proposals/lines/:id', adminWriteLimiter, requireAuthRole(['dia_chinh', 'quan_tri']), (req, res, next) => handleDelete(linesCfg, req, res, next));

  // Xuất GeoJSON (EPSG:4326) để bên xử lý địa danh đưa vào ArcGIS/QGIS
  router.get('/api/proposals/export', requireAuthRole(['bien_tap', 'quan_tri']), async (req, res, next) => {
    try {
      const kind = req.query.kind === 'lines' ? 'lines' : 'points';
      const cfg = getKindConfig(kind);
      if (!(await tableExists(pool, cfg.proposalTable))) {
        return res.status(404).json(buildPendingDataResponse(cfg.proposalTable, cfg.emptyMsg));
      }

      const conditions = [];
      const params = [];
      const status = typeof req.query.trang_thai === 'string' ? req.query.trang_thai.trim() : '';
      if (status && STATUS_SET.has(status)) {
        params.push(status);
        conditions.push(`p.trang_thai = $${params.length}`);
      }
      const sourceTable = normalizeTableName(req.query.source_table);
      if (sourceTable && cfg.allowedTables.has(sourceTable)) {
        params.push(sourceTable);
        conditions.push(`p.source_table = $${params.length}`);
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      const { rows } = await pool.query(
        `
          SELECT jsonb_build_object(
            'type', 'FeatureCollection',
            'crs', jsonb_build_object('type', 'name', 'properties', jsonb_build_object('name', 'EPSG:4326')),
            'features', COALESCE(jsonb_agg(
              jsonb_build_object(
                'type', 'Feature',
                'geometry', ST_AsGeoJSON(COALESCE(p.geom_moi, p.geom_cu), 7)::jsonb,
                'properties', jsonb_build_object(
                  'proposal_id', p.id,
                  'source_table', p.source_table,
                  'object_id', p.object_id,
                  'loai_thao_tac', p.loai_thao_tac,
                  'trang_thai', p.trang_thai,
                  'ma_xa', p.ma_xa,
                  'ten_xa', x.ten_xa,
                  'ten_hien_thi', p.ten_hien_thi,
                  'ghi_chu', p.ghi_chu,
                  'nguoi_gui', p.nguoi_gui,
                  'ngay_tao', p.ngay_tao,
                  'du_lieu_cu', p.du_lieu_cu,
                  'du_lieu_moi', p.du_lieu_moi
                )
              )
            ), '[]'::jsonb)
          ) AS geojson
          FROM ${cfg.proposalTable} p
          LEFT JOIN xa x ON x.ma_xa = p.ma_xa
          ${where}
        `,
        params
      );

      const fname = `de_xuat_${kind}_${sourceTable || 'tat_ca'}_${status || 'tat_ca'}.geojson`;
      res.setHeader('Content-Type', 'application/geo+json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      return res.json(rows[0].geojson);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createProposalsRouter };
