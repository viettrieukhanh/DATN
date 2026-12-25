const crypto = require('crypto');
const express = require('express');
const { USER_ROLES, getSessionErrorMessage, requireAuthRole } = require('../middlewares/auth');
const {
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
function createAuthRouter({ pool, verifyKeyLimiter, adminWriteLimiter }) {
  const router = express.Router();
  const sessionStreams = new Map();

  function notifySessionEnded(userId, excludeSid, code, message) {
    const key = Number(userId);
    const streams = sessionStreams.get(key);
    if (!streams || streams.size === 0) return;
    const payload = `event: session_ended\ndata: ${JSON.stringify({ code, message })}\n\n`;
    for (const entry of [...streams]) {
      if (excludeSid && entry.sid === excludeSid) continue;
      try {
        entry.res.write(payload);
        entry.res.end();
      } catch {
        // Bỏ qua kết nối đã đóng
      }
      streams.delete(entry);
    }
    if (streams.size === 0) sessionStreams.delete(key);
  }

  router.post('/api/auth/login', async (req, res, next) => {
    try {
      if (!(await tableExists(pool, 'nguoi_dung'))) {
        return res.status(503).json(buildPendingDataResponse('nguoi_dung', 'Chưa khởi tạo bảng người dùng.'));
      }

      const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
      if (!verifyKeyLimiter.check(clientIp)) {
        return res.status(429).json({ error: 'Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ít phút.' });
      }

      const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      if (!username || !password) {
        return res.status(400).json({ error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' });
      }

      const { rows } = await pool.query(
        `SELECT id, username, password_hash, ho_ten, vai_tro, ma_xa, trang_thai, active_session_id, session_last_seen
         FROM nguoi_dung
         WHERE username = $1`,
        [username]
      );
      const user = rows[0];
      if (!user || !verifyPassword(password, user.password_hash)) {
        verifyKeyLimiter.record(clientIp);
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

      verifyKeyLimiter.reset(clientIp);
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

  router.get('/api/auth/session-events', (req, res) => {
    if (!req.authUser?.id || !req.authSessionId) {
      const code = req.authSessionError || 'UNAUTHENTICATED';
      return res.status(401).json({
        authenticated: false,
        code,
        error: getSessionErrorMessage(code) || 'Phiên đăng nhập đã hết hiệu lực.'
      });
    }
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();
    res.write(': connected\n\n');

    const userId = Number(req.authUser.id);
    const entry = { sid: req.authSessionId, res };
    if (!sessionStreams.has(userId)) sessionStreams.set(userId, new Set());
    sessionStreams.get(userId).add(entry);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        // Bỏ qua
      }
    }, 30000);
    if (typeof keepAlive.unref === 'function') keepAlive.unref();

    req.on('close', () => {
      clearInterval(keepAlive);
      const set = sessionStreams.get(userId);
      if (set) {
        set.delete(entry);
        if (set.size === 0) sessionStreams.delete(userId);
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
      }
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
        is_online: Boolean(sessionStreams.get(Number(r.id))?.size > 0)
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
      if (password.length < 6) {
        return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
      }
      if (!hoTen) {
        return res.status(400).json({ error: 'Vui lòng nhập họ tên người dùng.' });
      }
      if (!ROLE_SET.has(vaiTro)) {
        return res.status(400).json({ error: `Vai trò phải thuộc: ${USER_ROLES.join(', ')}.` });
      }

      const passwordHash = hashPassword(password);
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
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'ID người dùng không hợp lệ.' });
      }
      const updates = [];
      const params = [];

      if (typeof req.body?.ho_ten === 'string' && req.body.ho_ten.trim()) {
        params.push(req.body.ho_ten.trim().slice(0, 120));
        updates.push(`ho_ten = $${params.length}`);
      }
      if (typeof req.body?.vai_tro === 'string') {
        const vaiTro = req.body.vai_tro.trim().toLowerCase();
        if (!ROLE_SET.has(vaiTro)) {
          return res.status(400).json({ error: 'Vai trò không hợp lệ.' });
        }
        params.push(vaiTro);
        updates.push(`vai_tro = $${params.length}`);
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
        params.push(status);
        updates.push(`trang_thai = $${params.length}`);
        if (status === 'khoa') forceClearSession = true;
      }
      if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
        const nextPassword = req.body.password.trim();
        if (nextPassword.length < 6) {
          return res.status(400).json({ error: 'Mật khẩu mới phải có ít nhất 6 ký tự (không tính khoảng trắng đầu/cuối).' });
        }
        params.push(hashPassword(nextPassword));
        updates.push(`password_hash = $${params.length}`);
        forceClearSession = true;
      }
      if (forceClearSession) {
        updates.push('active_session_id = NULL', 'session_last_seen = NULL');
      }

      if (updates.length === 0) {
        return res.status(400).json({ error: 'Không có thông tin nào để cập nhật.' });
      }

      params.push(id);
      updates.push('ngay_cap_nhat = NOW()');
      const { rows } = await pool.query(
        `UPDATE nguoi_dung SET ${updates.join(', ')} WHERE id = $${params.length}
         RETURNING id, username, ho_ten, vai_tro, ma_xa, trang_thai, ngay_cap_nhat`,
        params
      );
      if (rows.length === 0) {
        return res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
      }
      if (forceClearSession) {
        const reasonCode = rows[0].trang_thai === 'khoa' ? 'ACCOUNT_LOCKED' : 'SESSION_REVOKED';
        notifySessionEnded(id, null, reasonCode, getSessionErrorMessage(reasonCode));
      }
      return res.json({ success: true, data: rows[0] });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/api/admin/users/:id/kick', adminWriteLimiter, requireAuthRole(['quan_tri']), async (req, res, next) => {
    try {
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

  return router;
}

module.exports = { createAuthRouter };
