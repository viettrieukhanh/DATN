const { tableExists } = require('../utils/dbHelpers');
const { ALL_PLACE_TABLES, isLineTable, buildValidNameCondition, buildNameExpr } = require('../utils/placeTables');

const NEAREST_SOURCES = Object.freeze([
  { key: 'settlement', table: 'dan_cu', maxDistanceM: 10000 },
  { key: 'waterway', table: 'tv_tuyen', maxDistanceM: 10000 },
  { key: 'road', table: 'kx_tuyen', maxDistanceM: 25000 },
  { key: 'mountain', table: 'sv_diem', maxDistanceM: 5000 }
]);

const COMPASS_LABELS = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'];

/**
 * Quy đổi góc phương vị (0°..360° theo chiều kim đồng hồ từ Bắc) sang 8 hướng la bàn tiếng Việt.
 */
function bearingToDirection(deg) {
  if (deg === null || deg === undefined || !Number.isFinite(Number(deg))) return null;
  const norm = ((Number(deg) % 360) + 360) % 360;
  const idx = Math.floor((norm + 22.5) / 45) % 8;
  return COMPASS_LABELS[idx];
}

function formatDistanceVi(distanceM) {
  if (!Number.isFinite(distanceM) || distanceM < 0) return '';
  if (distanceM < 1000) {
    return `~${Math.round(distanceM)} m`;
  }
  const km = (distanceM / 1000).toFixed(1).replace('.', ',');
  return `~${km} km`;
}

/**
 * Rút gọn các mốc địa danh gần nhất thành 1 câu tiếng Việt tự nhiên cho báo cáo thực địa.
 */
function formatNearestSummary(nearest) {
  if (!nearest || typeof nearest !== 'object') return null;
  const parts = [];

  for (const key of ['settlement', 'waterway', 'road', 'mountain']) {
    const item = nearest[key];
    if (!item || !item.name || !Number.isFinite(item.distance_m)) continue;
    if (item.distance_m <= 15) {
      parts.push(`${item.name} (tiếp giáp)`);
      continue;
    }
    const distText = formatDistanceVi(item.distance_m);
    const dirSuffix = key === 'settlement' && item.direction ? ` (${item.direction})` : '';
    parts.push(`${item.name} ${distText}${dirSuffix}`);
  }

  if (parts.length === 0) return null;
  return `Cách ${parts.join(' · ')}`;
}

async function queryNearestFromTable(pool, source, lng, lat, patchGeoJsonStr) {
  const exists = await tableExists(pool, source.table);
  if (!exists) return null;

  const hasPatch = Boolean(patchGeoJsonStr);
  const params = hasPatch ? [lng, lat, patchGeoJsonStr] : [lng, lat];
  const refExpr = hasPatch
    ? 'ST_SetSRID(ST_GeomFromGeoJSON($3), 4326)'
    : 'pt.g';

  // KNN 2 bước: lọc top 8 qua GiST index (<->) rồi tính khoảng cách chuẩn mét trên geography
  // kèm tọa độ 2 đầu đoạn ngắn nhất để vẽ đường nối & điểm mốc trực tiếp trên bản đồ.
  const sql = `
    WITH pt AS (
      SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326) AS g
    ),
    ref AS (
      SELECT ${refExpr} AS g FROM pt
    ),
    cand AS (
      SELECT ${buildNameExpr('t')} AS name,
             t.geom
      FROM "${source.table}" t, pt
      WHERE t.geom IS NOT NULL
        AND ${buildValidNameCondition('t')}
      ORDER BY t.geom <-> pt.g
      LIMIT 8
    ),
    scored AS (
      SELECT cand.name,
             ROUND(ST_Distance(cand.geom::geography, ref.g::geography))::int AS distance_m,
             ST_ClosestPoint(cand.geom, ref.g) AS p_place,
             ST_ClosestPoint(ref.g, cand.geom) AS p_ref,
             degrees(ST_Azimuth(ST_ClosestPoint(cand.geom, pt.g), pt.g)) AS bearing_deg
      FROM cand, pt, ref
      ORDER BY distance_m ASC
      LIMIT 1
    )
    SELECT name,
           distance_m,
           bearing_deg,
           ST_X(p_place)::float AS lng,
           ST_Y(p_place)::float AS lat,
           ST_X(p_ref)::float AS from_lng,
           ST_Y(p_ref)::float AS from_lat
    FROM scored
  `;

  const { rows } = await pool.query(sql, params);
  const row = rows[0];
  if (!row || !row.name) return null;
  const distanceM = Number(row.distance_m);
  if (!Number.isFinite(distanceM) || distanceM > source.maxDistanceM) return null;

  return {
    name: String(row.name).trim(),
    distance_m: distanceM,
    direction: distanceM > 0 ? bearingToDirection(row.bearing_deg) : null,
    lng: Number.isFinite(Number(row.lng)) ? Number(Number(row.lng).toFixed(6)) : undefined,
    lat: Number.isFinite(Number(row.lat)) ? Number(Number(row.lat).toFixed(6)) : undefined,
    from_lng: Number.isFinite(Number(row.from_lng)) ? Number(Number(row.from_lng).toFixed(6)) : undefined,
    from_lat: Number.isFinite(Number(row.from_lat)) ? Number(Number(row.from_lat).toFixed(6)) : undefined
  };
}

