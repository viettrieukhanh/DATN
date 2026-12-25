const path = require('path');
const express = require('express');
const { createPool } = require('./config/db');
const {
  createCorsMiddleware,
  securityHeaders,
  getConfiguredAdminKey,
  isValidAdminKey,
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

// Hỗ trợ nhận đúng IP client khi đứng sau Ngrok / Reverse Proxy
app.set('trust proxy', 1);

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
  adminWriteLimiter: adminWriteLimiter.middleware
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
app.use(createForestTilesRouter());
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

app.post('/api/admin/verify-key', (req, res) => {
  if (!getConfiguredAdminKey()) {
    return res.status(503).json({
      success: false,
      error: 'Máy chủ chưa cấu hình ADMIN_SECRET_KEY trong file .env.'
    });
  }

  const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
  if (!verifyKeyLimiter.check(clientIp)) {
    return res.status(429).json({
      success: false,
      error: 'Nhập sai quá nhiều lần. Vui lòng thử lại sau ít phút.'
    });
  }

  const key = req.body && typeof req.body.key === 'string' ? req.body.key : '';
  if (isValidAdminKey(key)) {
    verifyKeyLimiter.reset(clientIp);
    return res.json({ success: true, message: 'Khóa quản trị chính xác.' });
  }

  verifyKeyLimiter.record(clientIp);
  return res.status(401).json({ success: false, error: 'Khóa quản trị không chính xác.' });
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
  console.error('Unhandled API Error:', err);
  if (res.headersSent) return next(err);
  res.status(err.statusCode || 500).json({ error: 'Internal Server Error' });
});

if (require.main === module) {
  if (!getConfiguredAdminKey()) {
    console.error('Lỗi: Thiếu cấu hình biến môi trường ADMIN_SECRET_KEY trong file .env');
    process.exit(1);
  }

  pool.query('SELECT NOW()')
    .then(() => console.log('Đã kết nối thành công tới PostgreSQL Connection Pool.'))
    .catch((err) => console.error('Lỗi kết nối cơ sở dữ liệu:', err));

  app.listen(PORT, () => {
    console.log(`Backend API Server running at http://localhost:${PORT}`);
  });
}

module.exports = { app, pool };
