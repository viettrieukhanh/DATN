const test = require('node:test');
const assert = require('node:assert/strict');

const {
  isAllowedOrigin,
  getClientIp,
  createRateLimiter
} = require('../middlewares/security');

const {
  USER_ROLES,
  DEFAULT_ROLE,
  createAttachAuthMiddleware,
  requireAuthRole
} = require('../middlewares/auth');

const { buildPendingDataResponse } = require('../utils/dbHelpers');
const {
  isPointTable,
  isLineTable,
  isPlaceTable,
  VI_FROM_CHARS,
  VI_TO_CHARS,
  normalizeViText,
  buildUnaccentSqlExpr,
  buildValidNameCondition
} = require('../utils/placeTables');
const {
  STANDARD_SESSION_IDLE_TTL_MS,
  STRICT_SESSION_IDLE_TTL_MS,
  isStrictSingleSessionRole,
  getSessionTtlMs,
  isSessionActive,
  hashPassword,
  verifyPassword,
  signAuthToken,
  verifyAuthToken
} = require('../utils/authToken');
const { createAuthRouter } = require('../routes/auth');
const { createSessionHub, attachSessionWebSocket } = require('../utils/sessionWs');
const { createPlacesRouter } = require('../routes/places');
const { createForestRouter } = require('../routes/forest');
const { getForestAnalytics, getForestHotspots } = require('../services/forestService');
const { bearingToDirection, formatNearestSummary, findPlacesInBuffer } = require('../services/nearestPlaceService');
const { computeDistanceBins } = require('../scripts/database/load_forest_analytics');
const { createTerrainRouter } = require('../routes/terrain');
const { createSystemRouter } = require('../routes/system');
const {
  DEFAULT_VN2000_CRS,
  getCrsByCode,
  buildTransformFrom4326SqlExpr,
  detectGeoJsonCrs,
  inspectImport,
  applyGeoJsonImport
} = require('../services/geoImportService');
const {
  truncateUtf8Bytes,
  buildShpAndShx,
  buildDbf,
  buildProposalShapefileZip
} = require('../services/shpExportService');
const { createProposalsRouter, sanitizeAttributes } = require('../routes/proposals');
const { createAdminImportRouter } = require('../routes/adminImport');
const { createServerMonitor } = require('../middlewares/monitor');
const { getElevationAt, getElevationProfile, classifySlope, classifyAspect } = require('../services/terrainService');
const { EMPTY_PNG, renderForestRangeTile, renderTerrainClassTile, inspectForestPatch, traceComponentRings } = require('../services/forestTileService');

test('isAllowedOrigin allows localhost, same-host Ngrok tunnel, and blocks arbitrary domains', () => {
  const mockReq = (host) => ({
    get: (header) => (header.toLowerCase() === 'host' ? host : undefined)
  });

  assert.equal(isAllowedOrigin(undefined, mockReq('localhost:3001')), true);
  assert.equal(isAllowedOrigin('http://localhost:5173', mockReq('localhost:3001')), true);
  assert.equal(isAllowedOrigin('http://192.168.1.25:5173', mockReq('localhost:3001')), true);
  assert.equal(
    isAllowedOrigin('https://glacier-wimp-frayed.ngrok-free.dev', mockReq('glacier-wimp-frayed.ngrok-free.dev')),
    true
  );
  assert.equal(
    isAllowedOrigin('https://evil.ngrok-free.app', mockReq('glacier-wimp-frayed.ngrok-free.dev')),
    false
  );
});

test('createRateLimiter blocks after maxAttempts and resets properly', () => {
  const limiter = createRateLimiter({ windowMs: 60000, maxAttempts: 3, message: 'Blocked' });
  assert.equal(limiter.check('1.2.3.4'), true);
  limiter.record('1.2.3.4');
  limiter.record('1.2.3.4');
  assert.equal(limiter.check('1.2.3.4'), true);
  limiter.record('1.2.3.4');
  assert.equal(limiter.check('1.2.3.4'), false);
  limiter.reset('1.2.3.4');
  assert.equal(limiter.check('1.2.3.4'), true);
});

test('getClientIp trusts cf-connecting-ip only from loopback and enforce sets Retry-After', () => {
  assert.equal(
    getClientIp({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': '203.0.113.9' }, ip: '127.0.0.1' }),
    '203.0.113.9'
  );
  assert.equal(
    getClientIp({ socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: { 'cf-connecting-ip': '203.0.113.10' }, ip: '::ffff:127.0.0.1' }),
    '203.0.113.10'
  );
  assert.equal(
    getClientIp({ socket: { remoteAddress: '192.168.1.50' }, headers: { 'cf-connecting-ip': '8.8.8.8' }, ip: '192.168.1.50' }),
    '192.168.1.50'
  );

  const limiter = createRateLimiter({ name: 'test-enforce', windowMs: 60000, maxAttempts: 2, message: 'Too many' });
  const req = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': '198.51.100.7' }, ip: '127.0.0.1' };
  const headers = {};
  let statusCode = null;
  let body = null;
  const res = {
    setHeader(k, v) { headers[k] = v; },
    status(c) { statusCode = c; return { json(b) { body = b; } }; }
  };

  assert.equal(limiter.enforce(req, res), true);
  assert.equal(limiter.enforce(req, res), true);
  assert.equal(limiter.enforce(req, res), false);
  assert.equal(statusCode, 429);
  assert.equal(body.error, 'Too many');
  assert.ok(Number(headers['Retry-After']) >= 1);
});

test('USER_ROLES defines 5 staff roles with khach default', () => {
  assert.equal(USER_ROLES.length, 5);
  assert.equal(DEFAULT_ROLE, 'khach');
  assert.equal(USER_ROLES.includes('bien_tap'), true);
  assert.equal(USER_ROLES.includes('quan_ly'), true);
});

test('authToken hashes passwords with scrypt and signs/verifies HMAC tokens', async () => {
  const prev = process.env.AUTH_TOKEN_SECRET;
  process.env.AUTH_TOKEN_SECRET = 'unit_test_secret_value';
  try {
    const hash = await hashPassword('MyPass123');
    assert.equal(await verifyPassword('MyPass123', hash), true);
    assert.equal(await verifyPassword('WrongPass', hash), false);
    assert.equal(await verifyPassword('a'.repeat(129), hash), false);
    assert.throws(() => signAuthToken({ id: 7, username: 'diachinh', vai_tro: 'dia_chinh', ho_ten: 'Test User' }));

    const token = signAuthToken({ id: 7, username: 'diachinh', vai_tro: 'dia_chinh', ho_ten: 'Test User' }, 'sid-7');
    const decoded = verifyAuthToken(token);
    assert.equal(decoded.sub, 7);
    assert.equal(decoded.role, 'dia_chinh');
    assert.equal(decoded.sid, 'sid-7');
    assert.equal(verifyAuthToken(`${token}x`), null);
  } finally {
    if (prev !== undefined) process.env.AUTH_TOKEN_SECRET = prev;
    else delete process.env.AUTH_TOKEN_SECRET;
  }
});

test('requireAuthRole enforces Bearer roles strictly and rejects legacy x-admin-key', () => {
  const run = (allowed, req) => {
    let nextCalled = false;
    let statusCode = null;
    let payload = null;
    const res = {
      status(code) {
        statusCode = code;
        return { json(body) { payload = body; } };
      }
    };
    requireAuthRole(allowed)(req, res, () => { nextCalled = true; });
    return { nextCalled, statusCode, payload };
  };

  const unauth = run(['dia_chinh'], { headers: {} });
  assert.equal(unauth.nextCalled, false);
  assert.equal(unauth.statusCode, 401);

  const forbidden = run(['dia_chinh'], { headers: {}, authUser: { id: 2, vai_tro: 'kiem_lam' } });
  assert.equal(forbidden.nextCalled, false);
  assert.equal(forbidden.statusCode, 403);

  const okBearer = run(['dia_chinh'], { headers: {}, authUser: { id: 3, vai_tro: 'dia_chinh' } });
  assert.equal(okBearer.nextCalled, true);

  const rejectedLegacyKey = run(['quan_tri'], {
    headers: { 'x-admin-key': 'legacy_admin_key' },
    socket: { remoteAddress: '127.0.0.1' }
  });
  assert.equal(rejectedLegacyKey.nextCalled, false);
  assert.equal(rejectedLegacyKey.statusCode, 401);
});

test('buildPendingDataResponse and terrain service return structured shapes and GeoTIFF values', async () => {
  const pending = buildPendingDataResponse('dia_danh_diem');
  assert.equal(pending.ready, false);
  assert.equal(pending.pending_table, 'dia_danh_diem');
  assert.deepEqual(pending.data, []);

  assert.equal(classifySlope(0), 'Bằng phẳng');
  assert.equal(classifySlope(5.5), 'Dốc nhẹ');
  assert.equal(classifySlope(12), 'Dốc vừa');
  assert.equal(classifySlope(22), 'Dốc khá');
  assert.equal(classifySlope(30), 'Dốc mạnh');
  assert.equal(classifySlope(40), 'Rất dốc');

  assert.equal(classifyAspect(0), 'Bắc');
  assert.equal(classifyAspect(45), 'Đông Bắc');
  assert.equal(classifyAspect(180), 'Nam');
  assert.equal(classifyAspect(359), 'Bắc');
  assert.equal(classifyAspect(-1), 'Bằng phẳng (Không hướng)');

  const elev = await getElevationAt(105.82, 21.6);
  assert.equal(elev.ready, true);
  assert.equal(elev.inside, true);
  assert.equal(elev.lng, 105.82);
  assert.equal(typeof elev.elevation_m, 'number');
  assert.ok(elev.elevation_m > 0);
  assert.ok(elev.slope_deg === null || elev.slope_deg >= 0);
  assert.ok(typeof elev.slope_class === 'string' && elev.slope_class.length > 0);
  assert.ok(typeof elev.aspect_direction === 'string' && elev.aspect_direction.length > 0);

  const outside = await getElevationAt(104.0, 20.0);
  assert.equal(outside.ready, true);
  assert.equal(outside.inside, false);
  assert.equal(outside.elevation_m, null);

  const prof = await getElevationProfile([[105.8, 21.6], [105.85, 21.65]], { sampleCount: 25 });
  assert.equal(prof.ready, true);
  assert.equal(prof.inside, true);
  assert.equal(prof.points_count, 2);
  assert.equal(prof.samples.length, 25);
  assert.ok(prof.total_distance_m > 5000);
  assert.ok(prof.valid_count > 20);
  assert.ok(prof.min_elevation_m <= prof.max_elevation_m);
  assert.equal(prof.samples[0].distance_m, 0);
  assert.equal(prof.samples[prof.samples.length - 1].distance_m, prof.total_distance_m);
  assert.equal(prof.vertices.length, 2);
  assert.equal(prof.vertices[0].label, 'A');
  assert.equal(prof.vertices[1].label, 'B');
  assert.ok(prof.extremes.min && prof.extremes.max);
  assert.equal(typeof prof.samples[0].slope_class, 'string');

  const profOutside = await getElevationProfile([[104.0, 20.0], [104.05, 20.05]], { sampleCount: 10 });
  assert.equal(profOutside.ready, true);
  assert.equal(profOutside.inside, false);
  assert.equal(profOutside.valid_count, 0);
  assert.equal(profOutside.min_elevation_m, null);
});

test('renderForestRangeTile encodes valid 256x256 PNG and falls back to EMPTY_PNG on missing tile', async () => {
  const png2025 = await renderForestRangeTile(2017, 2025, 12, 3251, 1789);
  assert.equal(png2025.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png2025.readUInt32BE(16), 256);
  assert.equal(png2025.readUInt32BE(20), 256);

  const pngLossOnly = await renderForestRangeTile(2020, 2021, 12, 3251, 1789, 'loss');
  const pngGainOnly = await renderForestRangeTile(2020, 2021, 12, 3251, 1789, 'gain');
  assert.notEqual(pngLossOnly.equals(pngGainOnly), true);

  const pngZoom15 = await renderForestRangeTile(2020, 2021, 15, 26008, 14312, 'all');
  assert.equal(pngZoom15.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');

  const pngZoom19 = await renderForestRangeTile(2020, 2021, 19, 416128, 228992, 'all');
  assert.equal(pngZoom19.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');

  const missing = await renderForestRangeTile(2017, 2025, 12, 0, 0);
  assert.equal(missing, EMPTY_PNG);
});

test('renderTerrainClassTile encodes crisp 256x256 PNGs for elevation_bands and slope at z15', async () => {
  const elevTile = await renderTerrainClassTile('elevation_bands', 15, 26015, 14315);
  assert.equal(elevTile.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(elevTile.readUInt32BE(16), 256);
  assert.equal(elevTile.readUInt32BE(20), 256);
  assert.notEqual(elevTile.equals(EMPTY_PNG), true);

  const slopeTile = await renderTerrainClassTile('slope', 15, 26015, 14315);
  assert.equal(slopeTile.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.notEqual(slopeTile.equals(EMPTY_PNG), true);
  assert.notEqual(elevTile.equals(slopeTile), true);

  const outsideTile = await renderTerrainClassTile('elevation_bands', 15, 0, 0);
  assert.equal(outsideTile, EMPTY_PNG);
});

test('inspectForestPatch and traceComponentRings produce RFC 7946 CCW outer and CW hole winding', async () => {
  const miss = await inspectForestPatch(0, 0, 2017, 2025, 'all');
  assert.equal(miss.found, false);

  const same = await inspectForestPatch(105.848, 21.594, 2025, 2025, 'all');
  assert.equal(same.found, false);

  // Synthetic 5x5 donut (outer 3x3 ring minus center pixel)
  const meta = { width: 5, height: 5, left: 11700000, top: 2450000 };
  const pixels = new Set();
  for (let y = 1; y <= 3; y += 1) {
    for (let x = 1; x <= 3; x += 1) {
      if (x === 2 && y === 2) continue;
      pixels.add(y * meta.width + x);
    }
  }
  const geom = traceComponentRings(pixels, meta, 15, 15);
  assert.ok(geom);
  assert.equal(geom.type, 'Polygon');
  assert.equal(geom.coordinates.length, 2);

  const signedArea = (ring) => {
    let s = 0;
    for (let i = 0; i < ring.length - 1; i += 1) {
      s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    }
    return s;
  };
  assert.ok(signedArea(geom.coordinates[0]) > 0, 'Outer ring must be CCW (signed > 0)');
  assert.ok(signedArea(geom.coordinates[1]) < 0, 'Hole ring must be CW (signed < 0)');
});

test('placeTables whitelist and detectGeoJsonCrs catch mislabeled CRS84 meter files', () => {
  assert.equal(isPointTable('dan_cu'), true);
  assert.equal(isPointTable('tv_tuyen'), false);
  assert.equal(isLineTable('kx_tuyen'), true);
  assert.equal(isPlaceTable('xa'), false);

  const valid4326 = detectGeoJsonCrs({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [105.82, 21.59] }, properties: {} }]
  });
  assert.equal(valid4326.status, 'ok');
  assert.equal(valid4326.isProjected, false);

  const mislabeledMeters = detectGeoJsonCrs({
    type: 'FeatureCollection',
    crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } },
    features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [585000, 2388000] }, properties: {} }]
  });
  assert.equal(mislabeledMeters.status, 'mismatch_meters');
  assert.equal(mislabeledMeters.isProjected, true);

  const outside = detectGeoJsonCrs({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [108.2, 16.0] }, properties: {} }]
  });
  assert.equal(outside.status, 'out_of_bounds');
});

