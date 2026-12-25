const { isValidAdminKey, getConfiguredAdminKey, isLoopbackAddress } = require('./security');
const { verifyAuthToken, isSessionActive, getSessionTtlMs } = require('../utils/authToken');
const { tableExists } = require('../utils/dbHelpers');

const USER_ROLES = Object.freeze(['dia_chinh', 'bien_tap', 'quan_ly', 'kiem_lam', 'quan_tri', 'giao_vien']);
const DEFAULT_ROLE = 'giao_vien';

const SESSION_ERROR_MESSAGES = Object.freeze({
  SESSION_REPLACED: 'Cảnh báo: Tài khoản của bạn vừa được đăng nhập từ thiết bị hoặc trình duyệt khác. Phiên làm việc tại đây đã kết thúc.',
  SESSION_REVOKED: 'Phiên đăng nhập của bạn đã bị quản trị viên ngắt hoặc đã hết hiệu lực.',
  SESSION_EXPIRED: 'Phiên đăng nhập đã hết hạn do không hoạt động. Vui lòng đăng nhập lại.',
  ACCOUNT_LOCKED: 'Tài khoản của bạn đã bị khóa bởi quản trị viên.'
});

function getSessionErrorMessage(code) {
  return SESSION_ERROR_MESSAGES[code] || null;
}

/**
 * Đính kèm thông tin tài khoản từ Bearer token vào req.authUser và kiểm tra trạng thái hoạt động trong DB.
 */
function createAttachAuthMiddleware(pool) {
  return async (req, res, next) => {
    const authHeader = req.headers?.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      return next();
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyAuthToken(token);
    if (!payload) return next();

    try {
      if (await tableExists(pool, 'nguoi_dung')) {
        const result = await pool.query(
          `SELECT id, username, ho_ten, vai_tro, ma_xa, trang_thai, active_session_id, session_last_seen
           FROM nguoi_dung
           WHERE id = $1`,
          [Number(payload.sub)]
        );
        const user = result.rows[0];
        if (user) {
          if (user.trang_thai !== 'hoat_dong') {
            req.authSessionError = 'ACCOUNT_LOCKED';
          } else if (!payload.sid) {
            req.authSessionError = 'SESSION_REVOKED';
          } else {
            const ttlMs = getSessionTtlMs(user.vai_tro);
            if (!user.active_session_id) {
              req.authSessionError = 'SESSION_REVOKED';
            } else if (user.active_session_id !== payload.sid) {
              req.authSessionError = 'SESSION_REPLACED';
            } else if (!isSessionActive(user.active_session_id, user.session_last_seen, Date.now(), ttlMs)) {
              req.authSessionError = 'SESSION_EXPIRED';
            } else {
              req.authUser = user;
              req.authSessionId = payload.sid;
              const lastSeenMs = new Date(user.session_last_seen).getTime();
              if (!Number.isFinite(lastSeenMs) || Date.now() - lastSeenMs > 60 * 1000) {
                pool.query(
                  `UPDATE nguoi_dung SET session_last_seen = NOW() WHERE id = $1 AND active_session_id = $2`,
                  [user.id, payload.sid]
                ).catch(() => {});
              }
            }
          }
        }
      }
      return next();
    } catch {
      return res.status(503).json({
        code: 'DB_UNAVAILABLE',
        error: 'Cơ sở dữ liệu tạm thời gián đoạn, vui lòng thử lại.'
      });
    }
  };
}

/**
 * Phân quyền chặt cho API thực tế: bắt buộc đăng nhập Bearer token hợp lệ (tránh giả mạo x-user-role).
 * Giữ dự phòng x-admin-key hợp lệ cho vai trò quan_tri (hỗ trợ script/công cụ nội bộ).
 */
function requireAuthRole(allowedRoles) {
  return (req, res, next) => {
    if (req.authUser && allowedRoles.includes(req.authUser.vai_tro)) {
      req.userRole = req.authUser.vai_tro;
      return next();
    }

    const fromLoopback = !req.socket || isLoopbackAddress(req.socket.remoteAddress);
    if (
      !req.authUser
      && fromLoopback
      && allowedRoles.includes('quan_tri')
      && getConfiguredAdminKey()
      && isValidAdminKey(req.headers['x-admin-key'])
    ) {
      req.userRole = 'quan_tri';
      req.authUser = { id: null, username: 'admin-key', ho_ten: 'Quản trị viên (Key)', vai_tro: 'quan_tri' };
      return next();
    }

    if (!req.authUser) {
      const code = req.authSessionError || 'UNAUTHENTICATED';
      return res.status(401).json({
        code,
        error: getSessionErrorMessage(code) || 'Vui lòng đăng nhập để thực hiện thao tác này.'
      });
    }
    return res.status(403).json({
      error: `Vai trò "${req.authUser.vai_tro}" không có quyền thực hiện thao tác này.`
    });
  };
}

module.exports = {
  USER_ROLES,
  DEFAULT_ROLE,
  getSessionErrorMessage,
  createAttachAuthMiddleware,
  requireAuthRole
};
