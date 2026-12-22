const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { requireAuthRole } = require('../middlewares/auth');
const { inspectImport, reprojectGeoJson, applyGeoJsonImport } = require('../services/geoImportService');
const { invalidatePlaceTilesCache } = require('./vectorTiles');
const { isPlaceTable, normalizeTableName } = require('../utils/placeTables');
const { tableExists, buildPendingDataResponse } = require('../utils/dbHelpers');

const STAGING_DIR = path.join(__dirname, '..', 'uploads_staging');

function ensureStagingDir() {
  if (!fs.existsSync(STAGING_DIR)) {
    fs.mkdirSync(STAGING_DIR, { recursive: true });
  }
}

function safeResolveStagedFile(storedFile) {
  const base = path.basename(String(storedFile || ''));
  const full = path.resolve(STAGING_DIR, base);
  if (!full.startsWith(path.resolve(STAGING_DIR) + path.sep)) {
    throw Object.assign(new Error('Đường dẫn file chờ duyệt không hợp lệ.'), { statusCode: 400 });
  }
  return full;
}

/**
 * Router xử lý kiểm tra/chuyển hệ tọa độ GeoJSON và luồng phê duyệt lô cập nhật:
 * - bien_tap : inspect, reproject, gửi lô chờ duyệt (submit-batch), xem danh sách lô
 * - quan_tri : toàn quyền (phê duyệt/từ chối lô chờ duyệt hoặc cập nhật thẳng)
 */
