const express = require('express');
const { USER_ROLES, requireAuthRole } = require('../middlewares/auth');
const { hashPassword, verifyPassword, signAuthToken } = require('../utils/authToken');
const { tableExists, buildPendingDataResponse } = require('../utils/dbHelpers');

const ROLE_SET = new Set(USER_ROLES);
const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;

/**
 * Router đăng nhập, kiểm tra phiên và quản lý tài khoản (chỉ quan_tri).
 * Tuyệt đối không có endpoint tự đăng ký công khai.
 */
function createAuthRouter({ pool, verifyKeyLimiter, adminWriteLimiter }) {
  const router = express.Router();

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
        `SELECT id, username, password_hash, ho_ten, vai_tro, ma_xa, trang_thai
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

      verifyKeyLimiter.reset(clientIp);
      const token = signAuthToken(user);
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

  router.get('/api/auth/me', (req, res) => {
    if (!req.authUser) {
      return res.status(401).json({ authenticated: false });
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

  router.get('/api/admin/users', requireAuthRole(['quan_tri']), async (req, res, next) => {
    try {
      if (!(await tableExists(pool, 'nguoi_dung'))) {
        return res.json(buildPendingDataResponse('nguoi_dung'));
      }
      const { rows } = await pool.query(
        `SELECT u.id, u.username, u.ho_ten, u.vai_tro, u.ma_xa, x.ten_xa, u.trang_thai, u.ngay_tao, u.ngay_cap_nhat
         FROM nguoi_dung u
         LEFT JOIN xa x ON x.ma_xa = u.ma_xa
         ORDER BY u.id ASC`
      );
      return res.json({ ready: true, total: rows.length, data: rows });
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
      }
      if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
        const nextPassword = req.body.password.trim();
        if (nextPassword.length < 6) {
          return res.status(400).json({ error: 'Mật khẩu mới phải có ít nhất 6 ký tự (không tính khoảng trắng đầu/cuối).' });
        }
        params.push(hashPassword(nextPassword));
        updates.push(`password_hash = $${params.length}`);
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
      return res.json({ success: true, data: rows[0] });
    } catch (error) {
      return next(error);
    }
  });

  return router;
}

module.exports = { createAuthRouter };