test('normalizeViText and SQL unaccent mapping handle Vietnamese diacritics consistently', () => {
  assert.equal(VI_FROM_CHARS.length, VI_TO_CHARS.length);
  assert.equal(normalizeViText('Phổ Yên'), 'pho yen');
  assert.equal(normalizeViText('Định Hóa'), 'dinh hoa');
  assert.equal(normalizeViText('Sông Công'), 'song cong');
  assert.equal(normalizeViText('  Thái Nguyên  '), 'thai nguyen');
  assert.equal(normalizeViText('Bắc Kạn'), 'bac kan');
  const sqlExpr = buildUnaccentSqlExpr('t.tendiadanh');
  assert.ok(sqlExpr.includes('translate(LOWER(COALESCE(t.tendiadanh'));

  const validCond = buildValidNameCondition('t');
  assert.ok(validCond.includes("'khong ton tai'"));
  assert.ok(validCond.includes("NOT LIKE '%khong ton tai%'"));
  assert.ok(validCond.includes("'null'"));
});

test('sanitizeAttributes keeps line cut/join metadata keys and strips unknown fields', () => {
  const out = sanitizeAttributes({
    tendiadanh: '  suối Khuổi Chán ',
    kieu_chinh_sua: 'tach',
    tuyen_gop_id: 42,
    ten_doan_2: 'suối nhánh 2',
    evil_field: 'drop table'
  });
  assert.equal(out.tendiadanh, 'suối Khuổi Chán');
  assert.equal(out.kieu_chinh_sua, 'tach');
  assert.equal(out.tuyen_gop_id, '42');
  assert.equal(out.ten_doan_2, 'suối nhánh 2');
  assert.equal('evil_field' in out, false);
});

test('createServerMonitor separates logged-in accounts from guests sharing the same IP', () => {
  const monitor = createServerMonitor();
  const runReq = (url, ip, user) => {
    let onFinish = null;
    const req = {
      method: 'GET',
      originalUrl: url,
      url,
      socket: { remoteAddress: ip },
      headers: {},
      ip,
      authUser: user || null
    };
    const res = {
      statusCode: 200,
      on(ev, cb) {
        if (ev === 'finish') onFinish = cb;
      }
    };
    monitor.middleware(req, res, () => {
      if (onFinish) onFinish();
    });
  };

  runReq('/health', '127.0.0.1', null);
  runReq('/api/admin/server-status', '127.0.0.1', { username: 'admin', ho_ten: 'Admin', vai_tro: 'quan_tri' });
  runReq('/api/places/points', '203.0.113.5', { username: 'diachinh', ho_ten: 'Cán bộ A', vai_tro: 'dia_chinh' });
  runReq('/api/communes', '203.0.113.5', null);
  runReq('/tiles/places/dan_cu/12/3251/1789.pbf', '203.0.113.99', null);
  runReq('/admin/manifest.json', '127.0.0.1', null);

  const snap = monitor.getSnapshot();
  assert.equal(snap.traffic.total_requests, 4);
  assert.equal(snap.traffic.tile_requests, 1);
  assert.equal(snap.traffic.logged_in_5m, 1);
  assert.equal(snap.traffic.guests_5m, 1);
  assert.equal(snap.active_guests.length, 1);
  assert.equal(snap.recent_requests.length, 2);
  assert.equal(snap.active_accounts[0].ho_ten, 'Cán bộ A');
  assert.equal(snap.active_accounts[0].vai_tro, 'dia_chinh');
  assert.equal(snap.active_guests[0].ip, '203.0.113.5');
  assert.equal(snap.recent_requests.length, 2);
});

test('PUT /api/proposals/points/:id enforces cho_xu_ly status, owner check, and updates valid proposal', async () => {
  const passLimiter = (_req, _res, next) => next();
  const runPut = async (row, reqOverrides = {}) => {
    const queries = [];
    const pool = {
      async query(sql, params) {
        queries.push({ sql, params });
        if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
        if (sql.includes('FROM de_xuat_hieu_chinh_diem')) return { rows: row ? [row] : [] };
        if (sql.includes('SELECT ma_xa FROM xa')) return { rows: [{ ma_xa: '05431' }] };
        if (sql.includes('UPDATE de_xuat_hieu_chinh_diem')) {
          return { rows: [{ id: row.id, trang_thai: row.trang_thai, ten_hien_thi: params[2], ma_xa: params[4] }] };
        }
        return { rows: [] };
      }
    };
    const router = createProposalsRouter({ pool, adminWriteLimiter: passLimiter });
    const layer = router.stack.find(
      (l) => l.route && l.route.path === '/api/proposals/points/:id' && l.route.methods.put
    );
    assert.ok(layer, 'Expected PUT /api/proposals/points/:id route');
    const handler = layer.route.stack[layer.route.stack.length - 1].handle;
    let statusCode = 200;
    let body = null;
    const req = {
      params: { id: '7' },
      userRole: 'dia_chinh',
      authUser: { id: 10, ho_ten: 'Cán bộ A' },
      body: {
        geom_moi: { type: 'Point', coordinates: [105.82, 21.59] },
        du_lieu_moi: { tendiadanh: 'Điểm mới sửa' },
        ghi_chu: 'Dời lại cho đúng'
      },
      ...reqOverrides
    };
    const res = {
      status(code) { statusCode = code; return this; },
      json(payload) { body = payload; return this; }
    };
    await handler(req, res, (err) => { throw err; });
    return { statusCode, body, queries };
  };

  const baseRow = {
    id: 7,
    source_table: 'dan_cu',
    object_id: 12,
    loai_thao_tac: 'sua',
    ma_xa: '05431',
    trang_thai: 'cho_xu_ly',
    nguoi_gui_id: 10,
    nguoi_gui: 'Cán bộ A',
    ghi_chu: 'Cũ',
    du_lieu_cu: { tendiadanh: 'Điểm cũ' },
    du_lieu_moi: { tendiadanh: 'Điểm nháp' },
    geom_moi_text: '{"type":"Point","coordinates":[105.81,21.58]}'
  };

  const locked = await runPut({ ...baseRow, trang_thai: 'dang_xu_ly' });
  assert.equal(locked.statusCode, 409);

  const forbidden = await runPut({ ...baseRow, nguoi_gui_id: 99, nguoi_gui: 'Cán bộ A' });
  assert.equal(forbidden.statusCode, 403);

  const deletedOwner = await runPut({ ...baseRow, nguoi_gui_id: null, nguoi_gui: 'Cán bộ A' });
  assert.equal(deletedOwner.statusCode, 403);

  const badGeom = await runPut(baseRow, {
    body: { geom_moi: { type: 'Point', coordinates: [999, 21] } }
  });
  assert.equal(badGeom.statusCode, 400);

  const ok = await runPut(baseRow);
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.body.success, true);
  assert.equal(ok.body.data.ten_hien_thi, 'Điểm mới sửa');
  assert.ok(ok.queries.some((q) => q.sql.includes('UPDATE de_xuat_hieu_chinh_diem')));
});

test('GET /api/admin/import/batches/:id/geojson returns staged GeoJSON without exposing stored_file', async () => {
  const fs = require('fs');
  const path = require('path');
  const stagingDir = path.join(__dirname, '..', 'uploads_staging');
  fs.mkdirSync(stagingDir, { recursive: true });
  const tempName = `unit_test_${Date.now()}.geojson`;
  const tempPath = path.join(stagingDir, tempName);
  const sampleGeoJson = {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [105.82, 21.59] }, properties: { tendiadanh: 'Xóm A' } }]
  };
  fs.writeFileSync(tempPath, JSON.stringify(sampleGeoJson), 'utf8');

  const passLimiter = (_req, _res, next) => next();
  const runGet = async (id, mockRow) => {
    const pool = {
      async query(sql) {
        if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
        if (sql.includes('FROM lo_cap_nhat_geojson')) return { rows: mockRow ? [mockRow] : [] };
        return { rows: [] };
      }
    };
    const router = createAdminImportRouter({ pool, adminWriteLimiter: passLimiter });
    const layer = router.stack.find(
      (l) => l.route && l.route.path === '/api/admin/import/batches/:id/geojson' && l.route.methods.get
    );
    assert.ok(layer, 'Expected GET /api/admin/import/batches/:id/geojson route');
    const handler = layer.route.stack[layer.route.stack.length - 1].handle;
    let statusCode = 200;
    let body = null;
    const req = { params: { id }, userRole: 'quan_tri' };
    const res = {
      status(code) { statusCode = code; return this; },
      json(payload) { body = payload; return this; }
    };
    await handler(req, res, (err) => { throw err; });
    return { statusCode, body };
  };

  try {
    const badId = await runGet('abc', null);
    assert.equal(badId.statusCode, 400);

    const missing = await runGet('999', null);
    assert.equal(missing.statusCode, 404);

    const ok = await runGet('12', {
      id: 12,
      source_table: 'dan_cu',
      file_name: 'dan_cu_v2.geojson',
      stored_file: tempName,
      so_dong_cu: 100,
      so_dong_moi: 101,
      thieu_maxa: 0,
      ghi_chu: 'Test',
      trang_thai: 'cho_duyet',
      ly_do_tu_choi: null,
      nguoi_gui: 'Biên tập',
      nguoi_duyet: null,
      ngay_tao: new Date().toISOString(),
      ngay_duyet: null
    });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.body.ready, true);
    assert.equal(ok.body.batch.source_table, 'dan_cu');
    assert.equal('stored_file' in ok.body.batch, false);
    assert.equal(ok.body.geojson.features.length, 1);
  } finally {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
  }
});