function createAdminImportRouter({ pool, adminWriteLimiter }) {
  const router = express.Router();
  const largeJson = express.json({ limit: '25mb' });
  const smallJson = express.json({ limit: '16kb' });

  router.post(
    '/api/admin/import/inspect',
    adminWriteLimiter,
    requireAuthRole(['bien_tap', 'quan_tri']),
    largeJson,
    async (req, res, next) => {
      try {
        const { target_table: targetTable, geojson } = req.body || {};
        const result = await inspectImport(pool, targetTable, geojson);
        return res.json(result);
      } catch (error) {
        if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
        return next(error);
      }
    }
  );

  router.post(
    '/api/admin/import/reproject',
    adminWriteLimiter,
    requireAuthRole(['bien_tap', 'quan_tri']),
    largeJson,
    async (req, res, next) => {
      try {
        const { source_crs: sourceCrs, geojson } = req.body || {};
        const result = await reprojectGeoJson(pool, geojson, sourceCrs);
        return res.json(result);
      } catch (error) {
        if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
        return next(error);
      }
    }
  );

  // Bên xử lý địa danh nộp lô GeoJSON đã chuẩn EPSG:4326 vào hàng đợi chờ quản trị phê duyệt
  router.post(
    '/api/admin/import/submit-batch',
    adminWriteLimiter,
    requireAuthRole(['bien_tap', 'quan_tri']),
    largeJson,
    async (req, res, next) => {
      try {
        if (!(await tableExists(pool, 'lo_cap_nhat_geojson'))) {
          return res.status(503).json(buildPendingDataResponse('lo_cap_nhat_geojson'));
        }
        const { target_table: rawTable, geojson, file_name: rawFileName, ghi_chu: rawNote } = req.body || {};
        const targetTable = normalizeTableName(rawTable);
        if (!isPlaceTable(targetTable)) {
          return res.status(400).json({ error: 'Tên bảng đích không hợp lệ.' });
        }

        const inspection = await inspectImport(pool, targetTable, geojson);
        if (!inspection.can_apply) {
          return res.status(400).json({
            error: `File chưa đạt chuẩn EPSG:4326/hình học để nộp duyệt: ${inspection.message}`
          });
        }

        ensureStagingDir();
        const storedFile = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}_${targetTable}.geojson`;
        fs.writeFileSync(safeResolveStagedFile(storedFile), JSON.stringify(geojson), 'utf8');

        const safeFileName = path.basename(String(rawFileName || `${targetTable}.geojson`)).slice(0, 255);
        const ghiChu = typeof rawNote === 'string' ? rawNote.trim().slice(0, 1000) : null;
        const senderId = req.authUser?.id || null;
        const senderName = req.authUser?.ho_ten || 'Cán bộ xử lý địa danh';

        const { rows } = await pool.query(
          `INSERT INTO lo_cap_nhat_geojson (
             source_table, file_name, stored_file, so_dong_cu, so_dong_moi, thieu_maxa,
             ghi_chu, nguoi_gui_id, nguoi_gui
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id, source_table, file_name, so_dong_cu, so_dong_moi, thieu_maxa, ghi_chu, trang_thai, nguoi_gui, ngay_tao`,
          [
            targetTable,
            safeFileName,
            storedFile,
            inspection.current_count,
            inspection.totalFeatures,
            inspection.missing_or_invalid_maxa || 0,
            ghiChu,
            senderId,
            senderName
          ]
        );
        return res.status(201).json({ success: true, data: rows[0] });
      } catch (error) {
        if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
        return next(error);
      }
    }
  );

  router.get(
    '/api/admin/import/batches',
    requireAuthRole(['bien_tap', 'quan_tri']),
    async (req, res, next) => {
      try {
        if (!(await tableExists(pool, 'lo_cap_nhat_geojson'))) {
          return res.json(buildPendingDataResponse('lo_cap_nhat_geojson'));
        }
        const { rows } = await pool.query(
          `SELECT id, source_table, file_name, so_dong_cu, so_dong_moi, thieu_maxa,
                  ghi_chu, trang_thai, ly_do_tu_choi, nguoi_gui, nguoi_duyet, ngay_tao, ngay_duyet
           FROM lo_cap_nhat_geojson
           ORDER BY ngay_tao DESC, id DESC
           LIMIT 100`
        );
        return res.json({ ready: true, total: rows.length, data: rows });
      } catch (error) {
        return next(error);
      }
    }
  );

  // Quản trị phê duyệt lô -> áp toàn bộ vào bảng gốc trong 1 transaction (có _backup_<table>)
  router.post(
    '/api/admin/import/batches/:id/approve',
    adminWriteLimiter,
    requireAuthRole(['quan_tri']),
    async (req, res, next) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'ID lô không hợp lệ.' });
        }
        const { rows } = await pool.query(
          `SELECT id, source_table, stored_file, trang_thai FROM lo_cap_nhat_geojson WHERE id = $1`,
          [id]
        );
        const batch = rows[0];
        if (!batch) return res.status(404).json({ error: 'Không tìm thấy lô cập nhật.' });
        if (batch.trang_thai !== 'cho_duyet') {
          return res.status(409).json({ error: 'Lô này đã được xử lý trước đó.' });
        }

        const filePath = safeResolveStagedFile(batch.stored_file);
        if (!fs.existsSync(filePath)) {
          return res.status(404).json({ error: 'Không tìm thấy file GeoJSON đã nộp trên máy chủ.' });
        }
        const geojson = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const result = await applyGeoJsonImport(pool, batch.source_table, geojson);
        invalidatePlaceTilesCache(batch.source_table);

        const approverId = req.authUser?.id || null;
        const approverName = req.authUser?.ho_ten || 'Quản trị viên';
        await pool.query(
          `UPDATE lo_cap_nhat_geojson
           SET trang_thai = 'da_duyet', nguoi_duyet_id = $1, nguoi_duyet = $2, ngay_duyet = NOW()
           WHERE id = $3`,
          [approverId, approverName, id]
        );

        return res.json({ success: true, batch_id: id, ...result });
      } catch (error) {
        if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
        return next(error);
      }
    }
  );

  router.post(
    '/api/admin/import/batches/:id/reject',
    adminWriteLimiter,
    requireAuthRole(['quan_tri']),
    smallJson,
    async (req, res, next) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'ID lô không hợp lệ.' });
        }
        const reason = typeof req.body?.ly_do_tu_choi === 'string' ? req.body.ly_do_tu_choi.trim().slice(0, 1000) : '';
        if (!reason) {
          return res.status(400).json({ error: 'Vui lòng nhập lý do từ chối lô cập nhật.' });
        }
        const approverId = req.authUser?.id || null;
        const approverName = req.authUser?.ho_ten || 'Quản trị viên';
        const { rows } = await pool.query(
          `UPDATE lo_cap_nhat_geojson
           SET trang_thai = 'tu_choi', ly_do_tu_choi = $1, nguoi_duyet_id = $2, nguoi_duyet = $3, ngay_duyet = NOW()
           WHERE id = $4 AND trang_thai = 'cho_duyet'
           RETURNING id, trang_thai, ly_do_tu_choi`,
          [reason, approverId, approverName, id]
        );
        if (rows.length === 0) {
          return res.status(404).json({ error: 'Không tìm thấy lô chờ duyệt.' });
        }
        return res.json({ success: true, data: rows[0] });
      } catch (error) {
        return next(error);
      }
    }
  );

  // Quản trị cập nhật trực tiếp toàn bộ bảng từ GeoJSON (tùy chọn khi admin tự upload)
  router.post(
    '/api/admin/import/apply',
    adminWriteLimiter,
    requireAuthRole(['quan_tri']),
    largeJson,
    async (req, res, next) => {
      try {
        const { target_table: targetTable, geojson, confirm_replace: confirmReplace } = req.body || {};
        if (confirmReplace !== true) {
          return res.status(400).json({ error: 'Vui lòng xác nhận thay thế toàn bộ bảng trước khi cập nhật.' });
        }
        const result = await applyGeoJsonImport(pool, targetTable, geojson);
        invalidatePlaceTilesCache(targetTable);
        return res.json({ success: true, ...result });
      } catch (error) {
        if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
        return next(error);
      }
    }
  );

  return router;
}

module.exports = { createAdminImportRouter };
