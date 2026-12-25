const { WebSocketServer } = require('ws');
const { isAllowedOrigin } = require('../middlewares/security');
const { getSessionErrorMessage } = require('../middlewares/auth');
const { verifyAuthToken, isSessionActive, getSessionTtlMs } = require('./authToken');
const { tableExists } = require('./dbHelpers');

const WS_OPEN = 1;
const WS_SESSION_PATH = '/ws/session';
const AUTH_TIMEOUT_MS = 5000;
const HEARTBEAT_MS = 30000;

/**
 * Trung tâm đẩy thông báo kết thúc phiên tức thì qua WebSocket (không chiếm 6 slot HTTP/1.1, không polling DB).
 */
function createSessionHub() {
  const clients = new Map();

  function register(userId, sid, ws) {
    const key = Number(userId);
    if (!Number.isInteger(key) || key <= 0 || !sid) return null;
    const entry = { sid, ws };
    if (!clients.has(key)) clients.set(key, new Set());
    clients.get(key).add(entry);
    return entry;
  }

  function unregister(userId, entry) {
    if (!entry) return;
    const key = Number(userId);
    const set = clients.get(key);
    if (!set) return;
    set.delete(entry);
    if (set.size === 0) clients.delete(key);
  }

  function hasActiveSocket(userId) {
    const set = clients.get(Number(userId));
    if (!set || set.size === 0) return false;
    for (const entry of set) {
      if (entry.ws.readyState === WS_OPEN) return true;
    }
    return false;
  }

  function notifySessionEnded(userId, excludeSid, code, message) {
    const key = Number(userId);
    const set = clients.get(key);
    if (!set || set.size === 0) return 0;
    const payload = JSON.stringify({ event: 'session_ended', code, message });
    let notified = 0;
    for (const entry of [...set]) {
      if (excludeSid && entry.sid === excludeSid) continue;
      try {
        if (entry.ws.readyState === WS_OPEN) {
          entry.ws.send(payload);
          notified += 1;
        }
        entry.ws.close(4001, code || 'SESSION_ENDED');
      } catch {
        // Bỏ qua socket đã đóng
      }
      set.delete(entry);
    }
    if (set.size === 0) clients.delete(key);
    return notified;
  }

  return {
    register,
    unregister,
    hasActiveSocket,
    notifySessionEnded
  };
}

function sendJson(ws, obj) {
  try {
    if (ws.readyState === WS_OPEN) ws.send(JSON.stringify(obj));
  } catch {
    // Bỏ qua socket đã đóng
  }
}

/**
 * Gắn WebSocket server vào httpServer trên đường dẫn /ws/session.
 * Xác thực bằng message đầu tiên { type: 'auth', token } để không lộ token trên URL/log.
 */
function attachSessionWebSocket(httpServer, pool, sessionHub) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        try { ws.terminate(); } catch { /* ignore */ }
        continue;
      }
      ws.isAlive = false;
      try { ws.ping(); } catch { /* ignore */ }
    }
  }, HEARTBEAT_MS);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  wss.on('close', () => clearInterval(heartbeat));

  httpServer.on('upgrade', (req, socket, head) => {
    const rawUrl = req.url || '/';
    const pathname = rawUrl.split('?')[0];
    if (pathname !== WS_SESSION_PATH) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const reqLike = {
      socket: req.socket,
      get: (header) => req.headers[String(header).toLowerCase()]
    };
    if (!isAllowedOrigin(req.headers.origin, reqLike)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws);
    });
  });

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    let boundUserId = null;
    let boundEntry = null;
    let authenticated = false;
    let authStarted = false;

    const authTimer = setTimeout(() => {
      if (!authenticated) {
        try { ws.close(4001, 'AUTH_TIMEOUT'); } catch { /* ignore */ }
      }
    }, AUTH_TIMEOUT_MS);
    if (typeof authTimer.unref === 'function') authTimer.unref();

    ws.on('message', async (raw) => {
      if (authenticated || authStarted) return;
      authStarted = true;
      let msg = null;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        ws.close(4001, 'BAD_PAYLOAD');
        return;
      }
      if (!msg || msg.type !== 'auth' || typeof msg.token !== 'string') {
        ws.close(4001, 'UNAUTHENTICATED');
        return;
      }

      const payload = verifyAuthToken(msg.token.trim());
      if (!payload || !payload.sub || !payload.sid) {
        sendJson(ws, { event: 'session_ended', code: 'SESSION_REVOKED', message: getSessionErrorMessage('SESSION_REVOKED') });
        ws.close(4001, 'UNAUTHENTICATED');
        return;
      }

      try {
        if (!(await tableExists(pool, 'nguoi_dung'))) {
          ws.close(1011, 'DB_NOT_READY');
          return;
        }
        const { rows } = await pool.query(
          `SELECT id, vai_tro, trang_thai, active_session_id, session_last_seen
           FROM nguoi_dung
           WHERE id = $1`,
          [Number(payload.sub)]
        );
        const user = rows[0];
        let errCode = null;
        if (!user) {
          errCode = 'SESSION_REVOKED';
        } else if (user.trang_thai !== 'hoat_dong') {
          errCode = 'ACCOUNT_LOCKED';
        } else if (!user.active_session_id) {
          errCode = 'SESSION_REVOKED';
        } else if (user.active_session_id !== payload.sid) {
          errCode = 'SESSION_REPLACED';
        } else if (!isSessionActive(user.active_session_id, user.session_last_seen, Date.now(), getSessionTtlMs(user.vai_tro))) {
          errCode = 'SESSION_EXPIRED';
        }

        if (errCode) {
          sendJson(ws, {
            event: 'session_ended',
            code: errCode,
            message: getSessionErrorMessage(errCode)
          });
          ws.close(4001, errCode);
          return;
        }

        clearTimeout(authTimer);
        if (ws.readyState !== WS_OPEN) return;
        authenticated = true;
        boundUserId = user.id;
        boundEntry = sessionHub.register(user.id, payload.sid, ws);
        sendJson(ws, { event: 'auth_ok' });
      } catch {
        try { ws.close(1011, 'SERVER_ERROR'); } catch { /* ignore */ }
      }
    });

    const cleanup = () => {
      clearTimeout(authTimer);
      if (boundUserId !== null && boundEntry) {
        sessionHub.unregister(boundUserId, boundEntry);
        boundEntry = null;
      }
    };
    ws.on('close', cleanup);
    ws.on('error', cleanup);
  });

  return wss;
}

module.exports = {
  WS_SESSION_PATH,
  createSessionHub,
  attachSessionWebSocket
};
