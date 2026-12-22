const crypto = require('crypto');

let cachedPayload = null;
let cachedEtag = null;
let cachedBordersPayload = null;
let cachedBordersEtag = null;

/**
 * Truy vấn và cache GeoJSON ranh giới 92 xã/phường trực tiếp từ bảng xa (kèm ETag).
 */
async function getCommunesGeoJson(pool) {
  if (cachedPayload && cachedEtag) {
    return { geojson: cachedPayload, etag: cachedEtag };
  }

  const query = `
    SELECT jsonb_build_object(
      'type', 'FeatureCollection',
      'features', COALESCE(jsonb_agg(features.feature), '[]'::jsonb)
    ) AS geojson
    FROM (
      SELECT jsonb_build_object(
        'type', 'Feature',
        'id', x.ma_xa,
        'geometry', ST_AsGeoJSON(x.geom)::jsonb,
        'properties', jsonb_build_object(
          'ma_xa', x.ma_xa,
          'ma_tinh', x.ma_tinh,
          'ten_xa', x.ten_xa,
          'dien_tich_km2', x.dien_tich_km2,
          'tru_so', x.tru_so,
          'sap_nhap_tu', x.sap_nhap_tu,
          'centroid', ST_AsGeoJSON(ST_PointOnSurface(x.geom))::jsonb
        )
      ) AS feature
      FROM xa x
      WHERE x.geom IS NOT NULL
      ORDER BY x.ma_xa ASC
    ) features;
  `;

  const result = await pool.query(query);
  const geojson = result.rows[0]?.geojson || { type: 'FeatureCollection', features: [] };
  const serialized = JSON.stringify(geojson);
  cachedPayload = geojson;
  cachedEtag = `"${crypto.createHash('sha1').update(serialized).digest('hex')}"`;

  return { geojson: cachedPayload, etag: cachedEtag };
}

/**
 * Truy vấn và cache tập đường ranh giới duy nhất (không trùng cạnh giữa 2 xã liền kề)
 * bằng ST_UnaryUnion + ST_LineMerge để nét đứt hiển thị sắc nét ở mọi mức zoom.
 */
async function getCommuneBordersGeoJson(pool) {
  if (cachedBordersPayload && cachedBordersEtag) {
    return { geojson: cachedBordersPayload, etag: cachedBordersEtag };
  }

  const query = `
    SELECT jsonb_build_object(
      'type', 'FeatureCollection',
      'features', jsonb_build_array(
        jsonb_build_object(
          'type', 'Feature',
          'geometry', ST_AsGeoJSON(
            ST_LineMerge(ST_UnaryUnion(ST_Collect(ST_Boundary(geom)))),
            6
          )::jsonb,
          'properties', '{}'::jsonb
        )
      )
    ) AS geojson
    FROM xa
    WHERE geom IS NOT NULL;
  `;

  const result = await pool.query(query);
  const geojson = result.rows[0]?.geojson || { type: 'FeatureCollection', features: [] };
  const serialized = JSON.stringify(geojson);
  cachedBordersPayload = geojson;
  cachedBordersEtag = `"${crypto.createHash('sha1').update(serialized).digest('hex')}"`;

  return { geojson: cachedBordersPayload, etag: cachedBordersEtag };
}

function invalidateGeoJsonCache() {
  cachedPayload = null;
  cachedEtag = null;
  cachedBordersPayload = null;
  cachedBordersEtag = null;
}

module.exports = {
  getCommunesGeoJson,
  getCommuneBordersGeoJson,
  invalidateGeoJsonCache
};
