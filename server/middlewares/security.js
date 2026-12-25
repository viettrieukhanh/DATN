const crypto = require('crypto');
const cors = require('cors');

const DEFAULT_ALLOWED_ORIGINS = ['http://localhost:5173', 'http://localhost:3001'];

function parseAllowedOrigins() {
  if (!process.env.ALLOWED_ORIGINS) {
    return DEFAULT_ALLOWED_ORIGINS;
  }
  return process.env.ALLOWED_ORIGINS
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Kiểm tra Origin hợp lệ:
 * - Không có Origin (curl, SSR, same-origin GET) -> cho phép
 * - Cùng host với request (hỗ trợ Cloudflare Tunnel / Ngrok mà không mở wildcard cho mọi domain khác)
 * - Localhost / 127.0.0.1 / IP LAN nội bộ
 * - Nằm trong danh sách ALLOWED_ORIGINS
 */
function isAllowedOrigin(origin, req) {
  if (!origin) return true;

  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return false;
  }

  const requestHost = (req?.get?.('x-forwarded-host') || req?.get?.('host') || '').split(',')[0].trim();
  if (requestHost && parsedOrigin.host === requestHost) {
    return true;
  }

  const hostname = parsedOrigin.hostname;
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return true;
  }

  if (/^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[0-1])\.)/.test(hostname)) {
    return true;
  }

  return parseAllowedOrigins().includes(origin);
}

function createCorsMiddleware() {
  return (req, res, next) => {
    const middleware = cors({
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin, req)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-admin-key', 'x-user-role', 'X-Requested-With']
    });
    return middleware(req, res, next);
  };
}

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
}

function getConfiguredAdminKey() {
  return typeof process.env.ADMIN_SECRET_KEY === 'string'
    ? process.env.ADMIN_SECRET_KEY.trim()
    : '';
}

function isValidAdminKey(rawKey) {
  const expectedKey = getConfiguredAdminKey();
  if (!expectedKey || typeof rawKey !== 'string') return false;

  const candidate = Buffer.from(rawKey.trim(), 'utf8');
  const expected = Buffer.from(expectedKey, 'utf8');
  if (candidate.length === 0 || candidate.length !== expected.length) return false;

  return crypto.timingSafeEqual(candidate, expected);
}

function requireAdminKey(req, res, next) {
  if (!getConfiguredAdminKey()) {
    return res.status(503).json({
      error: 'Máy chủ chưa cấu hình ADMIN_SECRET_KEY.'
    });
  }

  const rawKey = req.headers['x-admin-key'];
  if (!isValidAdminKey(rawKey)) {
    return res.status(401).json({
      error: 'Yêu cầu quyền quản trị: Vui lòng cung cấp Admin Key hợp lệ trong header x-admin-key.'
    });
  }
  next();
}

function isLoopbackAddress(addr) {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

/**
 * Lấy IP client thực: chỉ tin header cf-connecting-ip khi request đi qua
 * proxy cục bộ (cloudflared trên loopback) để tránh giả mạo IP từ kết nối trực tiếp.
 */
function getClientIp(req) {
  const remoteAddr = req?.socket?.remoteAddress || '';
  if (isLoopbackAddress(remoteAddr)) {
    const cfIp = typeof req?.headers?.['cf-connecting-ip'] === 'string'
      ? req.headers['cf-connecting-ip'].trim()
      : '';
    if (cfIp) return cfIp;
  }
  return req?.ip || remoteAddr || 'unknown';
}

/**
 * Tạo bộ giới hạn tần suất (Rate limiter) trong bộ nhớ có dọn dẹp tự động tránh phình RAM,
 * trả kèm Retry-After và log cảnh báo có giãn nhịp (tránh spam log) khi vượt ngưỡng.
 */
function createRateLimiter({ windowMs, maxAttempts, message, name = 'default' }) {
  const attempts = new Map();
  const warnTimestamps = new Map();
  const MAX_ENTRIES = 5000;
  const WARN_COOLDOWN_MS = 30 * 1000;

  function cleanup(now) {
    for (const [key, entry] of attempts.entries()) {
      if (now - entry.firstAt > windowMs) {
        attempts.delete(key);
      }
    }
    if (attempts.size > MAX_ENTRIES) {
      attempts.clear();
    }
    for (const [key, ts] of warnTimestamps.entries()) {
      if (now - ts > WARN_COOLDOWN_MS) {
        warnTimestamps.delete(key);
      }
    }
    if (warnTimestamps.size > MAX_ENTRIES) {
      warnTimestamps.clear();
    }
  }

  function logLimited(ip, now) {
    const lastWarn = warnTimestamps.get(ip) || 0;
    if (now - lastWarn >= WARN_COOLDOWN_MS) {
      warnTimestamps.set(ip, now);
      console.warn(`[rate-limit:${name}] Chặn tạm IP=${ip} (giới hạn ${maxAttempts}/${Math.round(windowMs / 1000)}s)`);
    }
  }

  function enforce(req, res) {
    const ip = getClientIp(req);
    const now = Date.now();
    cleanup(now);
    const current = attempts.get(ip);
    if (current && current.count >= maxAttempts) {
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - current.firstAt)) / 1000));
      logLimited(ip, now);
      if (typeof res.setHeader === 'function') {
        res.setHeader('Retry-After', String(retryAfterSec));
      }
      res.status(429).json({
        success: false,
        error: message || 'Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.'
      });
      return false;
    }
    if (!current || now - current.firstAt > windowMs) {
      attempts.set(ip, { count: 1, firstAt: now });
    } else {
      current.count += 1;
    }
    return true;
  }

  return {
    check(ip) {
      const now = Date.now();
      cleanup(now);
      const current = attempts.get(ip);
      return !current || current.count < maxAttempts;
    },
    record(ip) {
      const now = Date.now();
      const current = attempts.get(ip);
      if (!current || now - current.firstAt > windowMs) {
        attempts.set(ip, { count: 1, firstAt: now });
      } else {
        current.count += 1;
      }
    },
    reset(ip) {
      attempts.delete(ip);
    },
    enforce,
    middleware(req, res, next) {
      if (enforce(req, res)) next();
    }
  };
}

module.exports = {
  isAllowedOrigin,
  createCorsMiddleware,
  securityHeaders,
  getConfiguredAdminKey,
  isValidAdminKey,
  requireAdminKey,
  getClientIp,
  createRateLimiter
};