test('PATCH /api/proposals/points/:id allows bien_tap to accept (dang_xu_ly) or archive tu_choi, and blocks manual da_xu_ly', async () => {
  const passLimiter = (_req, _res, next) => next();
  const runPatch = async (bodyPayload) => {
    const archivedOps = [];
    const client = {
      async query(sql, params) {
        archivedOps.push({ sql, params });
        if (sql.includes('FROM de_xuat_hieu_chinh_diem')) {
          return {
            rows: [{
              id: 9,
              source_table: 'dan_cu',
              object_id: 12,
              loai_thao_tac: 'sua',
              ma_xa: '05431',
              ten_hien_thi: 'Xóm A',
              du_lieu_cu: { tendiadanh: 'Xóm A' },
              du_lieu_moi: { tendiadanh: 'Xóm B' },
              ghi_chu: 'Kiểm tra lại',
              nguoi_gui_id: 10,
              nguoi_gui: 'Cán bộ A',
              ngay_tao: '2026-12-24T01:00:00.000Z'
            }]
          };
        }
        if (sql.includes('INSERT INTO lich_su_de_xuat')) {
          return { rows: [{ id: 101, ngay_luu_tru: '2026-12-24T08:00:00.000Z' }] };
        }
        return { rows: [] };
      },
      release() {}
    };
    const pool = {
      async query(sql, params) {
        if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
        if (sql.includes('UPDATE de_xuat_hieu_chinh_diem')) {
          return {
            rows: [{
              id: Number(params[3]),
              trang_thai: params[0],
              ly_do_tu_choi: params[0] === 'tu_choi' ? params[1] : null,
              nguoi_xu_ly: params[2]
            }]
          };
        }
        return { rows: [] };
      },
      async connect() { return client; }
    };
    const router = createProposalsRouter({ pool, adminWriteLimiter: passLimiter });
    const layer = router.stack.find(
      (l) => l.route && l.route.path === '/api/proposals/points/:id' && l.route.methods.patch
    );
    assert.ok(layer, 'Expected PATCH /api/proposals/points/:id route');
    const handler = layer.route.stack[layer.route.stack.length - 1].handle;
    let statusCode = 200;
    let body = null;
    const req = {
      params: { id: '9' },
      userRole: 'bien_tap',
      authUser: { ho_ten: 'Biên tập A' },
      body: bodyPayload
    };
    const res = {
      status(code) { statusCode = code; return this; },
      json(payload) { body = payload; return this; }
    };
    await handler(req, res, (err) => { throw err; });
    return { statusCode, body, archivedOps };
  };

  const missingReason = await runPatch({ trang_thai: 'tu_choi', ly_do_tu_choi: '   ' });
  assert.equal(missingReason.statusCode, 400);

  const rejected = await runPatch({ trang_thai: 'tu_choi', ly_do_tu_choi: 'Điểm trùng lặp' });
  assert.equal(rejected.statusCode, 200);
  assert.equal(rejected.body.archived, true);
  assert.equal(rejected.body.data.trang_thai, 'tu_choi');
  assert.equal(rejected.body.data.ly_do_tu_choi, 'Điểm trùng lặp');
  assert.ok(rejected.archivedOps.some((op) => op.sql.includes('INSERT INTO lich_su_de_xuat')));
  assert.ok(rejected.archivedOps.some((op) => op.sql.includes('DELETE FROM de_xuat_hieu_chinh_diem')));

  const accepted = await runPatch({ trang_thai: 'dang_xu_ly' });
  assert.equal(accepted.statusCode, 200);
  assert.equal(accepted.body.data.trang_thai, 'dang_xu_ly');
  assert.equal(accepted.body.data.nguoi_xu_ly, 'Biên tập A');

  const manualDone = await runPatch({ trang_thai: 'da_xu_ly' });
  assert.equal(manualDone.statusCode, 400);
});

test('POST /api/admin/import/batches/:id/reject deletes staged GeoJSON file and hides stored_file', async () => {
  const fs = require('fs');
  const path = require('path');
  const stagingDir = path.join(__dirname, '..', 'uploads_staging');
  fs.mkdirSync(stagingDir, { recursive: true });
  const tempName = `unit_reject_${Date.now()}.geojson`;
  const tempPath = path.join(stagingDir, tempName);
  fs.writeFileSync(tempPath, '{"type":"FeatureCollection","features":[]}', 'utf8');

  const passLimiter = (_req, _res, next) => next();
  const pool = {
    async query(sql, params) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      if (sql.includes('UPDATE lo_cap_nhat_geojson')) {
        return {
          rows: [{
            id: Number(params[3]),
            trang_thai: 'tu_choi',
            ly_do_tu_choi: params[0],
            nguoi_duyet: params[2],
            ngay_duyet: '2026-12-24T08:00:00.000Z',
            stored_file: tempName
          }]
        };
      }
      return { rows: [] };
    }
  };
  const router = createAdminImportRouter({ pool, adminWriteLimiter: passLimiter });
  const layer = router.stack.find(
    (l) => l.route && l.route.path === '/api/admin/import/batches/:id/reject' && l.route.methods.post
  );
  assert.ok(layer, 'Expected POST /api/admin/import/batches/:id/reject route');
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  let statusCode = 200;
  let body = null;
  const req = {
    params: { id: '15' },
    userRole: 'quan_ly',
    authUser: { id: 2, ho_ten: 'Quản lý A' },
    body: { ly_do_tu_choi: 'Sai ranh giới xã' }
  };
  const res = {
    status(code) { statusCode = code; return this; },
    json(payload) { body = payload; return this; }
  };
  try {
    await handler(req, res, (err) => { throw err; });
    assert.equal(statusCode, 200);
    assert.equal(body.staging_file_deleted, true);
    assert.equal('stored_file' in body.data, false);
    assert.equal(body.data.ly_do_tu_choi, 'Sai ranh giới xã');
    assert.equal(fs.existsSync(tempPath), false);
  } finally {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
  }
});

test('POST /api/admin/import/batches/:id/approve runs single tx with FOR UPDATE, ST_Force2D, advisory lock, lng/lat and timestamp guard', async () => {
  const fs = require('fs');
  const path = require('path');
  const stagingDir = path.join(__dirname, '..', 'uploads_staging');
  fs.mkdirSync(stagingDir, { recursive: true });
  const tempName = `unit_approve_${Date.now()}.geojson`;
  const tempPath = path.join(stagingDir, tempName);
  fs.writeFileSync(
    tempPath,
    JSON.stringify({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [105.82, 21.59] }, properties: { tendiadanh: 'Xóm Mới', maxa: '05431' } }]
    }),
    'utf8'
  );

  const passLimiter = (_req, _res, next) => next();
  const executed = [];
  const batchCreatedAt = '2026-12-24T08:00:00.000Z';
  const client = {
    async query(sql, params) {
      executed.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (sql.includes('FROM lo_cap_nhat_geojson') && sql.includes('FOR UPDATE')) {
        return { rows: [{ id: 16, source_table: 'dan_cu', stored_file: tempName, trang_thai: 'cho_duyet', ngay_tao: batchCreatedAt }] };
      }
      if (sql.includes('COUNT(*)::int AS cnt')) return { rows: [{ cnt: 1 }] };
      if (sql.includes('SELECT ma_xa FROM xa')) return { rows: [{ ma_xa: '05431' }] };
      if (sql.includes('UPDATE lo_cap_nhat_geojson')) {
        return { rows: [{ nguoi_duyet: 'Quản lý A', ngay_duyet: '2026-12-24T08:05:00.000Z' }] };
      }
      if (sql.includes('INSERT INTO lich_su_de_xuat')) return { rowCount: 3, rows: [] };
      if (sql.includes('DELETE FROM de_xuat_hieu_chinh_diem')) return { rowCount: 3, rows: [] };
      return { rows: [] };
    },
    release() {}
  };
  const pool = {
    async query(sql) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      if (sql.includes('information_schema.columns')) {
        return { rows: [{ column_name: 'tendiadanh', udt_name: 'varchar' }, { column_name: 'maxa', udt_name: 'varchar' }] };
      }
      return { rows: [] };
    },
    async connect() { return client; }
  };

  const router = createAdminImportRouter({ pool, adminWriteLimiter: passLimiter });
  const layer = router.stack.find(
    (l) => l.route && l.route.path === '/api/admin/import/batches/:id/approve' && l.route.methods.post
  );
  assert.ok(layer, 'Expected POST /api/admin/import/batches/:id/approve route');
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  let statusCode = 200;
  let body = null;
  const req = {
    params: { id: '16' },
    userRole: 'quan_ly',
    authUser: { id: 2, ho_ten: 'Quản lý A' }
  };
  const res = {
    status(code) { statusCode = code; return this; },
    json(payload) { body = payload; return this; }
  };
  try {
    await handler(req, res, (err) => { throw err; });
    assert.equal(statusCode, 200);
    assert.equal(body.success, true);
    assert.equal(body.archived_proposals_count, 3);
    assert.equal(body.staging_file_deleted, true);
    assert.equal(fs.existsSync(tempPath), false);
    assert.equal(executed.filter((q) => q.sql === 'BEGIN').length, 1);
    assert.equal(executed.filter((q) => q.sql === 'COMMIT').length, 1);
    assert.ok(executed.some((q) => q.sql.includes('pg_advisory_xact_lock')));
    assert.ok(executed.some((q) => q.sql.includes('ST_Force2D')));
    assert.ok(executed.some((q) => q.sql.includes('ngay_cap_nhat <= $5') && q.sql.includes('ST_PointOnSurface(COALESCE(geom_moi, geom_cu))')));
    assert.ok(executed.some((q) => q.sql.includes('DELETE FROM de_xuat_hieu_chinh_diem') && q.sql.includes('ngay_cap_nhat <= $2') && q.params[1] === batchCreatedAt));
  } finally {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
  }
});

test('buildTransformFrom4326SqlExpr and inspectImport prefer default VN-2000 (EPSG:3405) on tie', async () => {
  assert.equal(DEFAULT_VN2000_CRS, 'EPSG:3405');
  assert.equal(
    buildTransformFrom4326SqlExpr('geom', getCrsByCode('EPSG:4326')),
    'ST_SetSRID(geom, 4326)'
  );
  assert.equal(
    buildTransformFrom4326SqlExpr('geom', getCrsByCode('EPSG:3405')),
    'ST_Transform(ST_SetSRID(geom, 4326), 3405)'
  );
  assert.ok(
    buildTransformFrom4326SqlExpr('geom', getCrsByCode('VN2000_TM3_106_5')).includes('+lon_0=106.5')
  );

  const pool = {
    async query(sql) {
      if (sql.includes('COUNT(*)::int AS cnt FROM "dan_cu"')) return { rows: [{ cnt: 50 }] };
      if (sql.includes('inside_cnt')) return { rows: [{ inside_cnt: 1, total_cnt: 1 }] };
      return { rows: [] };
    }
  };
  const meterGeoJson = {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [586000, 2387000] }, properties: {} }]
  };
  const info = await inspectImport(pool, 'dan_cu', meterGeoJson);
  assert.equal(info.isProjected, true);
  assert.equal(info.crs_candidates[0].code, 'EPSG:3405');
});

