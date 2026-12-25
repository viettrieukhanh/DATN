const crypto = require('crypto');
const { promisify } = require('util');

const scryptAsync = promisify(crypto.scrypt);
const MAX_PASSWORD_LENGTH = 128;
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const STANDARD_SESSION_IDLE_TTL_MS = 10 * 60 * 1000;
const STRICT_SINGLE_SESSION_ROLES = Object.freeze(['quan_tri', 'quan_ly']);
const STRICT_SESSION_IDLE_TTL_MS = 30 * 60 * 1000;

function isStrictSingleSessionRole(role) {
  return STRICT_SINGLE_SESSION_ROLES.includes(String(role || '').trim().toLowerCase());
}

function getSessionTtlMs(role) {
  return isStrictSingleSessionRole(role) ? STRICT_SESSION_IDLE_TTL_MS : STANDARD_SESSION_IDLE_TTL_MS;
}

function isSessionActive(activeSessionId, sessionLastSeen, nowMs = Date.now(), ttlMs = STANDARD_SESSION_IDLE_TTL_MS) {
  if (!activeSessionId || !sessionLastSeen) return false;
  const ts = new Date(sessionLastSeen).getTime();
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts <= ttlMs;
}

function getTokenSecret() {
  const raw = process.env.AUTH_TOKEN_SECRET || process.env.ADMIN_SECRET_KEY || '';
  return typeof raw === 'string' ? raw.trim() : '';
}

/**
 * Băm mật khẩu bất đồng bộ bằng scrypt (salt ngẫu nhiên 16 byte), giới hạn <= 128 ký tự tránh nghẽn event loop.
 */
async function hashPassword(plainPassword) {
  const pwd = String(plainPassword ?? '');
  if (pwd.length > MAX_PASSWORD_LENGTH) {
    throw Object.assign(new Error(`Mật khẩu không được vượt quá ${MAX_PASSWORD_LENGTH} ký tự.`), { statusCode: 400 });
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedBuf = await scryptAsync(pwd, salt, 64);
  return `${salt}:${derivedBuf.toString('hex')}`;
}

/**
 * Đối chiếu mật khẩu bất đồng bộ an toàn thời gian hằng (timingSafeEqual).
 */
async function verifyPassword(plainPassword, storedHash) {
  if (typeof plainPassword !== 'string' || typeof storedHash !== 'string') return false;
  if (plainPassword.length === 0 || plainPassword.length > MAX_PASSWORD_LENGTH) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const derived = await scryptAsync(plainPassword, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function base64UrlEncode(buf) {
  return Buffer.from(buf).toString('base64url');
}

function signAuthToken(user, sessionId) {
  const secret = getTokenSecret();
  if (!secret) throw new Error('Thiếu khóa ký token (ADMIN_SECRET_KEY hoặc AUTH_TOKEN_SECRET).');
  if (typeof sessionId !== 'string' || !sessionId.trim()) {
    throw new Error('Thiếu mã phiên (sid) khi cấp token.');
  }
  const payload = {
    sub: user.id,
    username: user.username,
    role: user.vai_tro,
    name: user.ho_ten,
    sid: sessionId.trim(),
    exp: Date.now() + TOKEN_TTL_MS
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyAuthToken(token) {
  const secret = getTokenSecret();
  if (!secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', secret).update(body).digest();
  const actualSig = Buffer.from(sig, 'base64url');
  if (expectedSig.length !== actualSig.length || !crypto.timingSafeEqual(expectedSig, actualSig)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload || !payload.sub || !payload.role || !payload.exp) return null;
    if (Date.now() > Number(payload.exp)) return null;
    return payload;
  } catch {
    return null;
  }
}

module.exports = {
  MAX_PASSWORD_LENGTH,
  TOKEN_TTL_MS,
  STANDARD_SESSION_IDLE_TTL_MS,
  STRICT_SINGLE_SESSION_ROLES,
  STRICT_SESSION_IDLE_TTL_MS,
  isStrictSingleSessionRole,
  getSessionTtlMs,
  isSessionActive,
  hashPassword,
  verifyPassword,
  signAuthToken,
  verifyAuthToken
};
