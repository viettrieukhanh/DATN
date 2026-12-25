const express = require('express');
const { requireAuthRole } = require('../middlewares/auth');
const { tableExists, buildPendingDataResponse } = require('../utils/dbHelpers');
const {
  DEFAULT_VN2000_CRS,
  getCrsByCode,
  buildTransformFrom4326SqlExpr
} = require('../services/geoImportService');
const { buildProposalShapefileZip } = require('../services/shpExportService');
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
const EDITOR_PATCH_STATUSES = new Set(['dang_xu_ly', 'tu_choi']);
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
  'ghichu',
  'kieu_chinh_sua',
  'tuyen_gop_id',
  'ten_doan_2'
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
      // Cán bộ địa chính chỉ xem đề xuất do chính tài khoản mình gửi (FK nguoi_gui_id); bien_tap/quan_ly/quan_tri xem toàn bộ.
      if (req.userRole === 'dia_chinh') {
        params.push(Number(req.authUser?.id) || -1);
        conditions.push(`p.nguoi_gui_id = $${params.length}`);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const result = await pool.query(
        `
          SELECT p.id, p.source_table, p.object_id, p.loai_thao_tac, p.ma_xa, x.ten_xa,
                 p.ten_hien_thi, p.du_lieu_cu, p.du_lieu_moi, p.trang_thai,
                 p.ghi_chu, p.ly_do_tu_choi, p.nguoi_gui_id, p.nguoi_gui, p.nguoi_xu_ly,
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
      if (action === 'xoa' && !ghiChu) {
        return res.status(400).json({ error: 'Vui lòng nhập lý do khi đề xuất xóa.' });
      }
      const nguoiGuiId = Number.isInteger(req.authUser?.id) && req.authUser.id > 0 ? req.authUser.id : null;
      const nguoiGui = req.authUser?.ho_ten || 'Cán bộ địa chính';

      const newAttrs = sanitizeAttributes(body.du_lieu_moi);
      let newGeomJson = null;
      if (body.geom_moi !== undefined && body.geom_moi !== null) {
        if (!validateGeom(body.geom_moi, cfg.kind)) {
          return res.status(400).json({ error: 'Hình học mới (geom_moi) không hợp lệ hoặc ngoài chuẩn EPSG:4326.' });
        }
        newGeomJson = JSON.stringify(body.geom_moi);
      }

      const runCreate = async (client) => {
        if (typeof pool.connect === 'function') {
          const lockRes = await client.query('SELECT pg_try_advisory_xact_lock_shared(hashtext($1)) AS locked', [sourceTable]);
          if (lockRes.rows[0] && lockRes.rows[0].locked === false) {
            return { status: 409, error: 'Lớp dữ liệu này đang được Quản lý cập nhật, vui lòng tải lại bản đồ sau vài giây.' };
          }
        }

        let objectId = null;
        let oldRow = null;
        let oldGeomText = null;
        let oldAttrs = null;
        let resolvedMaXa = typeof body.ma_xa === 'string' && body.ma_xa.trim() ? body.ma_xa.trim() : null;

        if (action === 'them') {
          if (!newGeomJson) {
            return { status: 400, error: 'Thao tác thêm mới bắt buộc có tọa độ/hình học (geom_moi).' };
          }
          if (!deriveDisplayName(newAttrs, null)) {
            return { status: 400, error: 'Vui lòng nhập tên địa danh (tendiadanh).' };
          }
        } else {
          const parsedId = Number(body.object_id);
          if (!Number.isInteger(parsedId) || parsedId <= 0) {
            return { status: 400, error: 'Thao tác sửa/xóa bắt buộc có object_id hợp lệ.' };
          }
          objectId = parsedId;

          if (!(await tableExists(client, sourceTable))) {
            return { status: 404, error: `Chưa có bảng gốc ${sourceTable}.` };
          }
          const origRes = await client.query(
            `SELECT to_jsonb(t) - 'geom' AS attrs, ST_AsGeoJSON(t.geom, 6) AS geom_text, t.maxa
             FROM "${sourceTable}" t
             WHERE t.id = $1`,
            [objectId]
          );
          if (origRes.rows.length === 0) {
            return {
              status: 404,
              error: 'Đối tượng gốc đã thay đổi sau đợt cập nhật dữ liệu mới — vui lòng tải lại bản đồ rồi thao tác lại.'
            };
          }
          oldRow = origRes.rows[0].attrs || {};
          oldAttrs = sanitizeAttributes(oldRow);
          oldGeomText = origRes.rows[0].geom_text || null;
          if (!resolvedMaXa && origRes.rows[0].maxa) {
            resolvedMaXa = String(origRes.rows[0].maxa).trim();
          }

          // Chặn tạo trùng yêu cầu đang chờ xử lý cho cùng 1 đối tượng
          const dupRes = await client.query(
            `SELECT id FROM ${cfg.proposalTable}
             WHERE source_table = $1 AND object_id = $2 AND trang_thai IN ('cho_xu_ly', 'dang_xu_ly')
             LIMIT 1`,
            [sourceTable, objectId]
          );
          if (dupRes.rows.length > 0) {
            return {
              status: 409,
              error: `Đối tượng này đã có yêu cầu #${dupRes.rows[0].id} đang chờ/đang xử lý.`
            };
          }
        }

        // Kiểm tra / tự điền mã xã theo không gian
        if (resolvedMaXa) {
          const xaCheck = await client.query('SELECT ma_xa FROM xa WHERE ma_xa = $1', [resolvedMaXa]);
          if (xaCheck.rows.length === 0) resolvedMaXa = null;
        }
        if (!resolvedMaXa && (newGeomJson || oldGeomText)) {
          const geomForXa = newGeomJson || oldGeomText;
          const xaSpatial = await client.query(
            `SELECT ma_xa FROM xa WHERE ST_Intersects(geom, ST_SetSRID(ST_GeomFromGeoJSON($1::text), 4326)) LIMIT 1`,
            [geomForXa]
          );
          resolvedMaXa = xaSpatial.rows[0]?.ma_xa || null;
        }

        const displayName = deriveDisplayName(newAttrs, oldRow);
        const geomCuExpr = `CASE WHEN $5::text IS NULL THEN NULL ELSE ${cfg.geomWrapSql('$5::text')} END`;
        const geomMoiExpr = `CASE WHEN $6::text IS NULL THEN NULL ELSE ${cfg.geomWrapSql('$6::text')} END`;

        const insertRes = await client.query(
          `
            INSERT INTO ${cfg.proposalTable} (
              source_table, object_id, loai_thao_tac, ma_xa,
              geom_cu, geom_moi, du_lieu_cu, du_lieu_moi,
              ten_hien_thi, ghi_chu, nguoi_gui_id, nguoi_gui
            )
            VALUES ($1, $2, $3, $4, ${geomCuExpr}, ${geomMoiExpr}, $7::jsonb, $8::jsonb, $9, $10, $11, $12)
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
            nguoiGuiId,
            nguoiGui
          ]
        );
        return { data: insertRes.rows[0] };
      };

      let createRes;
      if (typeof pool.connect === 'function') {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          createRes = await runCreate(client);
          if (createRes.status) {
            await client.query('ROLLBACK');
          } else {
            await client.query('COMMIT');
          }
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      } else {
        createRes = await runCreate(pool);
      }

      if (createRes.status) {
        return res.status(createRes.status).json({ error: createRes.error });
      }
      return res.status(201).json({ success: true, data: createRes.data });
    } catch (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'Đối tượng này đang có một yêu cầu chỉnh sửa khác chờ xử lý.' });
      }
      return next(error);
    }
  }

  async function handleUpdate(cfg, req, res, next) {
    try {
      if (!(await tableExists(pool, cfg.proposalTable))) {
        return res.status(503).json(buildPendingDataResponse(cfg.proposalTable, cfg.emptyMsg));
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'ID đề xuất không hợp lệ.' });
      }

      const existingRes = await pool.query(
        `
          SELECT id, source_table, object_id, loai_thao_tac, ma_xa, trang_thai,
                 nguoi_gui_id, nguoi_gui, ghi_chu, du_lieu_cu, du_lieu_moi,
                 ST_AsGeoJSON(geom_moi, 6) AS geom_moi_text
          FROM ${cfg.proposalTable}
          WHERE id = $1
        `,
        [id]
      );
      if (existingRes.rows.length === 0) {
        return res.status(404).json({ error: 'Không tìm thấy yêu cầu đề xuất.' });
      }
      const existing = existingRes.rows[0];
      if (existing.trang_thai !== 'cho_xu_ly') {
        return res.status(409).json({
          error: 'Chỉ có thể chỉnh sửa đề xuất đang ở trạng thái "Chờ xử lý".'
        });
      }
      if (
        req.userRole !== 'quan_tri'
        && (existing.nguoi_gui_id === null || Number(existing.nguoi_gui_id) !== Number(req.authUser?.id))
      ) {
        return res.status(403).json({ error: 'Bạn chỉ có thể chỉnh sửa đề xuất do chính mình gửi.' });
      }

      const body = req.body || {};
      const ghiChu =
        body.ghi_chu !== undefined
          ? (typeof body.ghi_chu === 'string' ? body.ghi_chu.trim().slice(0, 1000) || null : null)
          : existing.ghi_chu;

      if (existing.loai_thao_tac === 'xoa') {
        if (!ghiChu) {
          return res.status(400).json({ error: 'Vui lòng nhập lý do khi đề xuất xóa.' });
        }
        const updDel = await pool.query(
          `
            UPDATE ${cfg.proposalTable}
            SET ghi_chu = $1, ngay_cap_nhat = NOW()
            WHERE id = $2 AND trang_thai = 'cho_xu_ly'
            RETURNING id, source_table, object_id, loai_thao_tac, ma_xa, ten_hien_thi, trang_thai, ghi_chu, ngay_cap_nhat
          `,
          [ghiChu, id]
        );
        if (updDel.rows.length === 0) {
          return res.status(409).json({ error: 'Đề xuất đã được tiếp nhận xử lý, không thể chỉnh sửa.' });
        }
        return res.json({ success: true, data: updDel.rows[0] });
      }

      const newAttrs = body.du_lieu_moi !== undefined
        ? sanitizeAttributes(body.du_lieu_moi)
        : (existing.du_lieu_moi || {});

      let newGeomJson = existing.geom_moi_text || null;
      let geomChanged = false;
      if (body.geom_moi !== undefined) {
        if (body.geom_moi === null) {
          newGeomJson = null;
          geomChanged = true;
        } else {
          if (!validateGeom(body.geom_moi, cfg.kind)) {
            return res.status(400).json({ error: 'Hình học mới (geom_moi) không hợp lệ hoặc ngoài chuẩn EPSG:4326.' });
          }
          newGeomJson = JSON.stringify(body.geom_moi);
          geomChanged = true;
        }
      }
      if (existing.loai_thao_tac === 'them' && !newGeomJson) {
        return res.status(400).json({ error: 'Đề xuất thêm mới bắt buộc có tọa độ/hình học (geom_moi).' });
      }

      const displayName = deriveDisplayName(newAttrs, existing.du_lieu_cu);
      if (existing.loai_thao_tac === 'them' && !displayName) {
        return res.status(400).json({ error: 'Vui lòng nhập tên địa danh (tendiadanh).' });
      }

      let resolvedMaXa = existing.ma_xa || null;
      if (geomChanged) {
        if (newGeomJson) {
          const xaSpatial = await pool.query(
            `SELECT ma_xa FROM xa WHERE ST_Intersects(geom, ST_SetSRID(ST_GeomFromGeoJSON($1::text), 4326)) LIMIT 1`,
            [newGeomJson]
          );
          resolvedMaXa = xaSpatial.rows[0]?.ma_xa || null;
        } else {
          resolvedMaXa = existing.ma_xa || null;
        }
      }

      const geomMoiExpr = `CASE WHEN $1::text IS NULL THEN NULL ELSE ${cfg.geomWrapSql('$1::text')} END`;
      const updRes = await pool.query(
        `
          UPDATE ${cfg.proposalTable}
          SET geom_moi = ${geomMoiExpr},
              du_lieu_moi = $2::jsonb,
              ten_hien_thi = $3,
              ghi_chu = $4,
              ma_xa = $5,
              ngay_cap_nhat = NOW()
          WHERE id = $6 AND trang_thai = 'cho_xu_ly'
          RETURNING id, source_table, object_id, loai_thao_tac, ma_xa, ten_hien_thi, trang_thai, ghi_chu, ngay_cap_nhat
        `,
        [newGeomJson, JSON.stringify(newAttrs), displayName, ghiChu, resolvedMaXa, id]
      );
      if (updRes.rows.length === 0) {
        return res.status(409).json({ error: 'Đề xuất đã được tiếp nhận xử lý, không thể chỉnh sửa.' });
      }
      return res.json({ success: true, data: updRes.rows[0] });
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
      if (nextStatus === 'da_xu_ly') {
        return res.status(400).json({
          error: "Trạng thái 'Đã xử lý' được hệ thống tự động cập nhật khi Cán bộ quản lý phê duyệt lô GeoJSON."
        });
      }
      if (!EDITOR_PATCH_STATUSES.has(nextStatus)) {
        return res.status(400).json({
          error: 'Biên tập chỉ được chuyển trạng thái sang: dang_xu_ly (Tiếp thu) hoặc tu_choi (Từ chối).'
        });
      }
      const reason = typeof body.ly_do_tu_choi === 'string' ? body.ly_do_tu_choi.trim().slice(0, 1000) : null;
      if (nextStatus === 'tu_choi' && !reason) {
        return res.status(400).json({ error: 'Vui lòng nhập lý do khi từ chối yêu cầu.' });
      }
      const handler = req.authUser?.ho_ten || 'Cán bộ biên tập';

      if (nextStatus === 'tu_choi' && (await tableExists(pool, 'lich_su_de_xuat')) && typeof pool.connect === 'function') {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const selRes = await client.query(
            `SELECT id, source_table, object_id, loai_thao_tac, ma_xa, ten_hien_thi,
                    du_lieu_cu, du_lieu_moi, ghi_chu, nguoi_gui_id, nguoi_gui, ngay_tao,
                    CASE WHEN COALESCE(geom_moi, geom_cu) IS NOT NULL THEN ST_X(ST_PointOnSurface(COALESCE(geom_moi, geom_cu))) ELSE NULL END AS lng,
                    CASE WHEN COALESCE(geom_moi, geom_cu) IS NOT NULL THEN ST_Y(ST_PointOnSurface(COALESCE(geom_moi, geom_cu))) ELSE NULL END AS lat
             FROM ${cfg.proposalTable}
             WHERE id = $1 AND trang_thai IN ('cho_xu_ly', 'dang_xu_ly')
             FOR UPDATE`,
            [id]
          );
          const row = selRes.rows[0];
          if (!row) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Không tìm thấy yêu cầu đề xuất hoặc đã được xử lý trước đó.' });
          }

          const insRes = await client.query(
            `INSERT INTO lich_su_de_xuat (
               proposal_id, loai_de_xuat, source_table, object_id, loai_thao_tac, ma_xa,
               ten_hien_thi, du_lieu_cu, du_lieu_moi, ket_qua, batch_id, ghi_chu,
               ly_do_tu_choi, nguoi_gui_id, nguoi_gui, nguoi_xu_ly, lng, lat, ngay_gui, ngay_xu_ly
             ) VALUES (
               $1, $2, $3, $4, $5, $6,
               $7, $8::jsonb, $9::jsonb, 'tu_choi', NULL, $10,
               $11, $12, $13, $14, $15, $16, $17, NOW()
             )
             RETURNING id, ngay_luu_tru`,
            [
              row.id,
              cfg.kind,
              row.source_table,
              row.object_id,
              row.loai_thao_tac,
              row.ma_xa,
              row.ten_hien_thi,
              row.du_lieu_cu ? JSON.stringify(row.du_lieu_cu) : null,
              row.du_lieu_moi ? JSON.stringify(row.du_lieu_moi) : null,
              row.ghi_chu,
              reason,
              row.nguoi_gui_id ?? null,
              row.nguoi_gui,
              handler,
              row.lng ?? null,
              row.lat ?? null,
              row.ngay_tao
            ]
          );
          await client.query(`DELETE FROM ${cfg.proposalTable} WHERE id = $1`, [id]);
          await client.query('COMMIT');

          const archivedRow = insRes.rows[0] || {};
          return res.json({
            success: true,
            archived: true,
            data: {
              id: row.id,
              source_table: row.source_table,
              object_id: row.object_id,
              loai_thao_tac: row.loai_thao_tac,
              trang_thai: 'tu_choi',
              ly_do_tu_choi: reason,
              nguoi_xu_ly: handler,
              ngay_cap_nhat: archivedRow.ngay_luu_tru || new Date().toISOString(),
              history_id: archivedRow.id || null
            }
          });
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      }

      const result = await pool.query(
        `
          UPDATE ${cfg.proposalTable}
          SET trang_thai = $1::varchar,
              ly_do_tu_choi = CASE WHEN $1::varchar = 'tu_choi' THEN $2 ELSE ly_do_tu_choi END,
              nguoi_xu_ly = $3,
              ngay_cap_nhat = NOW()
          WHERE id = $4 AND trang_thai = 'cho_xu_ly'
          RETURNING id, source_table, object_id, loai_thao_tac, trang_thai, ly_do_tu_choi, nguoi_xu_ly, ngay_cap_nhat
        `,
        [nextStatus, reason, handler, id]
      );
      if (result.rows.length === 0) {
        return res.status(409).json({ error: 'Không tìm thấy yêu cầu ở trạng thái Chờ xử lý.' });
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
      const deleteParams = [id];
      let whereClause = 'WHERE id = $1';
      if (role !== 'quan_tri') {
        deleteParams.push(Number(req.authUser?.id) || -1);
        whereClause = `WHERE id = $1 AND trang_thai = 'cho_xu_ly' AND nguoi_gui_id = $2`;
      }

      const result = await pool.query(
        `DELETE FROM ${cfg.proposalTable} ${whereClause} RETURNING id`,
        deleteParams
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

  router.get('/api/proposals/points', requireAuthRole(['dia_chinh', 'bien_tap', 'quan_ly', 'quan_tri']), (req, res, next) => handleList(ptsCfg, req, res, next));
  router.get('/api/proposals/lines', requireAuthRole(['dia_chinh', 'bien_tap', 'quan_ly', 'quan_tri']), (req, res, next) => handleList(linesCfg, req, res, next));

  router.post('/api/proposals/points', adminWriteLimiter, requireAuthRole(['dia_chinh', 'quan_tri']), (req, res, next) => handleCreate(ptsCfg, req, res, next));
  router.post('/api/proposals/lines', adminWriteLimiter, requireAuthRole(['dia_chinh', 'quan_tri']), (req, res, next) => handleCreate(linesCfg, req, res, next));

  router.put('/api/proposals/points/:id', adminWriteLimiter, requireAuthRole(['dia_chinh', 'quan_tri']), (req, res, next) => handleUpdate(ptsCfg, req, res, next));
  router.put('/api/proposals/lines/:id', adminWriteLimiter, requireAuthRole(['dia_chinh', 'quan_tri']), (req, res, next) => handleUpdate(linesCfg, req, res, next));

  router.patch('/api/proposals/points/:id', adminWriteLimiter, requireAuthRole(['bien_tap']), (req, res, next) => handleUpdateStatus(ptsCfg, req, res, next));
  router.patch('/api/proposals/lines/:id', adminWriteLimiter, requireAuthRole(['bien_tap']), (req, res, next) => handleUpdateStatus(linesCfg, req, res, next));

  router.delete('/api/proposals/points/:id', adminWriteLimiter, requireAuthRole(['dia_chinh']), (req, res, next) => handleDelete(ptsCfg, req, res, next));
  router.delete('/api/proposals/lines/:id', adminWriteLimiter, requireAuthRole(['dia_chinh']), (req, res, next) => handleDelete(linesCfg, req, res, next));

  // Lịch sử rà soát đề xuất (đã cập nhật qua lô hoặc đã bị từ chối kèm lý do)
  router.get('/api/proposals/history', requireAuthRole(['dia_chinh', 'bien_tap', 'quan_ly', 'quan_tri']), async (req, res, next) => {
    try {
      if (!(await tableExists(pool, 'lich_su_de_xuat'))) {
        return res.json(buildPendingDataResponse('lich_su_de_xuat', 'Chưa tạo bảng lịch sử rà soát đề xuất.'));
      }
      const conditions = [];
      const params = [];
      const ketQua = typeof req.query.ket_qua === 'string' ? req.query.ket_qua.trim() : '';
      if (ketQua === 'da_cap_nhat' || ketQua === 'tu_choi') {
        params.push(ketQua);
        conditions.push(`h.ket_qua = $${params.length}`);
      }
      const loaiDeXuat = typeof req.query.loai_de_xuat === 'string' ? req.query.loai_de_xuat.trim() : '';
      if (loaiDeXuat === 'points' || loaiDeXuat === 'lines') {
        params.push(loaiDeXuat);
        conditions.push(`h.loai_de_xuat = $${params.length}`);
      }
      const sourceTable = normalizeTableName(req.query.source_table);
      if (sourceTable && (POINT_TABLE_SET.has(sourceTable) || LINE_TABLE_SET.has(sourceTable))) {
        params.push(sourceTable);
        conditions.push(`h.source_table = $${params.length}`);
      }
      if (req.userRole === 'dia_chinh') {
        params.push(Number(req.authUser?.id) || -1);
        conditions.push(`h.nguoi_gui_id = $${params.length}`);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows } = await pool.query(
        `
          SELECT h.id, h.proposal_id, h.loai_de_xuat, h.source_table, h.object_id, h.loai_thao_tac,
                 h.ma_xa, x.ten_xa, h.ten_hien_thi, h.du_lieu_cu, h.du_lieu_moi, h.ket_qua,
                 h.batch_id, h.ghi_chu, h.ly_do_tu_choi, h.nguoi_gui_id, h.nguoi_gui, h.nguoi_xu_ly,
                 h.nguoi_duyet_lo, h.lng, h.lat, h.ngay_gui, h.ngay_xu_ly, h.ngay_luu_tru
          FROM lich_su_de_xuat h
          LEFT JOIN xa x ON x.ma_xa = h.ma_xa
          ${where}
          ORDER BY h.ngay_luu_tru DESC, h.id DESC
          LIMIT 500
        `,
        params
      );
      return res.json({ ready: true, total: rows.length, data: rows });
    } catch (error) {
      return next(error);
    }
  });

  // Xuất GeoJSON hoặc Shapefile (.zip) theo hệ tọa độ yêu cầu (mặc định VN-2000 EPSG:3405) cho ArcGIS/QGIS
  router.get('/api/proposals/export', requireAuthRole(['bien_tap', 'quan_ly', 'quan_tri']), async (req, res, next) => {
    try {
      const kind = req.query.kind === 'lines' ? 'lines' : 'points';
      const format = typeof req.query.format === 'string' && req.query.format.trim()
        ? req.query.format.trim().toLowerCase()
        : 'geojson';
      if (format !== 'geojson' && format !== 'shp') {
        return res.status(400).json({ error: 'Định dạng xuất không hợp lệ (chỉ hỗ trợ geojson hoặc shp).' });
      }
      const cfg = getKindConfig(kind);
      if (!(await tableExists(pool, cfg.proposalTable))) {
        return res.status(404).json(buildPendingDataResponse(cfg.proposalTable, cfg.emptyMsg));
      }

      const rawCrs = typeof req.query.crs === 'string' && req.query.crs.trim()
        ? req.query.crs.trim()
        : DEFAULT_VN2000_CRS;
      const targetCrs = getCrsByCode(rawCrs);
      if (!targetCrs) {
        return res.status(400).json({ error: 'Hệ tọa độ xuất không hợp lệ.' });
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

      params.push(targetCrs.geojsonCrsName);
      const crsParamIdx = params.length;
      const exportedGeomExpr = buildTransformFrom4326SqlExpr('COALESCE(p.geom_moi, p.geom_cu)', targetCrs);
      const precision = targetCrs.isProjected ? 3 : 7;

      const { rows } = await pool.query(
        `
          SELECT jsonb_build_object(
            'type', 'FeatureCollection',
            'crs', jsonb_build_object('type', 'name', 'properties', jsonb_build_object('name', $${crsParamIdx}::text)),
            'features', COALESCE(jsonb_agg(
              jsonb_build_object(
                'type', 'Feature',
                'geometry', ST_AsGeoJSON(${exportedGeomExpr}, ${precision})::jsonb,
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
                  'nguoi_xu_ly', p.nguoi_xu_ly,
                  'ngay_cap_nhat', p.ngay_cap_nhat,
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

      const baseName = `de_xuat_${kind}_${sourceTable || 'tat_ca'}_${status || 'tat_ca'}_${targetCrs.fileTag}`;
      if (format === 'shp') {
        const zipBuffer = buildProposalShapefileZip({
          baseName,
          kind,
          features: rows[0].geojson?.features || [],
          esriWkt: targetCrs.esriWkt || ''
        });
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}.zip"`);
        return res.send(zipBuffer);
      }

      res.setHeader('Content-Type', 'application/geo+json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}.geojson"`);
      return res.json(rows[0].geojson);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createProposalsRouter, sanitizeAttributes };