test('GET /api/proposals/export defaults to EPSG:3405, supports VN2000_TM3_106_5, and rejects invalid CRS', async () => {
  const passLimiter = (_req, _res, next) => next();
  const captured = [];
  const pool = {
    async query(sql, params) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      captured.push({ sql, params });
      return { rows: [{ geojson: { type: 'FeatureCollection', features: [] } }] };
    }
  };
  const router = createProposalsRouter({ pool, adminWriteLimiter: passLimiter });
  const layer = router.stack.find(
    (l) => l.route && l.route.path === '/api/proposals/export' && l.route.methods.get
  );
  assert.ok(layer, 'Expected GET /api/proposals/export route');
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;

  const runExport = async (query) => {
    let statusCode = 200;
    let body = null;
    const headers = {};
    const req = { query, userRole: 'bien_tap' };
    const res = {
      status(code) { statusCode = code; return this; },
      setHeader(k, v) { headers[k] = v; },
      json(payload) { body = payload; return this; }
    };
    await handler(req, res, (err) => { throw err; });
    return { statusCode, body, headers };
  };

  const bad = await runExport({ kind: 'points', crs: 'EPSG:999999' });
  assert.equal(bad.statusCode, 400);

  const def = await runExport({ kind: 'points' });
  assert.equal(def.statusCode, 200);
  assert.ok(def.headers['Content-Disposition'].includes('VN2000_3405.geojson'));
  const lastDef = captured[captured.length - 1];
  assert.ok(lastDef.sql.includes('ST_Transform(ST_SetSRID(COALESCE(p.geom_moi, p.geom_cu), 4326), 3405)'));
  assert.equal(lastDef.params[0], 'urn:ogc:def:crs:EPSG::3405');

  const tn = await runExport({ kind: 'lines', crs: 'VN2000_TM3_106_5' });
  assert.equal(tn.statusCode, 200);
  assert.ok(tn.headers['Content-Disposition'].includes('VN2000_TN_106_5.geojson'));
  const lastTn = captured[captured.length - 1];
  assert.ok(lastTn.sql.includes('+lon_0=106.5'));
  assert.equal(lastTn.params[0], 'urn:ogc:def:crs:EPSG::9209');
});

test('shpExportService builds valid .shp/.shx/.dbf(UTF-8)/.prj/.cpg ZIP and /api/proposals/export?format=shp serves application/zip', async () => {
  const zlib = require('node:zlib');

  // 1. truncateUtf8Bytes never splits multi-byte Vietnamese UTF-8 characters
  // "Xóm Đ" = 1 + 2 + 1 + 1 + 2 = 7 bytes -> max 6 bytes must stop at "Xóm " without splitting "Đ"
  const trunc = truncateUtf8Bytes('Xóm Định Hóa', 6);
  assert.equal(trunc.length, 6);
  assert.equal(trunc.toString('utf8').trimEnd(), 'Xóm');

  // 2. Point & PolyLine binary headers + DBF + ZIP structure
  const pointFeatures = [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [585000.5, 2387000.25] },
      properties: {
        proposal_id: 11,
        source_table: 'dan_cu',
        object_id: 22,
        loai_thao_tac: 'sua',
        trang_thai: 'dang_xu_ly',
        ma_xa: '05431',
        ten_xa: 'Phường Phan Đình Phùng',
        ten_hien_thi: 'Xóm Khuổi Chán — Định Hóa',
        ghi_chu: 'Dời tọa độ',
        nguoi_gui: 'Cán bộ A',
        ngay_tao: '2026-12-25T05:00:00.000Z',
        du_lieu_cu: { tendiadanh: 'Xóm Cũ', danhtuchung: 'Xóm' },
        du_lieu_moi: { tendiadanh: 'Xóm Khuổi Chán — Định Hóa', danhtuchung: 'Xóm' }
      }
    },
    {
      type: 'Feature',
      geometry: null,
      properties: { proposal_id: 12, source_table: 'dan_cu', loai_thao_tac: 'xoa', trang_thai: 'dang_xu_ly' }
    }
  ];
  const { shp: ptShp, shx: ptShx } = buildShpAndShx(pointFeatures, 'points');
  assert.equal(ptShp.readInt32BE(0), 9994);
  assert.equal(ptShp.readInt32LE(28), 1000);
  assert.equal(ptShp.readInt32LE(32), 1); // Point
  assert.equal(ptShx.length, 100 + 2 * 8);
  assert.equal(ptShx.readInt32BE(100), 50); // first record at word offset 50 (100 bytes)
  assert.equal(ptShx.readInt32BE(104), 10); // 20 bytes = 10 words
  assert.equal(ptShx.readInt32BE(112), 2); // Null Shape = 4 bytes = 2 words

  const lineFeatures = [
    {
      type: 'Feature',
      geometry: {
        type: 'MultiLineString',
        coordinates: [
          [[580000, 2380000], [580500, 2380500]],
          [[581000, 2381000], [581500, 2381500], [582000, 2382000]]
        ]
      },
      properties: { proposal_id: 21, source_table: 'tv_tuyen', loai_thao_tac: 'sua' }
    }
  ];
  const { shp: lnShp } = buildShpAndShx(lineFeatures, 'lines');
  assert.equal(lnShp.readInt32LE(32), 3); // PolyLine
  assert.equal(lnShp.readInt32LE(108 + 36), 2); // numParts = 2
  assert.equal(lnShp.readInt32LE(108 + 40), 5); // numPoints = 5

  const crsTn = getCrsByCode('VN2000_TM3_106_5');
  const zipBuf = buildProposalShapefileZip({
    baseName: 'de_xuat_points_dan_cu',
    kind: 'points',
    features: pointFeatures,
    esriWkt: crsTn.esriWkt
  });
  assert.equal(zipBuf.readUInt32LE(0), 0x04034b50);

  // Parse local file headers inside ZIP and verify 5 files + UTF-8 DBF + PRJ + CPG
  const entries = new Map();
  let pos = 0;
  while (pos + 4 <= zipBuf.length && zipBuf.readUInt32LE(pos) === 0x04034b50) {
    const method = zipBuf.readUInt16LE(pos + 8);
    const compSize = zipBuf.readUInt32LE(pos + 18);
    const nameLen = zipBuf.readUInt16LE(pos + 26);
    const extraLen = zipBuf.readUInt16LE(pos + 28);
    const name = zipBuf.subarray(pos + 30, pos + 30 + nameLen).toString('utf8');
    const dataStart = pos + 30 + nameLen + extraLen;
    const raw = zipBuf.subarray(dataStart, dataStart + compSize);
    entries.set(name, method === 8 ? zlib.inflateRawSync(raw) : raw);
    pos = dataStart + compSize;
  }
  assert.deepEqual([...entries.keys()].sort(), [
    'de_xuat_points_dan_cu.cpg',
    'de_xuat_points_dan_cu.dbf',
    'de_xuat_points_dan_cu.prj',
    'de_xuat_points_dan_cu.shp',
    'de_xuat_points_dan_cu.shx'
  ]);
  assert.equal(entries.get('de_xuat_points_dan_cu.cpg').toString('ascii'), 'UTF-8');
  assert.ok(entries.get('de_xuat_points_dan_cu.prj').toString('ascii').includes('VN_2000_TM_3_106_30'));
  assert.ok(entries.get('de_xuat_points_dan_cu.dbf').toString('utf8').includes('Xóm Khuổi Chán — Định Hóa'));

  // 3. Route test: /api/proposals/export?format=shp and invalid format -> 400
  const passLimiter = (_req, _res, next) => next();
  const pool = {
    async query(sql) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      return { rows: [{ geojson: { type: 'FeatureCollection', features: pointFeatures } }] };
    }
  };
  const router = createProposalsRouter({ pool, adminWriteLimiter: passLimiter });
  const layer = router.stack.find((l) => l.route && l.route.path === '/api/proposals/export' && l.route.methods.get);
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;

  const runExport = async (query) => {
    let statusCode = 200;
    let body = null;
    const headers = {};
    const req = { query, userRole: 'bien_tap' };
    const res = {
      status(code) { statusCode = code; return this; },
      setHeader(k, v) { headers[k] = v; },
      json(payload) { body = payload; return this; },
      send(payload) { body = payload; return this; }
    };
    await handler(req, res, (err) => { throw err; });
    return { statusCode, body, headers };
  };

  const badFmt = await runExport({ kind: 'points', format: 'xlsx' });
  assert.equal(badFmt.statusCode, 400);

  const shpRes = await runExport({ kind: 'points', format: 'shp', crs: 'VN2000_TM3_106_5' });
  assert.equal(shpRes.statusCode, 200);
  assert.equal(shpRes.headers['Content-Type'], 'application/zip');
  assert.ok(shpRes.headers['Content-Disposition'].includes('VN2000_TN_106_5.zip'));
  assert.equal(Buffer.isBuffer(shpRes.body), true);
  assert.equal(shpRes.body.readUInt32LE(0), 0x04034b50);
});