/**
 * Tìm địa danh gần nhất (dân cư, sông/suối, trục QL/ĐT, núi/đèo) quanh điểm hoặc khoảnh Polygon.
 * Chỉ sử dụng cột tên chuẩn `tendiadanh` (không fallback `tt_diadanh`).
 */
async function findNearestPlaces(pool, lng, lat, { patchGeoJson = null } = {}) {
  const empty = { nearest: null, summary_text: null };
  if (!pool || !Number.isFinite(lng) || !Number.isFinite(lat)) return empty;

  const patchGeoJsonStr =
    patchGeoJson && (patchGeoJson.type === 'Polygon' || patchGeoJson.type === 'MultiPolygon')
      ? JSON.stringify(patchGeoJson)
      : null;

  try {
    const entries = await Promise.all(
      NEAREST_SOURCES.map(async (source) => {
        try {
          const hit = await queryNearestFromTable(pool, source, lng, lat, patchGeoJsonStr);
          return [source.key, hit];
        } catch {
          return [source.key, null];
        }
      })
    );

    const nearest = Object.fromEntries(entries);
    const hasAny = Object.values(nearest).some(Boolean);
    if (!hasAny) return empty;

    return {
      nearest,
      summary_text: formatNearestSummary(nearest)
    };
  } catch {
    return empty;
  }
}

