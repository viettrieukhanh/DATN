const crypto = require('crypto');
const express = require('express');
const { USER_ROLES, getSessionErrorMessage, requireAuthRole } = require('../middlewares/auth');
const {
  MAX_PASSWORD_LENGTH,
  STANDARD_SESSION_IDLE_TTL_MS,
  STRICT_SESSION_IDLE_TTL_MS,
  isStrictSingleSessionRole,
  getSessionTtlMs,
  isSessionActive,
  hashPassword,
  verifyPassword,
  signAuthToken
} = require('../utils/authToken');
const { tableExists, buildPendingDataResponse } = require('../utils/dbHelpers');

const ROLE_SET = new Set(USER_ROLES);
const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;

/**
 * Router đăng nhập, kiểm tra phiên và quản lý tài khoản (chỉ quan_tri).
 * Tuyệt đối không có endpoint tự đăng ký công khai.
 */
function createAuthRouter({ pool, verifyKeyLimiter, adminWriteLimiter, sessionHub = null }) {
  const router = express.Router();

  function notifySessionEnded(userId, excludeSid, code, message) {
    if (sessionHub) {
      sessionHub.notifySessionEnded(userId, excludeSid, code, message);
    }
  }

  router.post('/api/auth/login', async (req, res, next) => {
    try {
      if (!(await tableExists(pool, 'nguoi_dung'))) {
        return res.status(503).json(buildPendingDataResponse('nguoi_dung', 'Chưa khởi tạo bảng người dùng.'));
      }

      const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      if (!username || !password) {
        return res.status(400).json({ error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' });
      }
      if (password.length > MAX_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `Mật khẩu không được vượt quá ${MAX_PASSWORD_LENGTH} ký tự.` });
      }

      const loginKey = `login:${username.slice(0, 80)}`;
      if (!verifyKeyLimiter.check(loginKey)) {
        return res.status(429).json({ error: 'Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 5 phút.' });
      }

      const { rows } = await pool.query(
        `SELECT id, username, password_hash, ho_ten, vai_tro, ma_xa, trang_thai, active_session_id, session_last_seen
         FROM nguoi_dung
         WHERE username = $1`,
        [username]
      );
      const user = rows[0];
      if (!user || !(await verifyPassword(password, user.password_hash))) {
        verifyKeyLimiter.record(loginKey);
        return res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' });
      }
      if (user.trang_thai !== 'hoat_dong') {
        return res.status(403).json({ error: 'Tài khoản này đã bị khóa. Vui lòng liên hệ quản trị viên.' });
      }
      const isStrictRole = isStrictSingleSessionRole(user.vai_tro);
      const ttlMs = getSessionTtlMs(user.vai_tro);
      const force = !isStrictRole && req.body?.force === true;
      if (!force && isSessionActive(user.active_session_id, user.session_last_seen, Date.now(), ttlMs)) {
        if (isStrictRole) {
          const elapsedMs = Math.max(0, Date.now() - new Date(user.session_last_seen).getTime());
          const remainMin = Math.max(1, Math.ceil((ttlMs - elapsedMs) / 60000));
          return res.status(409).json({
            code: 'SESSION_LOCKED',
            error: `Tài khoản ${user.vai_tro === 'quan_tri' ? 'Quản trị viên' : 'Cán bộ quản lý'} đang đăng nhập ở thiết bị khác và được khóa cố định. Vui lòng đăng xuất ở thiết bị đó (hoặc thử lại sau khoảng ${remainMin} phút không hoạt động).`
          });
        }
        return res.status(409).json({
          code: 'SESSION_ACTIVE',
          error: 'Tài khoản này đang được sử dụng ở thiết bị hoặc tab khác. Nếu chính bạn đang đổi thiết bị, bấm "Đăng nhập & Ngắt phiên cũ" để tiếp tục.'
        });
      }

      const sessionId = crypto.randomBytes(16).toString('hex');
      const lockRes = force
        ? await pool.query(
          `UPDATE nguoi_dung
           SET active_session_id = $1, session_last_seen = NOW()
           WHERE id = $2
           RETURNING id`,
          [sessionId, user.id]
        )
        : await pool.query(
          `UPDATE nguoi_dung
           SET active_session_id = $1, session_last_seen = NOW()
           WHERE id = $2
             AND (
               active_session_id IS NULL
               OR session_last_seen IS NULL
               OR session_last_seen < NOW() - ($3::bigint * INTERVAL '1 millisecond')
             )
           RETURNING id`,
          [sessionId, user.id, ttlMs]
        );
      if (lockRes.rows.length === 0) {
        return res.status(409).json({
          code: isStrictRole ? 'SESSION_LOCKED' : 'SESSION_ACTIVE',
          error: isStrictRole
            ? 'Tài khoản này đang đăng nhập ở thiết bị khác. Vui lòng đăng xuất ở thiết bị đó hoặc chờ hết 30 phút không hoạt động.'
            : 'Tài khoản này đang được sử dụng ở thiết bị hoặc tab khác. Nếu chính bạn đang đổi thiết bị, bấm "Đăng nhập & Ngắt phiên cũ" để tiếp tục.'
        });
      }

      verifyKeyLimiter.reset(loginKey);
      if (force) {
        notifySessionEnded(
          user.id,
          sessionId,
          'SESSION_REPLACED',
          getSessionErrorMessage('SESSION_REPLACED')
        );
      }
      const token = signAuthToken(user, sessionId);
      return res.json({
        success: true,
        token,
        user: {
          id: user.id,
          username: user.username,
          ho_ten: user.ho_ten,
          vai_tro: user.vai_tro,
          ma_xa: user.ma_xa
        }
      });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/api/auth/me', async (req, res) => {
    if (!req.authUser) {
      const code = req.authSessionError || 'UNAUTHENTICATED';
      return res.status(401).json({
        authenticated: false,
        code,
        error: getSessionErrorMessage(code)
      });
    }
    if (req.authUser.id && req.authSessionId) {
      try {
        await pool.query(
          `UPDATE nguoi_dung
           SET session_last_seen = NOW()
           WHERE id = $1 AND active_session_id = $2`,
          [req.authUser.id, req.authSessionId]
        );
      } catch {
        // Bỏ qua lỗi cập nhật heartbeat phụ
      }
    }
    return res.json({
      authenticated: true,
      user: {
        id: req.authUser.id,
        username: req.authUser.username,
        ho_ten: req.authUser.ho_ten,
        vai_tro: req.authUser.vai_tro,
        ma_xa: req.authUser.ma_xa || null
      }
    });
  });

  router.post('/api/auth/logout', async (req, res, next) => {
    try {
      if (req.authUser?.id && req.authSessionId) {
        await pool.query(
          `UPDATE nguoi_dung
           SET active_session_id = NULL, session_last_seen = NULL
           WHERE id = $1 AND active_session_id = $2`,
          [req.authUser.id, req.authSessionId]
        );
        notifySessionEnded(req.authUser.id, null, 'SESSION_REVOKED', getSessionErrorMessage('SESSION_REVOKED'));
      }
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  /**
   * Cho phép tài khoản đang đăng nhập tự đổi mật khẩu của chính mình.
   * Giữ nguyên phiên hiện tại để người dùng không bị đăng xuất đột ngột sau khi đổi.
   */
  router.post('/api/auth/change-password', adminWriteLimiter, async (req, res, next) => {
    try {
      if (!req.authUser?.id) {
        const code = req.authSessionError || 'UNAUTHENTICATED';
        return res.status(401).json({ code, error: getSessionErrorMessage(code) });
      }
      if (!(await tableExists(pool, 'nguoi_dung'))) {
        return res.status(503).json(buildPendingDataResponse('nguoi_dung', 'Chưa khởi tạo bảng người dùng.'));
      }

      const changePwdKey = `cpw:${req.authUser.id}`;
      if (!verifyKeyLimiter.check(changePwdKey)) {
        return res.status(429).json({ error: 'Thử mật khẩu sai quá nhiều lần. Vui lòng thử lại sau 5 phút.' });
      }

      const currentPassword = typeof req.body?.current_password === 'string' ? req.body.current_password.trim() : '';
      const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password.trim() : '';
      if (!currentPassword || !newPassword) {
        return res.status(400).json({ error: 'Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.' });
      }
      if (currentPassword.length > MAX_PASSWORD_LENGTH || newPassword.length > MAX_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `Mật khẩu không được vượt quá ${MAX_PASSWORD_LENGTH} ký tự.` });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
      }
      if (newPassword === currentPassword) {
        return res.status(400).json({ error: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
      }

      const { rows } = await pool.query(
        'SELECT id, password_hash, trang_thai FROM nguoi_dung WHERE id = $1',
        [req.authUser.id]
      );
      const user = rows[0];
      if (!user || user.trang_thai !== 'hoat_dong') {
        return res.status(403).json({ error: 'Tài khoản không còn hoạt động.' });
      }
      if (!(await verifyPassword(currentPassword, user.password_hash))) {
        verifyKeyLimiter.record(changePwdKey);
        return res.status(400).json({ error: 'Mật khẩu hiện tại không chính xác.' });
      }

      const nextHash = await hashPassword(newPassword);
      await pool.query(
        'UPDATE nguoi_dung SET password_hash = $1 WHERE id = $2',
        [nextHash, user.id]
      );
      verifyKeyLimiter.reset(changePwdKey);
      return res.json({ success: true });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/api/admin/users', requireAuthRole(['quan_tri']), async (req, res, next) => {
    try {
      if (!(await tableExists(pool, 'nguoi_dung'))) {
        return res.json(buildPendingDataResponse('nguoi_dung'));
      }
      const { rows } = await pool.query(
        `SELECT u.id, u.username, u.ho_ten, u.vai_tro, u.ma_xa, x.ten_xa, u.trang_thai,
                u.ngay_tao, u.ngay_cap_nhat, u.session_last_seen,
                (
                  u.active_session_id IS NOT NULL
                  AND u.session_last_seen >= NOW() - (
                    (CASE WHEN u.vai_tro IN ('quan_tri', 'quan_ly') THEN $1::bigint ELSE $2::bigint END)
                    * INTERVAL '1 millisecond'
                  )
                ) AS has_session
         FROM nguoi_dung u
         LEFT JOIN xa x ON x.ma_xa = u.ma_xa
         ORDER BY u.id ASC`,
        [STRICT_SESSION_IDLE_TTL_MS, STANDARD_SESSION_IDLE_TTL_MS]
      );
      const data = rows.map((r) => ({
        ...r,
        has_session: Boolean(r.has_session),
        is_online: Boolean(sessionHub?.hasActiveSocket(r.id))
      }));
      return res.json({ ready: true, total: data.length, data });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/api/admin/users', adminWriteLimiter, requireAuthRole(['quan_tri']), async (req, res, next) => {
    try {
      if (!(await tableExists(pool, 'nguoi_dung'))) {
        return res.status(503).json(buildPendingDataResponse('nguoi_dung'));
      }
      const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      const hoTen = typeof req.body?.ho_ten === 'string' ? req.body.ho_ten.trim().slice(0, 120) : '';
      const vaiTro = typeof req.body?.vai_tro === 'string' ? req.body.vai_tro.trim().toLowerCase() : '';
      const maXa = typeof req.body?.ma_xa === 'string' && req.body.ma_xa.trim() ? req.body.ma_xa.trim() : null;

      if (!USERNAME_RE.test(username)) {
        return res.status(400).json({ error: 'Tên đăng nhập gồm 3–40 ký tự chữ thường, số, dấu chấm/gạch.' });
      }
      if (password.length < 6 || password.length > MAX_PASSWORD_LENGTH) {
        return res.status(400).json({ error: `Mật khẩu phải từ 6 đến ${MAX_PASSWORD_LENGTH} ký tự.` });
      }
      if (!hoTen) {
        return res.status(400).json({ error: 'Vui lòng nhập họ tên người dùng.' });
      }
      if (!ROLE_SET.has(vaiTro)) {
        return res.status(400).json({ error: `Vai trò phải thuộc: ${USER_ROLES.join(', ')}.` });
      }

      const passwordHash = await hashPassword(password);
      const { rows } = await pool.query(
        `INSERT INTO nguoi_dung (username, password_hash, ho_ten, vai_tro, ma_xa)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, username, ho_ten, vai_tro, ma_xa, trang_thai, ngay_tao`,
        [username, passwordHash, hoTen, vaiTro, maXa]
      );
      return res.status(201).json({ success: true, data: rows[0] });
    } catch (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'Tên đăng nhập này đã tồn tại.' });
      }
      if (error.code === '23503') {
        return res.status(400).json({ error: 'Mã xã không tồn tại trong bảng xa.' });
      }
      return next(error);
    }
  });

  router.patch('/api/admin/users/:id', adminWriteLimiter, requireAuthRole(['quan_tri']), async (req, res, next) => {
    try {
      if (!(await tableExists(pool, 'nguoi_dung'))) {
        return res.status(503).json(buildPendingDataResponse('nguoi_dung'));
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'ID người dùng không hợp lệ.' });
      }
      const updates = [];
      const params = [];
      let nextHoTen = null;
      let nextVaiTro = null;
      let nextStatus = null;

      if (req.body?.ho_ten !== undefined) {
        const trimmedName = typeof req.body.ho_ten === 'string' ? req.body.ho_ten.trim().slice(0, 120) : '';
        if (!trimmedName) {
          return res.status(400).json({ error: 'Họ tên không được để trống.' });
        }
        nextHoTen = trimmedName;
      }
      if (typeof req.body?.vai_tro === 'string') {
        const vaiTro = req.body.vai_tro.trim().toLowerCase();
        if (!ROLE_SET.has(vaiTro)) {
          return res.status(400).json({ error: 'Vai trò không hợp lệ.' });
        }
        nextVaiTro = vaiTro;
      }

      let forceClearSession = false;
      if (typeof req.body?.trang_thai === 'string') {
        const status = req.body.trang_thai.trim();
        if (status !== 'hoat_dong' && status !== 'khoa') {
          return res.status(400).json({ error: 'Trạng thái phải là hoat_dong hoặc khoa.' });
        }
        if (status === 'khoa' && req.authUser?.id === id) {
          return res.status(400).json({ error: 'Không thể tự khóa tài khoản đang đăng nhập.' });
        }
        nextStatus = status;
        params.push(status);
        updates.push(`trang_thai = $${params.length}`);
        if (status === 'khoa') forceClearSession = true;
      }
      if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
        const nextPassword = req.body.password.trim();
        if (nextPassword.length < 6 || nextPassword.length > MAX_PASSWORD_LENGTH) {
          return res.status(400).json({ error: `Mật khẩu mới phải từ 6 đến ${MAX_PASSWORD_LENGTH} ký tự (không tính khoảng trắng đầu/cuối).` });
        }
        params.push(await hashPassword(nextPassword));
        updates.push(`password_hash = $${params.length}`);
        forceClearSession = true;
      }

      if (nextHoTen === null && nextVaiTro === null && updates.length === 0) {
        return res.status(400).json({ error: 'Không có thông tin nào để cập nhật.' });
      }

      const runPatch = async (client) => {
        const existingRes = await client.query(
          'SELECT id, ho_ten, vai_tro, trang_thai FROM nguoi_dung WHERE id = $1 FOR UPDATE',
          [id]
        );
        const existing = existingRes.rows[0];
        if (!existing) {
          return { errorStatus: 404, error: 'Không tìm thấy tài khoản.' };
        }
        if (nextVaiTro !== null && nextVaiTro !== existing.vai_tro && req.authUser?.id === id) {
          return { errorStatus: 400, error: 'Không thể tự thay đổi vai trò của tài khoản đang đăng nhập.' };
        }
        const effectiveRole = nextVaiTro !== null ? nextVaiTro : existing.vai_tro;
        const effectiveStatus = nextStatus !== null ? nextStatus : existing.trang_thai;
        const removingActiveAdmin = existing.vai_tro === 'quan_tri'
          && existing.trang_thai === 'hoat_dong'
          && (effectiveRole !== 'quan_tri' || effectiveStatus !== 'hoat_dong');
        if (removingActiveAdmin) {
          const activeAdmins = await client.query(
            `SELECT id FROM nguoi_dung WHERE vai_tro = 'quan_tri' AND trang_thai = 'hoat_dong' FOR UPDATE`
          );
          if (activeAdmins.rows.length <= 1) {
            return { errorStatus: 400, error: 'Phải giữ lại ít nhất 1 tài khoản quản trị đang hoạt động.' };
          }
        }

        const roleChanged = nextVaiTro !== null && nextVaiTro !== existing.vai_tro;
        const nameChanged = nextHoTen !== null && nextHoTen !== existing.ho_ten;
        const localUpdates = [...updates];
        const localParams = [...params];

        if (nextHoTen !== null) {
          localParams.push(nextHoTen);
          localUpdates.push(`ho_ten = $${localParams.length}`);
        }
        if (nextVaiTro !== null) {
          localParams.push(nextVaiTro);
          localUpdates.push(`vai_tro = $${localParams.length}`);
        }
        if (roleChanged) {
          forceClearSession = true;
        }
        if (forceClearSession) {
          localUpdates.push('active_session_id = NULL', 'session_last_seen = NULL');
        }
        localParams.push(id);
        localUpdates.push('ngay_cap_nhat = NOW()');
        const { rows } = await client.query(
          `UPDATE nguoi_dung SET ${localUpdates.join(', ')} WHERE id = $${localParams.length}
           RETURNING id, username, ho_ten, vai_tro, ma_xa, trang_thai, ngay_cap_nhat`,
          localParams
        );
        if (rows.length === 0) {
          return { errorStatus: 404, error: 'Không tìm thấy tài khoản.' };
        }
        return { rows, nameChanged };
      };

      let patchResult;
      if (typeof pool.connect === 'function') {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          patchResult = await runPatch(client);
          if (patchResult.errorStatus) {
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
        patchResult = await runPatch(pool);
      }

      if (patchResult.errorStatus) {
        return res.status(patchResult.errorStatus).json({ error: patchResult.error });
      }
      const { rows, nameChanged } = patchResult;

      // Đồng bộ tên hiển thị nguoi_gui ở hàng đợi đề xuất đang mở theo khóa ngoại nguoi_gui_id
      let syncedProposals = 0;
      if (nameChanged) {
        for (const tbl of ['de_xuat_hieu_chinh_diem', 'de_xuat_tuyen']) {
          if (await tableExists(pool, tbl)) {
            const syncRes = await pool.query(
              `UPDATE ${tbl} SET nguoi_gui = $1 WHERE nguoi_gui_id = $2`,
              [nextHoTen, id]
            );
            syncedProposals += syncRes.rowCount || 0;
          }
        }
      }

      if (forceClearSession) {
        const reasonCode = rows[0].trang_thai === 'khoa' ? 'ACCOUNT_LOCKED' : 'SESSION_REVOKED';
        notifySessionEnded(id, null, reasonCode, getSessionErrorMessage(reasonCode));
      }
      return res.json({
        success: true,
        data: rows[0],
        session_revoked: forceClearSession,
        synced_proposals: syncedProposals
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/api/admin/users/:id/kick', adminWriteLimiter, requireAuthRole(['quan_tri']), async (req, res, next) => {
    try {
      if (!(await tableExists(pool, 'nguoi_dung'))) {
        return res.status(503).json(buildPendingDataResponse('nguoi_dung'));
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'ID người dùng không hợp lệ.' });
      }
      const { rows } = await pool.query(
        `UPDATE nguoi_dung
         SET active_session_id = NULL, session_last_seen = NULL
         WHERE id = $1
         RETURNING id, username`,
        [id]
      );
      if (rows.length === 0) {
        return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      }
      notifySessionEnded(id, null, 'SESSION_REVOKED', getSessionErrorMessage('SESSION_REVOKED'));
      return res.json({ success: true, data: rows[0] });
    } catch (error) {
      return next(error);
    }
  });

  router.delete('/api/admin/users/:id', adminWriteLimiter, requireAuthRole(['quan_tri']), async (req, res, next) => {
    try {
      if (!(await tableExists(pool, 'nguoi_dung'))) {
        return res.status(503).json(buildPendingDataResponse('nguoi_dung'));
      }
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'ID người dùng không hợp lệ.' });
      }
      if (req.authUser?.id === id) {
        return res.status(400).json({ error: 'Không thể tự xóa tài khoản đang đăng nhập.' });
      }

      const adminName = req.authUser?.ho_ten || 'Quản trị viên';
      const hasHistory = await tableExists(pool, 'lich_su_de_xuat');
      const hasPoints = await tableExists(pool, 'de_xuat_hieu_chinh_diem');
      const hasLines = await tableExists(pool, 'de_xuat_tuyen');
      const archiveTargets = hasHistory
        ? [
            ...(hasPoints ? [{ table: 'de_xuat_hieu_chinh_diem', kind: 'points' }] : []),
            ...(hasLines ? [{ table: 'de_xuat_tuyen', kind: 'lines' }] : [])
          ]
        : [];

      const runDeleteTx = async (client) => {
        const existingRes = await client.query(
          'SELECT id, username, vai_tro, trang_thai FROM nguoi_dung WHERE id = $1 FOR UPDATE',
          [id]
        );
        const existing = existingRes.rows[0];
        if (!existing) {
          return { errorStatus: 404, error: 'Không tìm thấy tài khoản.' };
        }
        if (existing.vai_tro === 'quan_tri' && existing.trang_thai === 'hoat_dong') {
          const activeAdmins = await client.query(
            `SELECT id FROM nguoi_dung WHERE vai_tro = 'quan_tri' AND trang_thai = 'hoat_dong' FOR UPDATE`
          );
          if (activeAdmins.rows.length <= 1) {
            return { errorStatus: 400, error: 'Không thể xóa tài khoản quản trị đang hoạt động cuối cùng.' };
          }
        }

        let archivedCount = 0;
        for (const target of archiveTargets) {
          const insRes = await client.query(
            `INSERT INTO lich_su_de_xuat (
               proposal_id, loai_de_xuat, source_table, object_id, loai_thao_tac, ma_xa,
               ten_hien_thi, du_lieu_cu, du_lieu_moi, ket_qua, batch_id, ghi_chu,
               ly_do_tu_choi, nguoi_gui_id, nguoi_gui, nguoi_xu_ly, lng, lat, ngay_gui, ngay_xu_ly
             )
             SELECT id, $1, source_table, object_id, loai_thao_tac, ma_xa,
                    ten_hien_thi, du_lieu_cu, du_lieu_moi,
                    CASE WHEN trang_thai = 'da_xu_ly' THEN 'da_cap_nhat' ELSE 'tu_choi' END,
                    NULL, ghi_chu,
                    CASE
                      WHEN trang_thai = 'da_xu_ly' THEN NULL
                      ELSE COALESCE(NULLIF(BTRIM(ly_do_tu_choi), ''), 'Tài khoản người gửi đã bị xóa')
                    END,
                    NULL, nguoi_gui, COALESCE(nguoi_xu_ly, $2),
                    CASE WHEN COALESCE(geom_moi, geom_cu) IS NOT NULL THEN ST_X(ST_PointOnSurface(COALESCE(geom_moi, geom_cu))) ELSE NULL END,
                    CASE WHEN COALESCE(geom_moi, geom_cu) IS NOT NULL THEN ST_Y(ST_PointOnSurface(COALESCE(geom_moi, geom_cu))) ELSE NULL END,
                    ngay_tao, NOW()
             FROM ${target.table}
             WHERE nguoi_gui_id = $3`,
            [target.kind, adminName, id]
          );
          const delRes = await client.query(
            `DELETE FROM ${target.table} WHERE nguoi_gui_id = $1`,
            [id]
          );
          archivedCount += Number(delRes.rowCount || insRes.rowCount || 0);
        }
        const { rows } = await client.query(
          'DELETE FROM nguoi_dung WHERE id = $1 RETURNING id, username',
          [id]
        );
        return { rows, archivedCount };
      };

      let result;
      if (typeof pool.connect === 'function') {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          result = await runDeleteTx(client);
          if (result.errorStatus) {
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
        result = await runDeleteTx(pool);
      }

      if (result.errorStatus) {
        return res.status(result.errorStatus).json({ error: result.error });
      }
      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      }
      notifySessionEnded(id, null, 'SESSION_REVOKED', getSessionErrorMessage('SESSION_REVOKED'));
      return res.json({
        success: true,
        data: result.rows[0],
        archived_proposals: result.archivedCount
      });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createAuthRouter };