test('single-session auth warns 409 SESSION_ACTIVE, supports force login, logout, and admin kick', async () => {
  const prevSecret = process.env.AUTH_TOKEN_SECRET;
  process.env.AUTH_TOKEN_SECRET = 'unit-test-secret-key';
  try {
    assert.equal(isSessionActive(null, new Date()), false);
    assert.equal(STANDARD_SESSION_IDLE_TTL_MS, 10 * 60 * 1000);
    assert.equal(getSessionTtlMs('bien_tap'), 10 * 60 * 1000);
    assert.equal(isSessionActive('sid-1', new Date(Date.now() - STANDARD_SESSION_IDLE_TTL_MS - 1000)), false);
    assert.equal(isSessionActive('sid-1', new Date()), true);

    const passwordHash = await hashPassword('secret123');
    const signed = signAuthToken({ id: 5, username: 'bientap', vai_tro: 'bien_tap', ho_ten: 'Biên tập' }, 'sid-abc');
    const verified = verifyAuthToken(signed);
    assert.equal(verified.sid, 'sid-abc');

    const passLimiter = (_req, _res, next) => next();
    const rateStub = { check: () => true, record: () => {}, reset: () => {} };

    const makeRes = () => {
      const state = { statusCode: 200, body: null };
      return {
        state,
        status(code) { state.statusCode = code; return this; },
        json(payload) { state.body = payload; return this; }
      };
    };

    const getHandler = (router, method, routePath) => {
      const layer = router.stack.find((l) => l.route && l.route.path === routePath && l.route.methods[method]);
      assert.ok(layer, `Expected ${method.toUpperCase()} ${routePath}`);
      return layer.route.stack[layer.route.stack.length - 1].handle;
    };

    let storedSid = 'other-sid';
    const pool = {
      async query(sql, params) {
        if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
        if (sql.includes('FROM nguoi_dung')) {
          return {
            rows: [{
              id: 5,
              username: 'bientap',
              password_hash: passwordHash,
              ho_ten: 'Biên tập',
              vai_tro: 'bien_tap',
              ma_xa: null,
              trang_thai: 'hoat_dong',
              active_session_id: storedSid,
              session_last_seen: storedSid ? new Date().toISOString() : null
            }]
          };
        }
        if (sql.includes('UPDATE nguoi_dung') && sql.includes('SET active_session_id = $1')) {
          storedSid = params[0];
          return { rows: [{ id: params[1] }] };
        }
        if (sql.includes('SET active_session_id = NULL, session_last_seen = NULL')) {
          storedSid = null;
          return { rows: [{ id: params[0], username: 'bientap' }] };
        }
        return { rows: [] };
      }
    };
    const sessionHub = createSessionHub();
    const router = createAuthRouter({ pool, verifyKeyLimiter: rateStub, adminWriteLimiter: passLimiter, sessionHub });
    const loginHandler = getHandler(router, 'post', '/api/auth/login');

    // 1. Không truyền force khi đang có phiên -> trả 409 SESSION_ACTIVE, không ghi đè phiên cũ
    const resWarn = makeRes();
    await loginHandler({ ip: '127.0.0.1', body: { username: 'bientap', password: 'secret123' } }, resWarn, (e) => { throw e; });
    assert.equal(resWarn.state.statusCode, 409);
    assert.equal(resWarn.state.body.code, 'SESSION_ACTIVE');
    assert.equal(storedSid, 'other-sid');

    // 2. Truyền force: true -> ghi đè phiên mới và cấp token có sid mới
    const resForce = makeRes();
    await loginHandler({ ip: '127.0.0.1', body: { username: 'bientap', password: 'secret123', force: true } }, resForce, (e) => { throw e; });
    assert.equal(resForce.state.statusCode, 200);
    const decoded = verifyAuthToken(resForce.state.body.token);
    assert.ok(decoded && decoded.sid && decoded.sid === storedSid && storedSid !== 'other-sid');

    // 3. Logout xóa active_session_id ngay
    const resLogout = makeRes();
    await getHandler(router, 'post', '/api/auth/logout')(
      { authUser: { id: 5 }, authSessionId: storedSid },
      resLogout,
      (e) => { throw e; }
    );
    assert.equal(resLogout.state.statusCode, 200);
    assert.equal(storedSid, null);

    // 4. Kick từ Admin xóa phiên
    storedSid = 'temp-sid';
    const resKick = makeRes();
    await getHandler(router, 'post', '/api/admin/users/:id/kick')(
      { params: { id: '5' }, userRole: 'quan_tri' },
      resKick,
      (e) => { throw e; }
    );
    assert.equal(resKick.state.statusCode, 200);
    assert.equal(resKick.state.body.data.username, 'bientap');
    assert.equal(storedSid, null);

    // 5. Máy A đang kết nối WebSocket sessionHub nhận ngay sự kiện session_ended khi Máy B force login
    const wsSent = [];
    let wsClosedWith = null;
    storedSid = 'sid-machine-a';
    const wsA = {
      readyState: 1,
      send(chunk) { wsSent.push(JSON.parse(chunk)); },
      close(code, reason) { wsClosedWith = { code, reason }; this.readyState = 3; }
    };
    const entryA = sessionHub.register(5, 'sid-machine-a', wsA);

    const resForceNotify = makeRes();
    await loginHandler(
      { ip: '127.0.0.1', body: { username: 'bientap', password: 'secret123', force: true } },
      resForceNotify,
      (e) => { throw e; }
    );
    assert.equal(resForceNotify.state.statusCode, 200);
    assert.equal(wsClosedWith?.code, 4001);
    assert.ok(wsSent.some((m) => m.event === 'session_ended' && m.code === 'SESSION_REPLACED'));
    sessionHub.unregister(5, entryA);

    // 6. Middleware đánh dấu SESSION_REPLACED cho token cũ của Máy A
    const attachMw = createAttachAuthMiddleware(pool);
    const oldTokenA = signAuthToken({ id: 5, username: 'bientap', vai_tro: 'bien_tap', ho_ten: 'Biên tập' }, 'sid-machine-a');
    const reqOldA = { headers: { authorization: `Bearer ${oldTokenA}` } };
    await attachMw(reqOldA, {}, () => {});
    assert.equal(reqOldA.authUser, undefined);
    assert.equal(reqOldA.authSessionError, 'SESSION_REPLACED');

    // 7. quan_tri & quan_ly: khóa cứng 30 phút, chặn force: true (409 SESSION_LOCKED), quá 30p cho đăng nhập lại
    assert.equal(isStrictSingleSessionRole('quan_tri'), true);
    assert.equal(isStrictSingleSessionRole('quan_ly'), true);
    assert.equal(isStrictSingleSessionRole('bien_tap'), false);
    assert.equal(getSessionTtlMs('quan_tri'), 30 * 60 * 1000);
    assert.equal(STRICT_SESSION_IDLE_TTL_MS, 30 * 60 * 1000);

    let strictLastSeen = new Date().toISOString();
    let strictSid = 'admin-sid-1';
    const strictPool = {
      async query(sql, params) {
        if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
        if (sql.includes('FROM nguoi_dung')) {
          return {
            rows: [{
              id: 1,
              username: 'admin',
              password_hash: passwordHash,
              ho_ten: 'Admin',
              vai_tro: 'quan_tri',
              ma_xa: null,
              trang_thai: 'hoat_dong',
              active_session_id: strictSid,
              session_last_seen: strictLastSeen
            }]
          };
        }
        if (sql.includes('UPDATE nguoi_dung') && sql.includes('SET active_session_id = $1')) {
          strictSid = params[0];
          strictLastSeen = new Date().toISOString();
          return { rows: [{ id: params[1] }] };
        }
        return { rows: [] };
      }
    };
    const strictRouter = createAuthRouter({ pool: strictPool, verifyKeyLimiter: rateStub, adminWriteLimiter: passLimiter });
    const strictLogin = getHandler(strictRouter, 'post', '/api/auth/login');

    const resStrictBlocked = makeRes();
    await strictLogin(
      { ip: '127.0.0.1', body: { username: 'admin', password: 'secret123', force: true } },
      resStrictBlocked,
      (e) => { throw e; }
    );
    assert.equal(resStrictBlocked.state.statusCode, 409);
    assert.equal(resStrictBlocked.state.body.code, 'SESSION_LOCKED');
    assert.equal(strictSid, 'admin-sid-1');

    strictLastSeen = new Date(Date.now() - STRICT_SESSION_IDLE_TTL_MS - 5000).toISOString();
    const resStrictAfter30m = makeRes();
    await strictLogin(
      { ip: '127.0.0.1', body: { username: 'admin', password: 'secret123' } },
      resStrictAfter30m,
      (e) => { throw e; }
    );
    assert.equal(resStrictAfter30m.state.statusCode, 200);
    assert.notEqual(strictSid, 'admin-sid-1');
  } finally {
    if (prevSecret === undefined) delete process.env.AUTH_TOKEN_SECRET;
    else process.env.AUTH_TOKEN_SECRET = prevSecret;
  }
});

test('PATCH /api/admin/users/:id validates ho_ten, blocks self-role-change, revokes session on role change, and syncs nguoi_gui by nguoi_gui_id', async () => {
  const rateStub = { check: () => true, record: () => {}, reset: () => {} };
  const passLimiter = (req, res, next) => next();
  const getHandler = (router, method, routePath) => {
    const layer = router.stack.find((l) => l.route && l.route.path === routePath && l.route.methods[method]);
    assert.ok(layer, `Expected route ${method.toUpperCase()} ${routePath}`);
    return layer.route.stack[layer.route.stack.length - 1].handle;
  };
  const makeRes = () => {
    const state = { statusCode: 200, body: null };
    return {
      state,
      status(code) { state.statusCode = code; return this; },
      json(payload) { state.body = payload; return this; }
    };
  };

  let users = [
    { id: 1, username: 'admin', ho_ten: 'Quản trị', vai_tro: 'quan_tri', ma_xa: null, trang_thai: 'hoat_dong', active_session_id: 'sid-1' },
    { id: 2, username: 'dc1', ho_ten: 'Nguyễn A', vai_tro: 'dia_chinh', ma_xa: null, trang_thai: 'hoat_dong', active_session_id: 'sid-2' },
    { id: 3, username: 'dc2', ho_ten: 'Trùng Tên', vai_tro: 'dia_chinh', ma_xa: null, trang_thai: 'hoat_dong', active_session_id: null },
    { id: 4, username: 'dc3', ho_ten: 'Trùng Tên', vai_tro: 'dia_chinh', ma_xa: null, trang_thai: 'hoat_dong', active_session_id: null }
  ];
  const syncedTables = [];

  const pool = {
    async query(sql, params) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      if (sql.startsWith('SELECT id, ho_ten, vai_tro, trang_thai FROM nguoi_dung WHERE id = $1')) {
        const found = users.find((u) => u.id === Number(params[0]));
        return { rows: found ? [{ id: found.id, ho_ten: found.ho_ten, vai_tro: found.vai_tro, trang_thai: found.trang_thai }] : [] };
      }
      if (sql.includes("WHERE vai_tro = 'quan_tri' AND trang_thai = 'hoat_dong' FOR UPDATE")) {
        return { rows: users.filter((u) => u.vai_tro === 'quan_tri' && u.trang_thai === 'hoat_dong').map((u) => ({ id: u.id })) };
      }
      if (sql.startsWith('UPDATE nguoi_dung SET ')) {
        const targetId = Number(params[params.length - 1]);
        const target = users.find((u) => u.id === targetId);
        if (!target) return { rows: [] };
        const setPart = sql.split('SET ')[1].split(' WHERE ')[0];
        if (setPart.includes('active_session_id = NULL')) target.active_session_id = null;
        for (const m of setPart.matchAll(/(ho_ten|vai_tro|trang_thai)\s*=\s*\$(\d+)/g)) {
          target[m[1]] = params[Number(m[2]) - 1];
        }
        return { rows: [{ ...target, ngay_cap_nhat: new Date().toISOString() }] };
      }
      if (sql.startsWith('UPDATE de_xuat_hieu_chinh_diem SET nguoi_gui = $1 WHERE nguoi_gui_id = $2')) {
        syncedTables.push({ table: 'de_xuat_hieu_chinh_diem', to: params[0], userId: params[1] });
        return { rowCount: 2, rows: [] };
      }
      if (sql.startsWith('UPDATE de_xuat_tuyen SET nguoi_gui = $1 WHERE nguoi_gui_id = $2')) {
        syncedTables.push({ table: 'de_xuat_tuyen', to: params[0], userId: params[1] });
        return { rowCount: 1, rows: [] };
      }
      return { rows: [] };
    }
  };

  const sessionHub = createSessionHub();
  const router = createAuthRouter({ pool, verifyKeyLimiter: rateStub, adminWriteLimiter: passLimiter, sessionHub });
  const patchUser = getHandler(router, 'patch', '/api/admin/users/:id');

  // 1. Họ tên rỗng -> 400
  const resBlank = makeRes();
  await patchUser({ params: { id: '2' }, authUser: { id: 1, vai_tro: 'quan_tri' }, body: { ho_ten: '   ' } }, resBlank, (e) => { throw e; });
  assert.equal(resBlank.state.statusCode, 400);

  // 2. Tự đổi vai trò của chính mình -> 400
  const resSelfRole = makeRes();
  await patchUser({ params: { id: '1' }, authUser: { id: 1, vai_tro: 'quan_tri' }, body: { vai_tro: 'bien_tap' } }, resSelfRole, (e) => { throw e; });
  assert.equal(resSelfRole.state.statusCode, 400);
  assert.equal(users[0].vai_tro, 'quan_tri');

  // 3. Đổi ho_ten + vai_tro người khác -> ngắt phiên + WS session_ended + đồng bộ 2 bảng đề xuất theo nguoi_gui_id
  const wsSent = [];
  let wsClosed = false;
  sessionHub.register(2, 'sid-2', {
    readyState: 1,
    send(c) { wsSent.push(JSON.parse(c)); },
    close() { wsClosed = true; this.readyState = 3; }
  });
  const resOk = makeRes();
  await patchUser({ params: { id: '2' }, authUser: { id: 1, vai_tro: 'quan_tri' }, body: { ho_ten: 'Nguyễn Văn A', vai_tro: 'bien_tap' } }, resOk, (e) => { throw e; });
  assert.equal(resOk.state.statusCode, 200);
  assert.equal(resOk.state.body.data.ho_ten, 'Nguyễn Văn A');
  assert.equal(resOk.state.body.data.vai_tro, 'bien_tap');
  assert.equal(resOk.state.body.session_revoked, true);
  assert.equal(resOk.state.body.synced_proposals, 3);
  assert.equal(users[1].active_session_id, null);
  assert.equal(wsClosed, true);
  assert.ok(wsSent.some((m) => m.code === 'SESSION_REVOKED'));
  assert.deepEqual(syncedTables, [
    { table: 'de_xuat_hieu_chinh_diem', to: 'Nguyễn Văn A', userId: 2 },
    { table: 'de_xuat_tuyen', to: 'Nguyễn Văn A', userId: 2 }
  ]);

  // 4. Đổi ho_ten kể cả khi trùng tên tài khoản khác -> vẫn đồng bộ CHÍNH XÁC theo nguoi_gui_id = 3
  syncedTables.length = 0;
  const resDup = makeRes();
  await patchUser({ params: { id: '3' }, authUser: { id: 1, vai_tro: 'quan_tri' }, body: { ho_ten: 'Tên Mới' } }, resDup, (e) => { throw e; });
  assert.equal(resDup.state.statusCode, 200);
  assert.equal(resDup.state.body.session_revoked, false);
  assert.equal(resDup.state.body.synced_proposals, 3);
  assert.deepEqual(syncedTables, [
    { table: 'de_xuat_hieu_chinh_diem', to: 'Tên Mới', userId: 3 },
    { table: 'de_xuat_tuyen', to: 'Tên Mới', userId: 3 }
  ]);
});

