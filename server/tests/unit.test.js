const test = require('node:test');
const assert = require('node:assert/strict');

const {
  isAllowedOrigin,
  isValidAdminKey,
  getClientIp,
  createRateLimiter
} = require('../middlewares/security');

const {
  USER_ROLES,
  DEFAULT_ROLE,
  resolveUserRole,
  createAttachAuthMiddleware,
  requireRole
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
const {
  DEFAULT_VN2000_CRS,
  getCrsByCode,
  buildTransformFrom4326SqlExpr,
  detectGeoJsonCrs,
  inspectImport
} = require('../services/geoImportService');
const { createProposalsRouter, sanitizeAttributes } = require('../routes/proposals');
const { createAdminImportRouter } = require('../routes/adminImport');
const { createServerMonitor } = require('../middlewares/monitor');
const { getElevationAt, getElevationProfile, classifySlope, classifyAspect } = require('../services/terrainService');
const { EMPTY_PNG, renderForestRangeTile, renderTerrainClassTile, inspectForestPatch } = require('../services/forestTileService');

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

test('isValidAdminKey validates strictly against process.env.ADMIN_SECRET_KEY', () => {
  const prevKey = process.env.ADMIN_SECRET_KEY;
  try {
    delete process.env.ADMIN_SECRET_KEY;
    assert.equal(isValidAdminKey('any_key'), false);

    process.env.ADMIN_SECRET_KEY = 'secret_test_key';
    assert.equal(isValidAdminKey('secret_test_key'), true);
    assert.equal(isValidAdminKey(' secret_test_key '), true);
    assert.equal(isValidAdminKey('wrong_key'), false);
    assert.equal(isValidAdminKey(''), false);
  } finally {
    if (prevKey !== undefined) {
      process.env.ADMIN_SECRET_KEY = prevKey;
    } else {
      delete process.env.ADMIN_SECRET_KEY;
    }
  }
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

test('resolveUserRole defaults to giao_vien and recognizes 6 planned roles', () => {
  assert.equal(USER_ROLES.length, 6);
  assert.equal(USER_ROLES.includes('bien_tap'), true);
  assert.equal(USER_ROLES.includes('quan_ly'), true);
  assert.equal(resolveUserRole({ headers: {} }), DEFAULT_ROLE);
  assert.equal(resolveUserRole({ headers: { 'x-user-role': 'unknown' } }), DEFAULT_ROLE);
  assert.equal(resolveUserRole({ headers: { 'x-user-role': 'DIA_CHINH' } }), 'dia_chinh');
  assert.equal(resolveUserRole({ headers: { 'x-user-role': 'bien_tap' } }), 'bien_tap');
});

test('authToken hashes passwords with scrypt and signs/verifies HMAC tokens', () => {
  const prev = process.env.ADMIN_SECRET_KEY;
  process.env.ADMIN_SECRET_KEY = 'unit_test_secret_value';
  try {
    const hash = hashPassword('MyPass123');
    assert.equal(verifyPassword('MyPass123', hash), true);
    assert.equal(verifyPassword('WrongPass', hash), false);

    const token = signAuthToken({ id: 7, username: 'diachinh', vai_tro: 'dia_chinh', ho_ten: 'Test User' });
    const decoded = verifyAuthToken(token);
    assert.equal(decoded.sub, 7);
    assert.equal(decoded.role, 'dia_chinh');
    assert.equal(verifyAuthToken(`${token}x`), null);
  } finally {
    if (prev !== undefined) process.env.ADMIN_SECRET_KEY = prev;
    else delete process.env.ADMIN_SECRET_KEY;
  }
});

test('requireRole blocks unauthorized roles and passes authorized roles', () => {
  let nextCalled = false;
  let statusCode = null;
  let payload = null;
  const mockRes = {
    status(code) {
      statusCode = code;
      return { json(body) { payload = body; } };
    }
  };

  requireRole(['dia_chinh'])({ headers: { 'x-user-role': 'giao_vien' } }, mockRes, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(statusCode, 403);
  assert.equal(typeof payload.error, 'string');

  nextCalled = false;
  requireRole(['dia_chinh'])({ headers: { 'x-user-role': 'dia_chinh' } }, mockRes, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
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

  const prof = await getElevationProfile([[105.8, 21.6], [105.85, 21.65]]);
  assert.equal(prof.ready, false);
  assert.equal(prof.points_count, 2);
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

test('inspectForestPatch returns valid connected-component area and geometry or found=false', () => {
  const miss = inspectForestPatch(0, 0, 2017, 2025, 'all');
  assert.equal(miss.found, false);

  const same = inspectForestPatch(105.848, 21.594, 2025, 2025, 'all');
  assert.equal(same.found, false);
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
      authUser: { ho_ten: 'Cán bộ A' },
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
    nguoi_gui: 'Cán bộ A',
    ghi_chu: 'Cũ',
    du_lieu_cu: { tendiadanh: 'Điểm cũ' },
    du_lieu_moi: { tendiadanh: 'Điểm nháp' },
    geom_moi_text: '{"type":"Point","coordinates":[105.81,21.58]}'
  };

  const locked = await runPut({ ...baseRow, trang_thai: 'dang_xu_ly' });
  assert.equal(locked.statusCode, 409);

  const forbidden = await runPut({ ...baseRow, nguoi_gui: 'Cán bộ B' });
  assert.equal(forbidden.statusCode, 403);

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

test('POST /api/admin/import/batches/:id/approve updates DB, auto-archives accepted proposals, and deletes staging file', async () => {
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
  const executedSql = [];
  const client = {
    async query(sql) {
      executedSql.push(sql);
      if (sql.includes('COUNT(*)::int AS cnt')) return { rows: [{ cnt: 1 }] };
      if (sql.includes('SELECT ma_xa FROM xa')) return { rows: [{ ma_xa: '05431' }] };
      if (sql.includes('INSERT INTO lich_su_de_xuat')) return { rowCount: 3, rows: [] };
      if (sql.includes('DELETE FROM de_xuat_hieu_chinh_diem')) return { rowCount: 3, rows: [] };
      return { rows: [] };
    },
    release() {}
  };
  const pool = {
    async query(sql) {
      if (sql.includes('to_regclass')) return { rows: [{ exists: true }] };
      if (sql.includes('FROM lo_cap_nhat_geojson')) {
        return { rows: [{ id: 16, source_table: 'dan_cu', stored_file: tempName, trang_thai: 'cho_duyet' }] };
      }
      if (sql.includes('information_schema.columns')) {
        return { rows: [{ column_name: 'tendiadanh', udt_name: 'varchar' }, { column_name: 'maxa', udt_name: 'varchar' }] };
      }
      if (sql.includes('UPDATE lo_cap_nhat_geojson')) {
        return { rows: [{ nguoi_duyet: 'Quản lý A', ngay_duyet: '2026-12-24T08:05:00.000Z' }] };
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
    assert.ok(executedSql.some((s) => s.includes("WHERE source_table = $1 AND trang_thai IN ('dang_xu_ly', 'da_xu_ly')")));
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

test('single-session auth warns 409 SESSION_ACTIVE, supports force login, logout, and admin kick', async () => {
  const prevSecret = process.env.ADMIN_SECRET_KEY;
  process.env.ADMIN_SECRET_KEY = 'unit-test-secret-key';
  try {
    assert.equal(isSessionActive(null, new Date()), false);
    assert.equal(STANDARD_SESSION_IDLE_TTL_MS, 10 * 60 * 1000);
    assert.equal(getSessionTtlMs('bien_tap'), 10 * 60 * 1000);
    assert.equal(isSessionActive('sid-1', new Date(Date.now() - STANDARD_SESSION_IDLE_TTL_MS - 1000)), false);
    assert.equal(isSessionActive('sid-1', new Date()), true);

    const passwordHash = hashPassword('secret123');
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
    const router = createAuthRouter({ pool, verifyKeyLimiter: rateStub, adminWriteLimiter: passLimiter });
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

    // 5. Máy A đang mở SSE session-events nhận ngay sự kiện session_ended khi Máy B force login
    const sseChunks = [];
    let sseEnded = false;
    let closeCb = null;
    storedSid = 'sid-machine-a';
    const sseRes = {
      setHeader() {},
      flushHeaders() {},
      write(chunk) { sseChunks.push(chunk); },
      end() { sseEnded = true; }
    };
    const sseReq = {
      authUser: { id: 5 },
      authSessionId: 'sid-machine-a',
      on(ev, cb) { if (ev === 'close') closeCb = cb; }
    };
    getHandler(router, 'get', '/api/auth/session-events')(sseReq, sseRes);

    const resForceNotify = makeRes();
    await loginHandler(
      { ip: '127.0.0.1', body: { username: 'bientap', password: 'secret123', force: true } },
      resForceNotify,
      (e) => { throw e; }
    );
    assert.equal(resForceNotify.state.statusCode, 200);
    assert.equal(sseEnded, true);
    assert.ok(sseChunks.some((c) => c.includes('event: session_ended') && c.includes('SESSION_REPLACED')));
    if (closeCb) closeCb();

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
    if (prevSecret === undefined) delete process.env.ADMIN_SECRET_KEY;
    else process.env.ADMIN_SECRET_KEY = prevSecret;
  }
});