async function queryBufferTable(pool, table, lng, lat, radiusM, dLng, dLat, limitPerGroup) {
  const exists = await tableExists(pool, table);
  if (!exists) return { total: 0, items: [] };

  const nameExpr = buildNameExpr('t');
  const validCond = buildValidNameCondition('t');
  const isLine = isLineTable(table);

  // Tiền lọc bbox theo độ để tận dụng GiST index trước khi tính ST_DWithin chính xác mét trên geography
  const sql = isLine
    ? `
      WITH center AS (
        SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326) AS g
      ),
      matched AS (
        SELECT t.id::int AS id,
               ${nameExpr} AS name,
               t.geom,
               ROUND(ST_Distance(t.geom::geography, center.g::geography))::int AS distance_m,
               ST_ClosestPoint(t.geom, center.g) AS p_near
        FROM "${table}" t, center
        WHERE t.geom IS NOT NULL
          AND ${validCond}
          AND t.geom && ST_MakeEnvelope($1 - $4, $2 - $5, $1 + $4, $2 + $5, 4326)
          AND ST_DWithin(t.geom::geography, center.g::geography, $3)
      ),
      grouped AS (
        SELECT MIN(id)::int AS id,
               (array_agg(name ORDER BY distance_m ASC, id ASC))[1] AS name,
               MIN(distance_m)::int AS distance_m,
               (array_agg(ST_X(p_near)::float ORDER BY distance_m ASC, id ASC))[1] AS lng,
               (array_agg(ST_Y(p_near)::float ORDER BY distance_m ASC, id ASC))[1] AS lat,
               ST_AsGeoJSON(ST_Multi(ST_Collect(geom)), 6)::jsonb AS geometry
        FROM matched
        GROUP BY LOWER(name)
      )
      SELECT id, name, distance_m, lng, lat, geometry, (COUNT(*) OVER())::int AS total_count
      FROM grouped
      ORDER BY distance_m ASC, name ASC
      LIMIT $6
    `
    : `
      WITH center AS (
        SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326) AS g
      ),
      matched AS (
        SELECT t.id::int AS id,
               ${nameExpr} AS name,
               t.geom,
               ROUND(ST_Distance(t.geom::geography, center.g::geography))::int AS distance_m,
               ST_X(t.geom)::float AS lng,
               ST_Y(t.geom)::float AS lat
        FROM "${table}" t, center
        WHERE t.geom IS NOT NULL
          AND ${validCond}
          AND t.geom && ST_MakeEnvelope($1 - $4, $2 - $5, $1 + $4, $2 + $5, 4326)
          AND ST_DWithin(t.geom::geography, center.g::geography, $3)
      ),
      dedup AS (
        SELECT DISTINCT ON (LOWER(name))
               id, name, distance_m, lng, lat, ST_AsGeoJSON(geom, 6)::jsonb AS geometry
        FROM matched
        ORDER BY LOWER(name), distance_m ASC, id ASC
      )
      SELECT id, name, distance_m, lng, lat, geometry, (COUNT(*) OVER())::int AS total_count
      FROM dedup
      ORDER BY distance_m ASC, name ASC
      LIMIT $6
    `;

  const { rows } = await pool.query(sql, [lng, lat, radiusM, dLng, dLat, limitPerGroup]);
  const totalCount = rows.length > 0 ? Number(rows[0].total_count || rows.length) : 0;
  const items = rows.map((row) => ({
    id: Number(row.id),
    source_table: table,
    name: String(row.name || '').trim(),
    distance_m: Number(row.distance_m),
    lng: Number(Number(row.lng).toFixed(6)),
    lat: Number(Number(row.lat).toFixed(6)),
    geometry: row.geometry
  }));

  return { total: totalCount, items };
}

/**
 * Truy vấn danh sách điểm/tuyến địa danh (`tendiadanh` hợp lệ) nằm trong vòng đệm tròn
 * bán kính `radiusM` (tối đa 10.000 m) quanh tâm `(lng, lat)`.
 */
async function findPlacesInBuffer(pool, lng, lat, radiusM, { limitPerGroup = 150 } = {}) {
  const safeRadius = Math.round(Number(radiusM));
  const emptyGroups = Object.fromEntries(ALL_PLACE_TABLES.map((t) => [t, { total: 0, items: [] }]));
  if (
    !pool
    || !Number.isFinite(lng) || lng < -180 || lng > 180
    || !Number.isFinite(lat) || lat < -90 || lat > 90
    || !Number.isFinite(safeRadius) || safeRadius <= 0 || safeRadius > 10000
  ) {
    return {
      ready: false,
      center: { lng: Number.isFinite(lng) ? Number(lng.toFixed(6)) : 0, lat: Number.isFinite(lat) ? Number(lat.toFixed(6)) : 0 },
      radius_m: Number.isFinite(safeRadius) ? safeRadius : 0,
      total: 0,
      groups: emptyGroups
    };
  }

  const dLat = (safeRadius / 111320) * 1.05;
  const dLng = (safeRadius / (111320 * Math.max(Math.cos((lat * Math.PI) / 180), 0.2))) * 1.05;
  const safeLimit = Math.min(Math.max(Math.round(Number(limitPerGroup) || 150), 1), 300);

  const entries = await Promise.all(
    ALL_PLACE_TABLES.map(async (table) => {
      try {
        const bucket = await queryBufferTable(pool, table, lng, lat, safeRadius, dLng, dLat, safeLimit);
        return [table, bucket];
      } catch {
        return [table, { total: 0, items: [] }];
      }
    })
  );

  const groups = Object.fromEntries(entries);
  const total = entries.reduce((sum, [, bucket]) => sum + Number(bucket.total || 0), 0);

  return {
    ready: true,
    center: {
      lng: Number(lng.toFixed(6)),
      lat: Number(lat.toFixed(6))
    },
    radius_m: safeRadius,
    total,
    groups
  };
}

module.exports = {
  NEAREST_SOURCES,
  bearingToDirection,
  formatNearestSummary,
  findNearestPlaces,
  findPlacesInBuffer
};