test('DELETE /api/admin/users/:id archives proposals in transaction, blocks self-delete and last admin, and revokes SSE session', async () => {
  const rateStub = { check: () => true, record: () => {}, reset: () => {} };
  const passLimiter = (req, res, next) => next();
  const getHandler = (router, method, routePath) => {
    const layer = router.stack.find((l) => l.route && l.route.path === routePath && l.route.methods[method]);
    assert.ok(layer, `Expected route ${method.toUpperCase()} ${routePath}`);
    return layer.route.stack[layer.route.stack.length - 1].handle;
  };
  const makeRes = () => {
    const state = { statusCode: 200, body: null };
    return {
      state,
      status(code) { state.statusCode = code; return this; },
      json(payload) { state.body = payload; return this; }
    };
  };

  let users = [
    { id: 1, username: 'admin1', vai_tro: 'quan_tri', trang_thai: 'hoat_dong' },
    { id: 2, username: 'dc1', vai_tro: 'dia_chinh', trang_thai: 'hoat_dong' }
  ];
  const txOps = [];
  const execSql = async (sql, params) => {
    txOps.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
    if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
    if (sql.startsWith('SELECT id, username, vai_tro, trang_thai FROM nguoi_dung WHERE id = $1')) {
      const u = users.find((item) => item.id === Number(params[0]));
      return { rows: u ? [u] : [] };
    }
    if (sql.includes("WHERE vai_tro = 'quan_tri' AND trang_thai = 'hoat_dong' FOR UPDATE")) {
      return { rows: users.filter((u) => u.vai_tro === 'quan_tri' && u.trang_thai === 'hoat_dong').map((u) => ({ id: u.id })) };
    }
    if (sql.includes('INSERT INTO lich_su_de_xuat')) {
      const rows = sql.includes('FROM de_xuat_hieu_chinh_diem') ? 2 : 1;
      return { rowCount: rows, rows: [] };
    }
    if (sql.startsWith('DELETE FROM de_xuat_hieu_chinh_diem WHERE nguoi_gui_id = $1')) {
      return { rowCount: Number(params[0]) === 2 ? 2 : 0, rows: [] };
    }
    if (sql.startsWith('DELETE FROM de_xuat_tuyen WHERE nguoi_gui_id = $1')) {
      return { rowCount: Number(params[0]) === 2 ? 1 : 0, rows: [] };
    }
    if (sql.startsWith('DELETE FROM nguoi_dung WHERE id = $1')) {
      const idx = users.findIndex((item) => item.id === Number(params[0]));
      if (idx === -1) return { rows: [] };
      const [removed] = users.splice(idx, 1);
      return { rows: [{ id: removed.id, username: removed.username }] };
    }
    return { rows: [] };
  };
  const pool = {
    query: execSql,
    async connect() {
      return { query: execSql, release() {} };
    }
  };

  const sessionHub = createSessionHub();
  const router = createAuthRouter({ pool, verifyKeyLimiter: rateStub, adminWriteLimiter: passLimiter, sessionHub });
  const deleteUser = getHandler(router, 'delete', '/api/admin/users/:id');

  // 1. ID không hợp lệ -> 400
  const resBad = makeRes();
  await deleteUser({ params: { id: 'abc' }, authUser: { id: 1, vai_tro: 'quan_tri' } }, resBad, (e) => { throw e; });
  assert.equal(resBad.state.statusCode, 400);

  // 2. Tự xóa chính mình -> 400
  const resSelf = makeRes();
  await deleteUser({ params: { id: '1' }, authUser: { id: 1, vai_tro: 'quan_tri' } }, resSelf, (e) => { throw e; });
  assert.equal(resSelf.state.statusCode, 400);

  // 3. Xóa quan_tri cuối cùng (khi gọi qua admin-key id: null) -> 400
  const resLastAdmin = makeRes();
  await deleteUser({ params: { id: '1' }, authUser: { id: null, vai_tro: 'quan_tri' } }, resLastAdmin, (e) => { throw e; });
  assert.equal(resLastAdmin.state.statusCode, 400);

  // 4. Không tồn tại -> 404
  const resMissing = makeRes();
  await deleteUser({ params: { id: '99' }, authUser: { id: 1, vai_tro: 'quan_tri' } }, resMissing, (e) => { throw e; });
  assert.equal(resMissing.state.statusCode, 404);

  // 5. Xóa user thường -> lưu trữ 3 đề xuất trong transaction, giữ da_xu_ly -> da_cap_nhat, mặc định tu_choi cho phần còn lại
  txOps.length = 0;
  const wsSent = [];
  let wsClosed = false;
  sessionHub.register(2, 'sid-2', {
    readyState: 1,
    send(c) { wsSent.push(JSON.parse(c)); },
    close() { wsClosed = true; this.readyState = 3; }
  });
  const resOk = makeRes();
  await deleteUser({ params: { id: '2' }, authUser: { id: 1, ho_ten: 'Admin 1', vai_tro: 'quan_tri' } }, resOk, (e) => { throw e; });
  assert.equal(resOk.state.statusCode, 200);
  assert.equal(resOk.state.body.data.username, 'dc1');
  assert.equal(resOk.state.body.archived_proposals, 3);
  assert.equal(users.length, 1);
  assert.equal(wsClosed, true);
  assert.ok(wsSent.some((m) => m.code === 'SESSION_REVOKED'));
  assert.ok(txOps.some((o) => o.sql === 'BEGIN'));
  assert.ok(txOps.some((o) => o.sql === 'COMMIT'));
  assert.ok(txOps.some((o) => o.sql.includes("CASE WHEN trang_thai = 'da_xu_ly' THEN 'da_cap_nhat' ELSE 'tu_choi' END")));
  assert.ok(txOps.some((o) => o.sql.includes('DELETE FROM de_xuat_hieu_chinh_diem WHERE nguoi_gui_id = $1')));
  assert.ok(txOps.some((o) => o.sql.includes('DELETE FROM de_xuat_tuyen WHERE nguoi_gui_id = $1')));

  // 6. Khi có >= 2 quan_tri thì xóa được 1 quan_tri khác
  users.push({ id: 3, username: 'admin2', vai_tro: 'quan_tri', trang_thai: 'hoat_dong' });
  const resDelAdmin2 = makeRes();
  await deleteUser({ params: { id: '3' }, authUser: { id: 1, vai_tro: 'quan_tri' } }, resDelAdmin2, (e) => { throw e; });
  assert.equal(resDelAdmin2.state.statusCode, 200);
  assert.equal(resDelAdmin2.state.body.data.username, 'admin2');
  assert.equal(users.length, 1);
});

test('createSessionHub tracks online sockets and pushes session_ended excluding new session', () => {
  const hub = createSessionHub();
  const makeSocket = () => {
    const sent = [];
    let closedWith = null;
    return {
      readyState: 1,
      sent,
      get closedWith() { return closedWith; },
      send(data) { sent.push(JSON.parse(data)); },
      close(code, reason) { closedWith = { code, reason }; this.readyState = 3; }
    };
  };

  const wsOld = makeSocket();
  const wsNew = makeSocket();
  const entryOld = hub.register(7, 'sid-old', wsOld);
  hub.register(7, 'sid-new', wsNew);
  assert.equal(hub.hasActiveSocket(7), true);
  assert.equal(hub.hasActiveSocket(99), false);

  const count = hub.notifySessionEnded(7, 'sid-new', 'SESSION_REPLACED', 'Replaced');
  assert.equal(count, 1);
  assert.deepEqual(wsOld.sent, [{ event: 'session_ended', code: 'SESSION_REPLACED', message: 'Replaced' }]);
  assert.equal(wsOld.closedWith.code, 4001);
  assert.equal(wsNew.sent.length, 0);
  assert.equal(hub.hasActiveSocket(7), true);

  hub.unregister(7, entryOld);
  assert.equal(hub.notifySessionEnded(7, null, 'SESSION_REVOKED', 'Revoked'), 1);
  assert.equal(wsNew.closedWith.code, 4001);
  assert.equal(hub.hasActiveSocket(7), false);
});

