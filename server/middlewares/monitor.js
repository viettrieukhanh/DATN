const os = require('os');
const { getClientIp } = require('./security');

const MAX_RECENT_REQUESTS = 60;
const ACTIVE_5M_MS = 5 * 60 * 1000;
const ACTIVE_1H_MS = 60 * 60 * 1000;
const MAX_CLIENTS_TRACKED = 500;

/**
 * Bộ theo dõi request & tách riêng Tài khoản đã đăng nhập vs Khách (ring buffer RAM, không ghi đĩa).
 * Khóa theo `user:<username>` hoặc `guest:<ip>` để không gộp nhầm người dùng chung Wi-Fi.
 */
function createServerMonitor() {
  const startedAt = new Date().toISOString();
  const recentRequests = [];
  const clients = new Map();
  let totalRequests = 0;
  let tileRequests = 0;

  function pruneClients(now) {
    for (const [key, info] of clients.entries()) {
      if (now - info.lastSeenMs > ACTIVE_1H_MS) {
        clients.delete(key);
      }
    }
    while (clients.size > MAX_CLIENTS_TRACKED) {
      const oldestKey = clients.keys().next().value;
      clients.delete(oldestKey);
    }
  }

  function middleware(req, res, next) {
    const rawPath = (req.originalUrl || req.url || '').split('?')[0];
    // Bỏ qua ping health nội bộ, SSE phiên và endpoint tự xem status để log không bị nhiễu
    if (rawPath === '/health' || rawPath === '/api/admin/server-status' || rawPath === '/api/auth/session-events') {
      return next();
    }

    const startMs = Date.now();
    const ip = getClientIp(req);

    res.on('finish', () => {
      const now = Date.now();
      const durationMs = now - startMs;
      const auth = req.authUser && req.authUser.username ? req.authUser : null;
      const isTile = rawPath.startsWith('/tiles/');
      const isStaticAsset = isTile
        || rawPath === '/favicon.ico'
        || rawPath.startsWith('/admin')
        || rawPath.startsWith('/xu-ly')
        || rawPath.startsWith('/phe-duyet');

      totalRequests += 1;
      if (isTile) tileRequests += 1;

      const key = auth ? `user:${auth.username}` : `guest:${ip}`;
      const prev = clients.get(key);
      // Không tạo bản ghi "Khách" ảo từ request tải tile hoặc file tĩnh cổng nội bộ (trình duyệt không kèm Bearer token)
      if (!isStaticAsset || auth || prev) {
        clients.set(key, {
          key,
          isGuest: !auth,
          ip,
          user: auth ? auth.username : null,
          hoTen: auth ? (auth.ho_ten || auth.username) : null,
          vaiTro: auth ? (auth.vai_tro || null) : null,
          lastSeenMs: now,
          requests1h: prev && now - prev.lastSeenMs <= ACTIVE_1H_MS ? prev.requests1h + 1 : 1,
          lastPath: isStaticAsset ? (prev?.lastPath || rawPath) : rawPath
        });
      }
      if (clients.size > 100 || totalRequests % 50 === 0) {
        pruneClients(now);
      }

      if (!isStaticAsset) {
        recentRequests.unshift({
          time: new Date(now).toISOString(),
          method: req.method,
          path: rawPath,
          status: res.statusCode,
          ms: durationMs,
          ip,
          user: auth ? auth.username : null,
          ho_ten: auth ? (auth.ho_ten || auth.username) : null,
          vai_tro: auth ? (auth.vai_tro || null) : null,
          is_guest: !auth
        });
        if (recentRequests.length > MAX_RECENT_REQUESTS) {
          recentRequests.length = MAX_RECENT_REQUESTS;
        }
      }
    });

    return next();
  }

  function getSnapshot() {
    const now = Date.now();
    pruneClients(now);

    let active5m = 0;
    let loggedIn5m = 0;
    let loggedIn1h = 0;
    let guests5m = 0;
    let guests1h = 0;
    const recentClients = [];
    const activeAccounts = [];
    const activeGuests = [];

    for (const info of clients.values()) {
      const is5m = now - info.lastSeenMs <= ACTIVE_5M_MS;
      if (is5m) active5m += 1;

      const entry = {
        is_guest: info.isGuest,
        ip: info.ip,
        user: info.user,
        ho_ten: info.hoTen,
        vai_tro: info.vaiTro,
        requests_1h: info.requests1h,
        last_path: info.lastPath,
        last_seen: new Date(info.lastSeenMs).toISOString(),
        online_5m: is5m
      };
      recentClients.push(entry);

      if (info.isGuest) {
        guests1h += 1;
        if (is5m) guests5m += 1;
        activeGuests.push(entry);
      } else {
        loggedIn1h += 1;
        if (is5m) loggedIn5m += 1;
        activeAccounts.push(entry);
      }
    }

    const byLastSeenDesc = (a, b) => (a.last_seen < b.last_seen ? 1 : -1);
    recentClients.sort(byLastSeenDesc);
    activeAccounts.sort(byLastSeenDesc);
    activeGuests.sort(byLastSeenDesc);

    const mem = process.memoryUsage();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const loads = os.loadavg();

    return {
      started_at: startedAt,
      uptime_sec: Math.round(process.uptime()),
      node_version: process.version,
      platform: `${os.platform()} ${os.arch()}`,
      hostname: os.hostname(),
      memory: {
        rss_mb: Math.round((mem.rss / 1048576) * 10) / 10,
        heap_used_mb: Math.round((mem.heapUsed / 1048576) * 10) / 10,
        sys_total_mb: Math.round(totalMem / 1048576),
        sys_used_mb: Math.round(usedMem / 1048576),
        sys_used_pct: totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0
      },
      cpu: {
        cores: os.cpus().length,
        load_1m: Math.round(loads[0] * 100) / 100,
        load_5m: Math.round(loads[1] * 100) / 100
      },
      traffic: {
        total_requests: totalRequests,
        tile_requests: tileRequests,
        active_users_5m: active5m,
        active_users_1h: recentClients.length,
        logged_in_5m: loggedIn5m,
        logged_in_1h: loggedIn1h,
        guests_5m: guests5m,
        guests_1h: guests1h
      },
      active_accounts: activeAccounts.slice(0, 20),
      active_guests: activeGuests.slice(0, 20),
      recent_clients: recentClients.slice(0, 20),
      recent_requests: recentRequests.slice(0, 40)
    };
  }

  return { middleware, getSnapshot };
}

module.exports = { createServerMonitor };
