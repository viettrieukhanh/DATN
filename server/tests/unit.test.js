const test = require('node:test');
const assert = require('node:assert/strict');

const {
  isAllowedOrigin,
  isValidAdminKey,
  createRateLimiter
} = require('../middlewares/security');

const {
  USER_ROLES,
  DEFAULT_ROLE,
  resolveUserRole,
  requireRole
} = require('../middlewares/auth');

const { buildPendingDataResponse } = require('../utils/dbHelpers');
const { isPointTable, isLineTable, isPlaceTable } = require('../utils/placeTables');
const { hashPassword, verifyPassword, signAuthToken, verifyAuthToken } = require('../utils/authToken');
const { detectGeoJsonCrs } = require('../services/geoImportService');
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

test('resolveUserRole defaults to giao_vien and recognizes 5 planned roles', () => {
  assert.equal(USER_ROLES.length, 5);
  assert.equal(USER_ROLES.includes('bien_tap'), true);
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
