const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { requireAuthRole } = require('../middlewares/auth');
const { inspectImport, autoNormalizeImport, reprojectGeoJson, applyGeoJsonImport } = require('../services/geoImportService');
const { invalidatePlaceTilesCache } = require('./vectorTiles');
const { isPlaceTable, isLineTable, normalizeTableName } = require('../utils/placeTables');
const { tableExists, buildPendingDataResponse } = require('../utils/dbHelpers');

const STAGING_DIR = path.join(__dirname, '..', 'uploads_staging');

async function ensureStagingDir() {
  await fs.promises.mkdir(STAGING_DIR, { recursive: true });
}

function safeResolveStagedFile(storedFile) {
  const base = path.basename(String(storedFile || ''));
  const full = path.resolve(STAGING_DIR, base);
  if (!full.startsWith(path.resolve(STAGING_DIR) + path.sep)) {
    throw Object.assign(new Error('Đường dẫn file chờ duyệt không hợp lệ.'), { statusCode: 400 });
  }
  return full;
}

async function safeDeleteStagedFile(storedFile) {
  if (!storedFile) return false;
  try {
    const full = safeResolveStagedFile(storedFile);
    await fs.promises.unlink(full);
    return true;
  } catch {
    // Bỏ qua lỗi xóa file tạm để không làm gián đoạn phản hồi giao dịch đã thành công
    return false;
  }
}

async function archiveApprovedProposals(client, pool, sourceTable, batchId, approverName, batchCreatedAt) {
  const isLine = isLineTable(sourceTable);
  const proposalTable = isLine ? 'de_xuat_tuyen' : 'de_xuat_hieu_chinh_diem';
  const loaiDeXuat = isLine ? 'lines' : 'points';
  if (!(await tableExists(pool, proposalTable)) || !(await tableExists(pool, 'lich_su_de_xuat'))) {
    return 0;
  }

  const insRes = await client.query(
    `INSERT INTO lich_su_de_xuat (
       proposal_id, loai_de_xuat, source_table, object_id, loai_thao_tac, ma_xa,
       ten_hien_thi, du_lieu_cu, du_lieu_moi, ket_qua, batch_id, ghi_chu,
       ly_do_tu_choi, nguoi_gui_id, nguoi_gui, nguoi_xu_ly, nguoi_duyet_lo,
       lng, lat, ngay_gui, ngay_xu_ly
     )
     SELECT id, $1, source_table, object_id, loai_thao_tac, ma_xa,
            ten_hien_thi, du_lieu_cu, du_lieu_moi, 'da_cap_nhat', $2, ghi_chu,
            NULL, nguoi_gui_id, nguoi_gui, nguoi_xu_ly, $3,
            ST_X(ST_PointOnSurface(COALESCE(geom_moi, geom_cu))),
            ST_Y(ST_PointOnSurface(COALESCE(geom_moi, geom_cu))),
            ngay_tao, ngay_cap_nhat
     FROM ${proposalTable}
     WHERE source_table = $4
       AND (trang_thai = 'da_xu_ly' OR (trang_thai = 'dang_xu_ly' AND ngay_cap_nhat <= $5))`,
    [loaiDeXuat, batchId, approverName, sourceTable, batchCreatedAt]
  );
  const delRes = await client.query(
    `DELETE FROM ${proposalTable}
     WHERE source_table = $1
       AND (trang_thai = 'da_xu_ly' OR (trang_thai = 'dang_xu_ly' AND ngay_cap_nhat <= $2))`,
    [sourceTable, batchCreatedAt]
  );
  return Number(delRes.rowCount || insRes.rowCount || 0);
}

