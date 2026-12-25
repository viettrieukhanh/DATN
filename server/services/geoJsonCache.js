const crypto = require('crypto');

let cachedCommunes = null;
let inflightCommunes = null;
let cachedBorders = null;
let inflightBorders = null;

/**
 * Truy vấn và cache GeoJSON ranh giới 92 xã/phường trực tiếp từ bảng xa (chuỗi JSON sẵn + ETag).
 */
async function getCommunesGeoJson(pool) {
  if (cachedCommunes) {
    return cachedCommunes;
  }
  if (inflightCommunes) {
    return inflightCommunes;
  }

  inflightCommunes = (async () => {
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
    const etag = `"${crypto.createHash('sha1').update(serialized).digest('hex')}"`;
    const entry = { serialized, etag };
    if (Array.isArray(geojson.features) && geojson.features.length > 0) {
      cachedCommunes = entry;
    }
    return entry;
  })().finally(() => {
    inflightCommunes = null;
  });

  return inflightCommunes;
}

/**
 * Truy vấn và cache tập đường ranh giới duy nhất (không trùng cạnh giữa 2 xã liền kề)
 * bằng ST_UnaryUnion + ST_LineMerge để nét đứt hiển thị sắc nét ở mọi mức zoom.
 */
async function getCommuneBordersGeoJson(pool) {
  if (cachedBorders) {
    return cachedBorders;
  }
  if (inflightBorders) {
    return inflightBorders;
  }

  inflightBorders = (async () => {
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
    const hasGeom = Array.isArray(geojson.features) && Boolean(geojson.features[0]?.geometry);
    const serialized = JSON.stringify(geojson);
    const etag = `"${crypto.createHash('sha1').update(serialized).digest('hex')}"`;
    const entry = { serialized, etag };
    if (hasGeom) {
      cachedBorders = entry;
    }
    return entry;
  })().finally(() => {
    inflightBorders = null;
  });

  return inflightBorders;
}

module.exports = {
  getCommunesGeoJson,
  getCommuneBordersGeoJson
};
