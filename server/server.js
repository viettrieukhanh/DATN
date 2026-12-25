const http = require('http');
const path = require('path');
const express = require('express');
const { createPool } = require('./config/db');
const { createSessionHub, attachSessionWebSocket } = require('./utils/sessionWs');
const {
  createCorsMiddleware,
  securityHeaders,
  getConfiguredAdminKey,
  createRateLimiter
} = require('./middlewares/security');
const { createAttachAuthMiddleware } = require('./middlewares/auth');
const { createServerMonitor } = require('./middlewares/monitor');
const { createAuthRouter } = require('./routes/auth');
const { createCommunesRouter } = require('./routes/communes');
const { createPlacesRouter } = require('./routes/places');
const { createTerrainRouter } = require('./routes/terrain');
const { createForestRouter } = require('./routes/forest');
const { createForestTilesRouter } = require('./routes/forestTiles');
const { createContoursRouter } = require('./routes/contours');
const { createVectorTilesRouter } = require('./routes/vectorTiles');
const { createProposalsRouter } = require('./routes/proposals');
const { createAdminImportRouter } = require('./routes/adminImport');
const { createSystemRouter } = require('./routes/system');

const app = express();
const PORT = process.env.PORT || 3001;

// Chỉ tin X-Forwarded-For từ reverse proxy loopback (cloudflared / nginx cục bộ) tránh giả mạo IP
app.set('trust proxy', 'loopback');

app.use(securityHeaders);
app.use(createCorsMiddleware());
// Mount import router trước express.json() 1MB để dùng riêng giới hạn 25MB cho upload GeoJSON
const pool = createPool();
const verifyKeyLimiter = createRateLimiter({
  name: 'verify-key',
  windowMs: 5 * 60 * 1000,
  maxAttempts: 15,
  message: 'Nhập sai quá nhiều lần. Vui lòng thử lại sau ít phút.'
});
const adminWriteLimiter = createRateLimiter({
  name: 'admin-write',
  windowMs: 60 * 1000,
  maxAttempts: 30,
  message: 'Quá nhiều yêu cầu ghi dữ liệu. Vui lòng thử lại sau ít giây.'
});
const tileLimiter = createRateLimiter({
  name: 'tiles',
  windowMs: 60 * 1000,
  maxAttempts: 600,
  message: 'Quá nhiều yêu cầu tải tile bản đồ. Vui lòng thử lại sau ít giây.'
});
const searchLimiter = createRateLimiter({
  name: 'search',
  windowMs: 60 * 1000,
  maxAttempts: 30,
  message: 'Quá nhiều yêu cầu tìm kiếm. Vui lòng thử lại sau ít giây.'
});
app.use(createAttachAuthMiddleware(pool));
const sessionHub = createSessionHub();
const serverMonitor = createServerMonitor();
app.use(serverMonitor.middleware);
app.use(createAdminImportRouter({
  pool,
  adminWriteLimiter: adminWriteLimiter.middleware
}));
app.use(express.json({ limit: '1mb' }));
app.use(createAuthRouter({
  pool,
  verifyKeyLimiter,
  adminWriteLimiter: adminWriteLimiter.middleware,
  sessionHub
}));

// Phục vụ cổng nội bộ theo 3 đường dẫn (/admin, /xu-ly, /phe-duyet) & Static Tiles (/tiles/*)
const portalStaticDir = path.join(__dirname, '../admin');
const portalEntryFile = path.join(__dirname, '../admin/index.html');
for (const portalPath of ['/admin', '/xu-ly', '/phe-duyet']) {
  app.use(portalPath, express.static(portalStaticDir));
  app.get(portalPath, (req, res) => {
    res.sendFile(portalEntryFile);
  });
}
app.use(createForestTilesRouter({ tileLimiter }));
app.use(createContoursRouter({ pool, tileLimiter }));
app.use(createVectorTilesRouter({ pool, tileLimiter }));
app.use('/tiles', express.static(path.join(__dirname, '../tiles'), { maxAge: '1h' }));

app.get('/', (req, res) => {
  res.json({
    name: 'WebGIS Thai Nguyen - Dia danh 1:25.000 & Giam sat Lop phu rung',
    status: 'online',
    version: '2.0.0-skeleton',
    endpoints: {
      health: '/health',
      system_data_status: '/api/system/data-status',
      map_communes_geojson: '/api/map/communes.geojson',
      communes: '/api/communes',
      places_points: '/api/places/points',
      places_lines: '/api/places/lines',
      terrain_elevation: '/api/terrain/elevation',
      terrain_profile: '/api/terrain/profile',
      forest_stats: '/api/forest/stats',
      proposals_points: '/api/proposals/points',
      proposals_lines: '/api/proposals/lines',
      admin_portal: '/admin',
      tiles_root: '/tiles'
    }
  });
});

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    console.error('Healthcheck DB error:', error);
    res.status(503).json({ status: 'error', database: 'disconnected' });
  }
});

app.use(createCommunesRouter({ pool }));
app.use(createPlacesRouter({ pool, searchLimiter: searchLimiter.middleware }));
app.use(createTerrainRouter({ pool }));
app.use(createForestRouter({ pool }));
app.use(createProposalsRouter({
  pool,
  adminWriteLimiter: adminWriteLimiter.middleware
}));
app.use(createSystemRouter({ pool, monitor: serverMonitor }));

// Centralized error handler: không làm rò rỉ stack trace / lỗi nội bộ ra client
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Dữ liệu JSON gửi lên không hợp lệ.' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Dung lượng dữ liệu vượt quá giới hạn cho phép.' });
  }
  const status = err?.statusCode || err?.status || 500;
  if (status >= 400 && status < 500 && err?.message) {
    return res.status(status).json({ error: err.message });
  }
  console.error('Unhandled API Error:', err);
  return res.status(500).json({ error: 'Internal Server Error' });
});

if (require.main === module) {
  if (!getConfiguredAdminKey()) {
    console.error('Lỗi: Thiếu cấu hình biến môi trường ADMIN_SECRET_KEY trong file .env');
    process.exit(1);
  }

  pool.query('SELECT NOW()')
    .then(() => console.log('Đã kết nối thành công tới PostgreSQL Connection Pool.'))
    .catch((err) => console.error('Lỗi kết nối cơ sở dữ liệu:', err));

  const httpServer = http.createServer(app);
  attachSessionWebSocket(httpServer, pool, sessionHub);
  httpServer.listen(PORT, () => {
    console.log(`Backend API Server running at http://localhost:${PORT}`);
  });
}

module.exports = { app, pool, sessionHub };
