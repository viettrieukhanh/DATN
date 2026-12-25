const crypto = require('crypto');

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
 * Băm mật khẩu bằng scrypt (có salt ngẫu nhiên 16 byte), không cần cài thư viện ngoài.
 */
function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plainPassword), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Đối chiếu mật khẩu an toàn thời gian hằng (timingSafeEqual).
 */
function verifyPassword(plainPassword, storedHash) {
  if (typeof plainPassword !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const derived = crypto.scryptSync(plainPassword, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function base64UrlEncode(buf) {
  return Buffer.from(buf).toString('base64url');
}

function signAuthToken(user, sessionId = null) {
  const secret = getTokenSecret();
  if (!secret) throw new Error('Thiếu khóa ký token (ADMIN_SECRET_KEY hoặc AUTH_TOKEN_SECRET).');
  const payload = {
    sub: user.id,
    username: user.username,
    role: user.vai_tro,
    name: user.ho_ten,
    ...(sessionId ? { sid: sessionId } : {}),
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