test('attachSessionWebSocket validates upgrade path/origin and supports first-message auth + session_ended', async () => {
  const { EventEmitter } = require('node:events');
  const http = require('node:http');
  const WebSocket = require('ws');
  const prevSecret = process.env.AUTH_TOKEN_SECRET;
  process.env.AUTH_TOKEN_SECRET = 'ws-test-secret';
  const hub = createSessionHub();
  const pool = {
    async query(sql) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      return {
        rows: [{
          id: 42,
          vai_tro: 'dia_chinh',
          trang_thai: 'hoat_dong',
          active_session_id: 'sid-ws-42',
          session_last_seen: new Date().toISOString()
        }]
      };
    }
  };

  const server = http.createServer();
  const wss = attachSessionWebSocket(server, pool, hub);
  try {
    // 1. Non-/ws/session path returns 404
    const fakeServer = new EventEmitter();
    attachSessionWebSocket(fakeServer, pool, hub);
    const written404 = [];
    let destroyed404 = false;
    fakeServer.emit('upgrade', { url: '/wrong', headers: { host: 'localhost:3001' }, socket: { remoteAddress: '127.0.0.1' } }, {
      write(chunk) { written404.push(chunk); },
      destroy() { destroyed404 = true; }
    }, Buffer.alloc(0));
    assert.equal(destroyed404, true);
    assert.ok(written404[0].includes('404 Not Found'));

    // 2. Disallowed origin returns 403
    const written403 = [];
    let destroyed403 = false;
    fakeServer.emit('upgrade', {
      url: '/ws/session',
      headers: { host: 'localhost:3001', origin: 'https://evil.example' },
      socket: { remoteAddress: '127.0.0.1' }
    }, {
      write(chunk) { written403.push(chunk); },
      destroy() { destroyed403 = true; }
    }, Buffer.alloc(0));
    assert.equal(destroyed403, true);
    assert.ok(written403[0].includes('403 Forbidden'));

    // 3. Real loopback WS auth -> auth_ok -> notifySessionEnded
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const token = signAuthToken({ id: 42, username: 'dc42', vai_tro: 'dia_chinh', ho_ten: 'DC 42' }, 'sid-ws-42');
    assert.equal(wss.options.maxPayload, 4096);

    const events = [];
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/session`, { origin: 'http://localhost:5173' });
      ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', token })));
      ws.on('message', (data) => {
        const msg = JSON.parse(String(data));
        events.push(msg);
        if (msg.event === 'auth_ok') {
          hub.notifySessionEnded(42, null, 'SESSION_REPLACED', 'Kicked');
        }
      });
      ws.on('close', () => resolve());
      ws.on('error', reject);
    });
    assert.deepEqual(events.map((e) => e.event), ['auth_ok', 'session_ended']);
    assert.equal(events[1].code, 'SESSION_REPLACED');
  } finally {
    wss.close();
    server.close();
    if (prevSecret === undefined) delete process.env.AUTH_TOKEN_SECRET;
    else process.env.AUTH_TOKEN_SECRET = prevSecret;
  }
});

test('places, forest, terrain, and system routes enforce strict input validation and admin filtering', async () => {
  const getHandler = (router, method, routePath) => {
    const layer = router.stack.find((l) => l.route && l.route.path === routePath && l.route.methods[method]);
    assert.ok(layer, `Expected ${method.toUpperCase()} ${routePath}`);
    return layer.route.stack[layer.route.stack.length - 1].handle;
  };
  const makeRes = () => {
    const state = { statusCode: 200, body: null };
    return {
      state,
      setHeader() {},
      status(code) { state.statusCode = code; return this; },
      json(payload) { state.body = payload; return this; }
    };
  };

  // 1. places: guest q=%% -> 400, authed limit=2.5 truncated to 2 and escapes %/_
  const capturedPlaces = [];
  const placesPool = {
    async query(sql, params) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      capturedPlaces.push({ sql, params });
      return { rows: [] };
    }
  };
  const placesRouter = createPlacesRouter({ pool: placesPool, searchLimiter: (_req, _res, next) => next() });
  const pointsHandler = getHandler(placesRouter, 'get', '/api/places/points');

  const resWild = makeRes();
  await pointsHandler({ query: { q: '%%' } }, resWild, (e) => { throw e; });
  assert.equal(resWild.state.statusCode, 400);

  const resLimit = makeRes();
  await pointsHandler({ query: { q: 'a_b%c', limit: '2.5' }, authUser: { id: 1, vai_tro: 'dia_chinh' } }, resLimit, (e) => { throw e; });
  assert.equal(resLimit.state.statusCode, 200);
  const lastPlaceQ = capturedPlaces[capturedPlaces.length - 1];
  assert.equal(lastPlaceQ.params[0], '%a\\_b\\%c%');
  assert.equal(lastPlaceQ.params[1], 2);
  assert.ok(lastPlaceQ.sql.includes("ESCAPE '\\'"));
  assert.ok(lastPlaceQ.sql.includes('WITH top_rows AS'));

  // 2. forest: float year -> 400
  const forestRouter = createForestRouter({ pool: placesPool });
  const forestHandler = getHandler(forestRouter, 'get', '/api/forest/stats');
  const resFloatYear = makeRes();
  await forestHandler({ query: { from: '2019.5', to: '2025' } }, resFloatYear, (e) => { throw e; });
  assert.equal(resFloatYear.state.statusCode, 400);

  // 3. terrain: empty lng/lat -> 400; profile validation & terrain stats pending/ready
  const terrainRouter = createTerrainRouter({ pool: placesPool });
  const elevHandler = getHandler(terrainRouter, 'get', '/api/terrain/elevation');
  const resEmptyCoord = makeRes();
  await elevHandler({ query: { lng: '', lat: '' } }, resEmptyCoord, (e) => { throw e; });
  assert.equal(resEmptyCoord.state.statusCode, 400);

  const profileHandler = getHandler(terrainRouter, 'post', '/api/terrain/profile');
  const resBadProfile = makeRes();
  await profileHandler({ body: { coordinates: [[999, 21.6], [105.8, 21.6]] } }, resBadProfile, (e) => { throw e; });
  assert.equal(resBadProfile.state.statusCode, 400);

  const resGoodProfile = makeRes();
  await profileHandler({ body: { coordinates: [[105.8, 21.6], [105.83, 21.62]], samples: 15 } }, resGoodProfile, (e) => { throw e; });
  assert.equal(resGoodProfile.state.statusCode, 200);
  assert.equal(resGoodProfile.state.body.ready, true);
  assert.equal(resGoodProfile.state.body.samples.length, 15);
  assert.equal('forest_summary' in resGoodProfile.state.body, false);

  const resBadForestRange = makeRes();
  await profileHandler({ body: { coordinates: [[105.8, 21.6], [105.83, 21.62]], from: 2025, to: 2017 } }, resBadForestRange, (e) => { throw e; });
  assert.equal(resBadForestRange.state.statusCode, 400);

  const resForestProfile = makeRes();
  await profileHandler({ body: { coordinates: [[105.75, 21.65], [105.82, 21.59]], samples: 20, from: 2017, to: 2025 } }, resForestProfile, (e) => { throw e; });
  assert.equal(resForestProfile.state.statusCode, 200);
  assert.equal(resForestProfile.state.body.ready, true);
  assert.ok(resForestProfile.state.body.forest_summary);
  assert.equal(resForestProfile.state.body.forest_summary.from, 2017);
  assert.equal(resForestProfile.state.body.forest_summary.to, 2025);
  const sumPct = resForestProfile.state.body.forest_summary.stable_pct
    + resForestProfile.state.body.forest_summary.loss_pct
    + resForestProfile.state.body.forest_summary.gain_pct
    + resForestProfile.state.body.forest_summary.none_pct;
  assert.ok(sumPct >= 99.5 && sumPct <= 100.5);

  const terrainStatsPendingPool = {
    async query(sql) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: false }] };
      return { rows: [] };
    }
  };
  const terrainStatsRouterPending = createTerrainRouter({ pool: terrainStatsPendingPool });
  const statsPendingHandler = getHandler(terrainStatsRouterPending, 'get', '/api/terrain/stats');
  const resStatsPending = makeRes();
  await statsPendingHandler({ query: {} }, resStatsPending, (e) => { throw e; });
  assert.equal(resStatsPending.state.statusCode, 200);
  assert.equal(resStatsPending.state.body.ready, false);
  assert.equal(resStatsPending.state.body.pending_table, 'dia_hinh');

  const terrainStatsReadyPool = {
    async query(sql, params) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      assert.deepEqual(params, ['05431']);
      return { rows: [{ ma_xa: '05431', ten_xa: 'Xã Test', do_cao_min: 20, do_cao_max: 450, do_cao_tb: 120, do_doc_tb: 11.5 }] };
    }
  };
  const terrainStatsRouterReady = createTerrainRouter({ pool: terrainStatsReadyPool });
  const statsReadyHandler = getHandler(terrainStatsRouterReady, 'get', '/api/terrain/stats');
  const resStatsReady = makeRes();
  await statsReadyHandler({ query: { ma_xa: '05431' } }, resStatsReady, (e) => { throw e; });
  assert.equal(resStatsReady.state.statusCode, 200);
  assert.equal(resStatsReady.state.body.ready, true);
  assert.equal(resStatsReady.state.body.data.length, 1);

  // 4. system/data-status: guest omits database and internal tables; admin includes them
  const sysPool = {
    async query(sql) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      return { rows: [{ cnt: 5 }] };
    }
  };
  const sysRouter = createSystemRouter({ pool: sysPool });
  const statusHandler = getHandler(sysRouter, 'get', '/api/system/data-status');

  const resGuest = makeRes();
  await statusHandler({}, resGuest, (e) => { throw e; });
  assert.equal('database' in resGuest.state.body, false);
  assert.equal('nguoi_dung' in resGuest.state.body.tables, false);
  assert.equal('lich_su_de_xuat' in resGuest.state.body.tables, false);
  assert.equal(resGuest.state.body.tables.xa.count, 5);

  const resAdmin = makeRes();
  await statusHandler({ authUser: { vai_tro: 'quan_tri' } }, resAdmin, (e) => { throw e; });
  assert.equal('database' in resAdmin.state.body, true);
  assert.equal('nguoi_dung' in resAdmin.state.body.tables, true);
  assert.equal('lich_su_de_xuat' in resAdmin.state.body.tables, true);
});

test('applyGeoJsonImport chunks inserts (500/chunk), applies ST_Force2D, and runs single bulk maxa UPDATE', async () => {
  const executed = [];
  const client = {
    async query(sql, params) {
      const flat = sql.replace(/\s+/g, ' ').trim();
      executed.push({ sql: flat, params });
      if (flat.includes('COUNT(*)::int AS cnt')) return { rows: [{ cnt: 0 }] };
      if (flat.includes('SELECT ma_xa FROM xa')) return { rows: [{ ma_xa: '05431' }] };
      if (flat.includes('UPDATE "dan_cu" t SET maxa = s.ma_xa')) return { rowCount: 5, rows: [] };
      return { rows: [] };
    },
    release() {}
  };
  const pool = {
    async query(sql) {
      if (sql.includes('information_schema.columns')) {
        return { rows: [{ column_name: 'tendiadanh', udt_name: 'varchar' }, { column_name: 'maxa', udt_name: 'varchar' }] };
      }
      return { rows: [] };
    },
    async connect() { return client; }
  };

  const features = Array.from({ length: 505 }, (_, i) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [105.82, 21.59, 100] },
    properties: { tendiadanh: `Điểm ${i}`, maxa: i < 500 ? '05431' : '' }
  }));
  const res = await applyGeoJsonImport(pool, 'dan_cu', { type: 'FeatureCollection', features });
  assert.equal(res.inserted_count, 505);
  assert.equal(res.auto_filled_maxa, 5);
  const inserts = executed.filter((q) => q.sql.startsWith('INSERT INTO "dan_cu"'));
  assert.equal(inserts.length, 2);
  assert.ok(inserts[0].sql.includes('ST_Force2D'));
  assert.equal(executed.filter((q) => q.sql.includes('UPDATE "dan_cu" t SET maxa = s.ma_xa')).length, 1);
});

test('bearingToDirection and formatNearestSummary format Vietnamese field labels cleanly', () => {
  assert.equal(bearingToDirection(0), 'Bắc');
  assert.equal(bearingToDirection(45), 'Đông Bắc');
  assert.equal(bearingToDirection(90), 'Đông');
  assert.equal(bearingToDirection(225), 'Tây Nam');
  assert.equal(bearingToDirection(359), 'Bắc');
  assert.equal(bearingToDirection(null), null);

  assert.equal(formatNearestSummary(null), null);
  assert.equal(
    formatNearestSummary({
      settlement: { name: 'xóm Tân Sơn', distance_m: 340, direction: 'Đông Bắc' },
      waterway: { name: 'suối Đá', distance_m: 180, direction: 'Tây' },
      road: { name: 'Quốc lộ 37', distance_m: 1620, direction: 'Nam' },
      mountain: null
    }),
    'Cách xóm Tân Sơn ~340 m (Đông Bắc) · suối Đá ~180 m · Quốc lộ 37 ~1,6 km'
  );
  assert.equal(
    formatNearestSummary({
      settlement: { name: 'thôn A', distance_m: 1200, direction: 'Bắc' },
      waterway: { name: 'suối Bản Slấng', distance_m: 0, direction: null }
    }),
    'Cách thôn A ~1,2 km (Bắc) · suối Bản Slấng (tiếp giáp)'
  );
});

test('computeDistanceBins computes exact Euclidean distance bins and handles empty rows', () => {
  const w = 10;
  const h = 10;
  const seed = new Uint8Array(w * h);
  seed[0] = 1; // (0,0)
  const cosLat = new Float64Array(h).fill(1);
  // Mỗi pixel = 100 m; ngưỡng [250, 500, 1000]
  const bins = computeDistanceBins(w, h, seed, 100, cosLat, [250, 500, 1000]);
  assert.equal(bins[0], 0); // 0 m < 250
  assert.equal(bins[2], 0); // 200 m < 250
  assert.equal(bins[3], 1); // 300 m in [250, 500)
  assert.equal(bins[3 * w + 4], 2); // 500 m (3-4-5 triangle) -> bin 2 ([500, 1000))
  assert.equal(bins[9 * w + 9], 3); // ~1272.8 m >= 1000

  const emptyBins = computeDistanceBins(w, h, new Uint8Array(w * h), 100, cosLat, [250, 500, 1000]);
  assert.equal(emptyBins[0], 3);
  assert.equal(emptyBins[w * h - 1], 3);
});

test('getForestAnalytics returns pending when table missing and aggregates rows accurately', async () => {
  const missingRes = await getForestAnalytics({
    async query() { return { rows: [{ exists: false }] }; }
  });
  assert.equal(missingRes.ready, false);

  const mockMatrix = Array.from({ length: 7 }, () => new Array(5).fill(0));
  mockMatrix[4][3] = 10; // >=500m & 25-35° (Rất cao)
  mockMatrix[1][3] = 5;  // 50-150m & 25-35° (Cao)
  const mockPool = {
    async query(sql) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      return {
        rows: [
          {
            ma_xa: '01',
            ten_xa: 'Xã A',
            dt_mat_rong_ha: 20,
            dt_tang_rong_ha: 8,
            dt_uu_tien_rat_cao_ha: 10,
            dt_uu_tien_cao_ha: 5,
            ma_tran_doc_cao: mockMatrix,
            phan_bo_kc_duong: { '<500m': 8, '500m-1km': 4, '1-2km': 4, '2-5km': 2, '>5km': 2 },
            phan_bo_kc_dan_cu: { '<250m': 2, '250-500m': 6, '500m-1km': 8, '1-2km': 2, '>2km': 2 }
          }
        ]
      };
    }
  };
  const agg = await getForestAnalytics(mockPool, { fromYear: 2017, toYear: 2025 });
  assert.equal(agg.ready, true);
  assert.equal(agg.summary.loss_ha, 20);
  assert.equal(agg.summary.priority_very_high_ha, 10);
  assert.equal(agg.summary.priority_high_ha, 5);
  assert.equal(agg.summary.priority_total_ha, 15);
  assert.equal(agg.summary.steep_ge25_ha, 15);
  assert.equal(agg.summary.elev_ge500_ha, 10);
  assert.equal(agg.top_priority_communes.length, 1);
  assert.equal(agg.distance.road_bins[0].ha, 8);
  assert.equal(agg.distance.settlement_bins[2].pct, 40);
});

test('GET /api/forest/analytics validates from < to and rejects invalid ranges', async () => {
  const router = createForestRouter({
    pool: { async query() { return { rows: [{ exists: false }] }; } }
  });
  const layer = router.stack.find((l) => l.route && l.route.path === '/api/forest/analytics');
  assert.ok(layer);
  const handler = layer.route.stack[0].handle;

  const makeRes = () => {
    const state = { status: 200, body: null };
    return {
      state,
      status(c) { state.status = c; return this; },
      json(b) { state.body = b; return this; }
    };
  };

  const resBad = makeRes();
  await handler({ query: { from: '2025', to: '2025' } }, resBad, (e) => { throw e; });
  assert.equal(resBad.state.status, 400);

  const resPending = makeRes();
  await handler({ query: { from: '2018', to: '2024' } }, resPending, (e) => { throw e; });
  assert.equal(resPending.state.status, 200);
  assert.equal(resPending.state.body.ready, false);
});

test('getForestHotspots and GET /api/forest/hotspots support loss/gain, validate kind, and deduplicate spatially', async () => {
  const missing = await getForestHotspots({
    async query() { return { rows: [{ exists: false }] }; }
  });
  assert.equal(missing.ready, false);

  const mockPool = {
    async query(sql, params) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      assert.equal(params[0], 2017);
      assert.equal(params[1], 2025);
      assert.equal(params[2], 'gain');
      return {
        rows: [
          {
            id: 42,
            from: 2017,
            to: 2025,
            kind: 'gain',
            ma_xa: '01864',
            ten_xa: 'Xã Trung Hội',
            lng: 105.636,
            lat: 21.87,
            area_ha: 82.51,
            steep_pct: 5.2,
            high_elev_pct: 0,
            dominant_elev_band: '50–150 m',
            dominant_slope_band: '5–15°'
          }
        ]
      };
    }
  };
  const res = await getForestHotspots(mockPool, { fromYear: 2017, toYear: 2025, kind: 'gain', limit: 5 });
  assert.equal(res.ready, true);
  assert.equal(res.kind, 'gain');
  assert.equal(res.data.length, 1);
  assert.equal(res.data[0].rank, 1);
  assert.equal(res.data[0].area_ha, 82.51);

  // Khử trùng lặp không gian: 2 điểm cách < 1500 m ở cấp tỉnh bị tách sau điểm thứ 3 ở xa
  const dedupPool = {
    async query(sql) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      return {
        rows: [
          { id: 1, kind: 'loss', lng: 105.58, lat: 22.65, area_ha: 50 },
          { id: 2, kind: 'loss', lng: 105.582, lat: 22.652, area_ha: 40 },
          { id: 3, kind: 'loss', lng: 105.62, lat: 22.68, area_ha: 30 }
        ]
      };
    }
  };
  const dedupRes = await getForestHotspots(dedupPool, { fromYear: 2017, toYear: 2025, kind: 'loss', limit: 2 });
  assert.deepEqual(dedupRes.data.map((d) => d.id), [1, 3]);

  const router = createForestRouter({
    pool: { async query() { return { rows: [{ exists: false }] }; } }
  });
  const layer = router.stack.find((l) => l.route && l.route.path === '/api/forest/hotspots');
  assert.ok(layer);
  const handler = layer.route.stack[0].handle;
  const makeRes = () => {
    const state = { status: 200, body: null };
    return {
      state,
      status(c) { state.status = c; return this; },
      json(b) { state.body = b; return this; }
    };
  };
  const badRange = makeRes();
  await handler({ query: { from: '2024', to: '2024' } }, badRange, (e) => { throw e; });
  assert.equal(badRange.state.status, 400);

  const badKind = makeRes();
  await handler({ query: { from: '2017', to: '2025', kind: 'priority' } }, badKind, (e) => { throw e; });
  assert.equal(badKind.state.status, 400);
});

test('findPlacesInBuffer and GET /api/forest/buffer-places validate radius, use bbox+ST_DWithin+tendiadanh, and aggregate totals', async () => {
  const captured = [];
  const mockPool = {
    async query(sql, params) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      captured.push({ sql, params });
      if (sql.includes('FROM "dan_cu"')) {
        return {
          rows: [
            {
              id: 11,
              name: 'thôn A',
              distance_m: 420,
              lng: 105.78,
              lat: 21.44,
              geometry: { type: 'Point', coordinates: [105.78, 21.44] },
              total_count: 2
            }
          ]
        };
      }
      if (sql.includes('FROM "tv_tuyen"')) {
        return {
          rows: [
            {
              id: 21,
              name: 'suối B',
              distance_m: 850,
              lng: 105.775,
              lat: 21.442,
              geometry: { type: 'MultiLineString', coordinates: [[[105.77, 21.44], [105.78, 21.445]]] },
              total_count: 1
            }
          ]
        };
      }
      return { rows: [] };
    }
  };

  const out = await findPlacesInBuffer(mockPool, 105.778, 21.44, 5000);
  assert.equal(out.ready, true);
  assert.equal(out.radius_m, 5000);
  assert.equal(out.total, 3);
  assert.equal(out.groups.dan_cu.total, 2);
  assert.equal(out.groups.dan_cu.items[0].name, 'thôn A');
  assert.equal(out.groups.tv_tuyen.items[0].source_table, 'tv_tuyen');
  assert.equal(captured.length, 7);
  for (const q of captured) {
    assert.ok(q.sql.includes('ST_MakeEnvelope'));
    assert.ok(q.sql.includes('ST_DWithin'));
    assert.ok(q.sql.includes('tendiadanh'));
    assert.ok(!q.sql.includes('tt_diadanh'));
  }

  const badOut = await findPlacesInBuffer(mockPool, 105.778, 21.44, 25000);
  assert.equal(badOut.ready, false);

  const router = createForestRouter({ pool: mockPool });
  const layer = router.stack.find((l) => l.route && l.route.path === '/api/forest/buffer-places');
  assert.ok(layer);
  const handler = layer.route.stack[0].handle;
  const makeRes = () => {
    const state = { status: 200, body: null };
    return {
      state,
      status(c) { state.status = c; return this; },
      json(b) { state.body = b; return this; }
    };
  };

  for (const query of [
    { lng: '105.778', lat: '21.44', radius_m: '0' },
    { lng: '105.778', lat: '21.44', radius_m: '10001' },
    { lng: '', lat: '21.44', radius_m: '1000' }
  ]) {
    const r = makeRes();
    await handler({ query }, r, (e) => { throw e; });
    assert.equal(r.state.status, 400);
  }

  const okRes = makeRes();
  await handler({ query: { lng: '105.778', lat: '21.44', radius_m: '5000' } }, okRes, (e) => { throw e; });
  assert.equal(okRes.state.status, 200);
  assert.equal(okRes.state.body.ready, true);
  assert.equal(okRes.state.body.total, 3);
});

test('POST /api/auth/change-password validates current password, updates hash, and preserves session', async () => {
  const initialHash = await hashPassword('oldSecret1');
  let storedHash = initialHash;
  let clearedSession = false;

  const pool = {
    async query(sql, params) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      if (sql.includes('SELECT id, password_hash, trang_thai')) {
        return { rows: [{ id: 7, password_hash: storedHash, trang_thai: 'hoat_dong' }] };
      }
      if (sql.includes('UPDATE nguoi_dung SET password_hash')) {
        if (sql.includes('active_session_id')) clearedSession = true;
        storedHash = params[0];
        return { rowCount: 1, rows: [] };
      }
      return { rows: [] };
    }
  };

  const rateStub = { check: () => true, record: () => {}, reset: () => {} };
  const passLimiter = (req, res, next) => next();
  const router = createAuthRouter({ pool, verifyKeyLimiter: rateStub, adminWriteLimiter: passLimiter, sessionHub: null });
  const layer = router.stack.find((l) => l.route && l.route.path === '/api/auth/change-password' && l.route.methods.post);
  assert.ok(layer);
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;

  const makeRes = () => {
    const state = { status: 200, body: null };
    return {
      state,
      status(c) { state.status = c; return this; },
      json(b) { state.body = b; return this; }
    };
  };

  // 1. Chưa đăng nhập -> 401
  const r401 = makeRes();
  await handler({ ip: '127.0.0.1', body: { current_password: 'oldSecret1', new_password: 'newSecret2' } }, r401, (e) => { throw e; });
  assert.equal(r401.state.status, 401);

  // 2. Mật khẩu mới quá ngắn -> 400
  const rShort = makeRes();
  await handler({ ip: '127.0.0.1', authUser: { id: 7 }, body: { current_password: 'oldSecret1', new_password: '123' } }, rShort, (e) => { throw e; });
  assert.equal(rShort.state.status, 400);

  // 3. Trùng mật khẩu cũ -> 400
  const rSame = makeRes();
  await handler({ ip: '127.0.0.1', authUser: { id: 7 }, body: { current_password: 'oldSecret1', new_password: 'oldSecret1' } }, rSame, (e) => { throw e; });
  assert.equal(rSame.state.status, 400);

  // 4. Sai mật khẩu hiện tại -> 400
  const rWrong = makeRes();
  await handler({ ip: '127.0.0.1', authUser: { id: 7 }, body: { current_password: 'wrongPass', new_password: 'newSecret2' } }, rWrong, (e) => { throw e; });
  assert.equal(rWrong.state.status, 400);

  // 5. Đổi thành công -> 200, hash mới khớp, không ngắt phiên hiện tại
  const rOk = makeRes();
  await handler({ ip: '127.0.0.1', authUser: { id: 7 }, body: { current_password: 'oldSecret1', new_password: 'newSecret2' } }, rOk, (e) => { throw e; });
  assert.equal(rOk.state.status, 200);
  assert.equal(rOk.state.body.success, true);
  assert.equal(clearedSession, false);
  assert.equal(await verifyPassword('newSecret2', storedHash), true);
  assert.equal(await verifyPassword('oldSecret1', storedHash), false);
});

test('POST /api/auth/login locks out after 5 wrong attempts per username without affecting other users on same IP', async () => {
  const prevSecret = process.env.AUTH_TOKEN_SECRET;
  process.env.AUTH_TOKEN_SECRET = 'test_secret_lockout_per_user';
  try {
    const { hashPassword } = require('../utils/authToken');
    const { createAuthRouter } = require('../routes/auth');
    const hashA = await hashPassword('passA123');
    const hashB = await hashPassword('passB123');
    const users = {
      user_a: { id: 1, username: 'user_a', password_hash: hashA, ho_ten: 'User A', vai_tro: 'dia_chinh', ma_xa: null, trang_thai: 'hoat_dong', active_session_id: null, session_last_seen: null },
      user_b: { id: 2, username: 'user_b', password_hash: hashB, ho_ten: 'User B', vai_tro: 'dia_chinh', ma_xa: null, trang_thai: 'hoat_dong', active_session_id: null, session_last_seen: null }
    };
    const pool = {
      async query(sql, params) {
        if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
        if (sql.includes('SELECT id, username, password_hash')) {
          const u = users[params[0]];
          return { rows: u ? [u] : [] };
        }
        if (sql.includes('UPDATE nguoi_dung')) {
          return { rows: [{ id: params[1] }] };
        }
        return { rows: [] };
      }
    };
    const verifyKeyLimiter = createRateLimiter({ name: 'verify-key-test', windowMs: 5 * 60 * 1000, maxAttempts: 5 });
    const router = createAuthRouter({ pool, verifyKeyLimiter, adminWriteLimiter: (req, res, next) => next() });
    const layer = router.stack.find((l) => l.route && l.route.path === '/api/auth/login' && l.route.methods.post);
    const handler = layer.route.stack[layer.route.stack.length - 1].handle;
    const makeRes = () => {
      const state = { status: 200, body: null };
      return { state, status(c) { state.status = c; return this; }, json(b) { state.body = b; return this; } };
    };

    for (let i = 0; i < 5; i += 1) {
      const r = makeRes();
      await handler({ ip: '10.0.0.5', body: { username: 'user_a', password: 'wrong' } }, r, (e) => { throw e; });
      assert.equal(r.state.status, 401);
    }

    // Lần 6 của user_a (kể cả đúng mật khẩu) phải bị 429
    const rLocked = makeRes();
    await handler({ ip: '10.0.0.5', body: { username: 'user_a', password: 'passA123' } }, rLocked, (e) => { throw e; });
    assert.equal(rLocked.state.status, 429);

    // user_b trên cùng IP vẫn đăng nhập bình thường
    const rOther = makeRes();
    await handler({ ip: '10.0.0.5', body: { username: 'user_b', password: 'passB123' } }, rOther, (e) => { throw e; });
    assert.equal(rOther.state.status, 200);
    assert.equal(rOther.state.body.success, true);
  } finally {
    if (prevSecret === undefined) delete process.env.AUTH_TOKEN_SECRET;
    else process.env.AUTH_TOKEN_SECRET = prevSecret;
  }
});