/**
 * Router xử lý kiểm tra/chuyển hệ tọa độ GeoJSON và luồng phê duyệt lô cập nhật:
 * - bien_tap : inspect, reproject, gửi lô chờ duyệt (submit-batch), xem danh sách lô
 * - quan_ly  : đối chiếu & phê duyệt/từ chối cập nhật thẳng bảng gốc
 * - quan_tri : quản trị hệ thống/tài khoản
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
        const { target_table: targetTable, geojson, auto_reproject: autoReproject = true, source_crs: sourceCrs } = req.body || {};
        const result = autoReproject !== false
          ? await autoNormalizeImport(pool, targetTable, geojson, sourceCrs || null)
          : await inspectImport(pool, targetTable, geojson);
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
      let storedFile = null;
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

        await ensureStagingDir();
        storedFile = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}_${targetTable}.geojson`;
        await fs.promises.writeFile(safeResolveStagedFile(storedFile), JSON.stringify(geojson), 'utf8');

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
        storedFile = null;
        return res.status(201).json({ success: true, data: rows[0] });
      } catch (error) {
        if (storedFile) await safeDeleteStagedFile(storedFile);
        if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
        return next(error);
      }
    }
  );

  router.get(
    '/api/admin/import/batches',
    requireAuthRole(['bien_tap', 'quan_ly', 'quan_tri']),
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

  // Trả metadata + GeoJSON của lô chờ duyệt để đối chiếu 2 lớp trên bản đồ chính
  router.get(
    '/api/admin/import/batches/:id/geojson',
    requireAuthRole(['bien_tap', 'quan_ly', 'quan_tri']),
    async (req, res, next) => {
      try {
        if (!(await tableExists(pool, 'lo_cap_nhat_geojson'))) {
          return res.status(503).json(buildPendingDataResponse('lo_cap_nhat_geojson'));
        }
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'ID lô không hợp lệ.' });
        }
        const { rows } = await pool.query(
          `SELECT id, source_table, file_name, stored_file, so_dong_cu, so_dong_moi, thieu_maxa,
                  ghi_chu, trang_thai, ly_do_tu_choi, nguoi_gui, nguoi_duyet, ngay_tao, ngay_duyet
           FROM lo_cap_nhat_geojson
           WHERE id = $1`,
          [id]
        );
        const batch = rows[0];
        if (!batch) {
          return res.status(404).json({ error: 'Không tìm thấy lô cập nhật.' });
        }
        const filePath = safeResolveStagedFile(batch.stored_file);
        let rawText;
        try {
          rawText = await fs.promises.readFile(filePath, 'utf8');
        } catch (err) {
          if (err && err.code === 'ENOENT') {
            return res.status(404).json({ error: 'File GeoJSON tạm của lô này đã được xóa sau khi phê duyệt hoặc từ chối.' });
          }
          throw err;
        }
        const geojson = JSON.parse(rawText);
        const { stored_file: _storedFile, ...safeBatch } = batch;
        return res.json({ ready: true, batch: safeBatch, geojson });
      } catch (error) {
        if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
        return next(error);
      }
    }
  );

  // Cán bộ quản lý phê duyệt lô -> áp bảng gốc + cập nhật lô + lưu trữ đề xuất trong 1 transaction duy nhất
  router.post(
    '/api/admin/import/batches/:id/approve',
    adminWriteLimiter,
    requireAuthRole(['quan_ly']),
    async (req, res, next) => {
      let client = null;
      let inTx = false;
      try {
        if (!(await tableExists(pool, 'lo_cap_nhat_geojson'))) {
          return res.status(503).json(buildPendingDataResponse('lo_cap_nhat_geojson'));
        }
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'ID lô không hợp lệ.' });
        }

        const approverId = req.authUser?.id || null;
        const approverName = req.authUser?.ho_ten || 'Cán bộ quản lý';

        client = await pool.connect();
        await client.query('BEGIN');
        inTx = true;

        const { rows } = await client.query(
          `SELECT id, source_table, stored_file, trang_thai, ngay_tao
           FROM lo_cap_nhat_geojson
           WHERE id = $1
           FOR UPDATE`,
          [id]
        );
        const batch = rows[0];
        if (!batch) {
          await client.query('ROLLBACK');
          inTx = false;
          return res.status(404).json({ error: 'Không tìm thấy lô cập nhật.' });
        }
        if (batch.trang_thai !== 'cho_duyet') {
          await client.query('ROLLBACK');
          inTx = false;
          return res.status(409).json({ error: 'Lô này đã được xử lý trước đó.' });
        }

        const filePath = safeResolveStagedFile(batch.stored_file);
        let rawText;
        try {
          rawText = await fs.promises.readFile(filePath, 'utf8');
        } catch (err) {
          await client.query('ROLLBACK');
          inTx = false;
          if (err && err.code === 'ENOENT') {
            return res.status(404).json({ error: 'File GeoJSON tạm của lô này đã được xóa sau khi phê duyệt hoặc từ chối.' });
          }
          throw err;
        }
        const geojson = JSON.parse(rawText);

        const result = await applyGeoJsonImport(pool, batch.source_table, geojson, { client });

        const updRes = await client.query(
          `UPDATE lo_cap_nhat_geojson
           SET trang_thai = 'da_duyet', nguoi_duyet_id = $1, nguoi_duyet = $2, ngay_duyet = NOW()
           WHERE id = $3 AND trang_thai = 'cho_duyet'
           RETURNING nguoi_duyet, ngay_duyet`,
          [approverId, approverName, id]
        );
        if (updRes.rows.length === 0) {
          await client.query('ROLLBACK');
          inTx = false;
          return res.status(409).json({ error: 'Lô này đã được xử lý trước đó.' });
        }
        const approvedMeta = updRes.rows[0];
        const archivedProposalsCount = await archiveApprovedProposals(
          client,
          pool,
          batch.source_table,
          id,
          approverName,
          batch.ngay_tao
        );

        await client.query('COMMIT');
        inTx = false;

        invalidatePlaceTilesCache(batch.source_table);
        const stagingFileDeleted = await safeDeleteStagedFile(batch.stored_file);

        return res.json({
          success: true,
          batch_id: id,
          ...result,
          ...approvedMeta,
          archived_proposals_count: archivedProposalsCount,
          staging_file_deleted: stagingFileDeleted,
          message: 'Dữ liệu đã được phê duyệt và cập nhật vào cơ sở dữ liệu.'
        });
      } catch (error) {
        if (inTx && client) {
          try { await client.query('ROLLBACK'); } catch { /* ignore */ }
        }
        if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
        return next(error);
      } finally {
        if (client) client.release();
      }
    }
  );

  router.post(
    '/api/admin/import/batches/:id/reject',
    adminWriteLimiter,
    requireAuthRole(['quan_ly']),
    smallJson,
    async (req, res, next) => {
      try {
        if (!(await tableExists(pool, 'lo_cap_nhat_geojson'))) {
          return res.status(503).json(buildPendingDataResponse('lo_cap_nhat_geojson'));
        }
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({ error: 'ID lô không hợp lệ.' });
        }
        const reason = typeof req.body?.ly_do_tu_choi === 'string' ? req.body.ly_do_tu_choi.trim().slice(0, 1000) : '';
        if (!reason) {
          return res.status(400).json({ error: 'Vui lòng nhập lý do từ chối lô cập nhật.' });
        }
        const approverId = req.authUser?.id || null;
        const approverName = req.authUser?.ho_ten || 'Cán bộ quản lý';
        const { rows } = await pool.query(
          `UPDATE lo_cap_nhat_geojson
           SET trang_thai = 'tu_choi', ly_do_tu_choi = $1, nguoi_duyet_id = $2, nguoi_duyet = $3, ngay_duyet = NOW()
           WHERE id = $4 AND trang_thai = 'cho_duyet'
           RETURNING id, trang_thai, ly_do_tu_choi, nguoi_duyet, ngay_duyet, stored_file`,
          [reason, approverId, approverName, id]
        );
        if (rows.length === 0) {
          return res.status(404).json({ error: 'Không tìm thấy lô chờ duyệt.' });
        }
        const { stored_file: storedFile, ...safeRow } = rows[0];
        const stagingFileDeleted = await safeDeleteStagedFile(storedFile);
        return res.json({ success: true, staging_file_deleted: stagingFileDeleted, data: safeRow });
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
