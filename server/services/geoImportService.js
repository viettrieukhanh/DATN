const { isPlaceTable, isLineTable, normalizeTableName } = require('../utils/placeTables');
const { tableExists } = require('../utils/dbHelpers');

// Danh mục hệ tọa độ nguồn hỗ trợ chuyển sang EPSG:4326 bằng PostGIS ST_Transform.
// VN-2000 dùng đúng bộ 7 tham số chuyển đổi sang WGS-84 khớp spatial_ref_sys và fill_gdb_communes.py.
const VN2000_TOWGS84 = '-191.90441429,-39.30318279,-111.45032835,0.00928836,-0.01975479,0.00427372,0.252906278';

const DEFAULT_VN2000_CRS = 'EPSG:3405';

const SUPPORTED_CRS = Object.freeze([
  {
    code: 'EPSG:4326',
    label: 'WGS 84 (Kinh/Vĩ độ — chuẩn hệ thống)',
    srid: 4326,
    proj4: null,
    isProjected: false,
    geojsonCrsName: 'urn:ogc:def:crs:EPSG::4326',
    fileTag: 'WGS84_4326',
    esriWkt: 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]'
  },
  {
    code: 'EPSG:3405',
    label: 'VN-2000 mặc định (UTM 48N, múi 6°, KT trục 105°00′)',
    srid: 3405,
    proj4: null,
    isProjected: true,
    geojsonCrsName: 'urn:ogc:def:crs:EPSG::3405',
    fileTag: 'VN2000_3405',
    esriWkt: 'PROJCS["VN_2000_UTM_Zone_48N",GEOGCS["GCS_VN_2000",DATUM["D_Vietnam_2000",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",105.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]'
  },
  {
    code: 'VN2000_TM3_106_5',
    label: 'VN-2000 Thái Nguyên / múi 3° (KT trục 106°30′)',
    srid: null,
    proj4: `+proj=tmerc +lat_0=0 +lon_0=106.5 +k=0.9999 +x_0=500000 +y_0=0 +ellps=WGS84 +towgs84=${VN2000_TOWGS84} +units=m +no_defs`,
    isProjected: true,
    geojsonCrsName: 'urn:ogc:def:crs:EPSG::9209',
    fileTag: 'VN2000_TN_106_5',
    esriWkt: 'PROJCS["VN_2000_TM_3_106_30",GEOGCS["GCS_VN_2000",DATUM["D_Vietnam_2000",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",106.5],PARAMETER["Scale_Factor",0.9999],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]'
  },
  {
    code: 'VN2000_TM3_105_0',
    label: 'VN-2000 / múi 3° (KT trục 105°00′)',
    srid: null,
    proj4: `+proj=tmerc +lat_0=0 +lon_0=105.0 +k=0.9999 +x_0=500000 +y_0=0 +ellps=WGS84 +towgs84=${VN2000_TOWGS84} +units=m +no_defs`,
    isProjected: true,
    geojsonCrsName: 'VN2000_TM3_105_0',
    fileTag: 'VN2000_TM3_105',
    esriWkt: 'PROJCS["VN_2000_TM_3_105_00",GEOGCS["GCS_VN_2000",DATUM["D_Vietnam_2000",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",105.0],PARAMETER["Scale_Factor",0.9999],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]'
  },
  {
    code: 'EPSG:3406',
    label: 'VN-2000 / UTM zone 49N (KT trục 111°00′, múi 6°)',
    srid: 3406,
    proj4: null,
    isProjected: true,
    geojsonCrsName: 'urn:ogc:def:crs:EPSG::3406',
    fileTag: 'VN2000_3406',
    esriWkt: 'PROJCS["VN_2000_UTM_Zone_49N",GEOGCS["GCS_VN_2000",DATUM["D_Vietnam_2000",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",111.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]'
  },
  {
    code: 'EPSG:3857',
    label: 'Web Mercator (Google / OSM, đơn vị mét)',
    srid: 3857,
    proj4: null,
    isProjected: true,
    geojsonCrsName: 'urn:ogc:def:crs:EPSG::3857',
    fileTag: 'EPSG3857',
    esriWkt: 'PROJCS["WGS_1984_Web_Mercator_Auxiliary_Sphere",GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Mercator_Auxiliary_Sphere"],PARAMETER["False_Easting",0.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",0.0],PARAMETER["Standard_Parallel_1",0.0],PARAMETER["Auxiliary_Sphere_Type",0.0],UNIT["Meter",1.0]]'
  }
]);

const CRS_BY_CODE = new Map(SUPPORTED_CRS.map((item) => [item.code, item]));

function getCrsByCode(code) {
  return CRS_BY_CODE.get(String(code || '').trim()) || null;
}

function parseDeclaredCrs(rawCrsName) {
  if (!rawCrsName || typeof rawCrsName !== 'string') return null;
  const s = rawCrsName.trim().toUpperCase();
  if (s.includes('CRS84') || s.includes('4326')) return 'EPSG:4326';
  if (s.includes('3405')) return 'EPSG:3405';
  if (s.includes('3406')) return 'EPSG:3406';
  if (s.includes('3857') || s.includes('900913')) return 'EPSG:3857';
  if (s.includes('9209')) return 'VN2000_TM3_106_5';
  return rawCrsName.trim();
}

function walkCoords(coords, visitor) {
  if (!Array.isArray(coords) || coords.length === 0) return;
  if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
    visitor(coords[0], coords[1]);
    return;
  }
  for (const child of coords) {
    walkCoords(child, visitor);
  }
}

function hasValidCoords(geom) {
  if (!geom || !geom.type || !Array.isArray(geom.coordinates)) return false;
  let found = false;
  walkCoords(geom.coordinates, (x, y) => {
    if (Number.isFinite(x) && Number.isFinite(y)) found = true;
  });
  return found;
}

/**
 * Quét nhanh cấu trúc & phạm vi tọa độ của FeatureCollection GeoJSON (không đụng DB).
 */
function detectGeoJsonCrs(geojson) {
  if (!geojson || geojson.type !== 'FeatureCollection' || !Array.isArray(geojson.features)) {
    throw Object.assign(new Error('File không đúng chuẩn GeoJSON FeatureCollection.'), { statusCode: 400 });
  }

  const rawDeclared = geojson.crs?.properties?.name || null;
  const declaredCrs = parseDeclaredCrs(rawDeclared);

  let minx = Infinity;
  let miny = Infinity;
  let maxx = -Infinity;
  let maxy = -Infinity;
  let validGeomCount = 0;
  let nullGeomCount = 0;
  const geomTypes = {};

  for (const ft of geojson.features) {
    const geom = ft?.geometry;
    if (!geom || !geom.type || !Array.isArray(geom.coordinates)) {
      nullGeomCount += 1;
      continue;
    }
    let hasCoord = false;
    walkCoords(geom.coordinates, (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      hasCoord = true;
      if (x < minx) minx = x;
      if (y < miny) miny = y;
      if (x > maxx) maxx = x;
      if (y > maxy) maxy = y;
    });
    if (!hasCoord) {
      nullGeomCount += 1;
      continue;
    }
    validGeomCount += 1;
    geomTypes[geom.type] = (geomTypes[geom.type] || 0) + 1;
  }

  const hasBounds = validGeomCount > 0 && Number.isFinite(minx);
  const isProjected = hasBounds && (Math.max(Math.abs(minx), Math.abs(maxx)) > 180 || Math.max(Math.abs(miny), Math.abs(maxy)) > 90);
  const inThaiNguyenApprox = hasBounds && !isProjected
    && maxx >= 105.0 && minx <= 106.8 && maxy >= 21.0 && miny <= 23.2;

  let status = 'ok';
  let message = 'Hệ tọa độ hợp lệ (EPSG:4326) và nằm trong phạm vi Thái Nguyên.';
  if (validGeomCount === 0) {
    status = 'empty';
    message = 'Không tìm thấy đối tượng có hình học hợp lệ trong file.';
  } else if (isProjected) {
    status = declaredCrs === 'EPSG:4326' ? 'mismatch_meters' : 'projected';
    message = declaredCrs === 'EPSG:4326'
      ? `File ghi nhãn "${rawDeclared}" nhưng giá trị tọa độ đang ở hệ mét (X: ${Math.round(minx)}–${Math.round(maxx)}, Y: ${Math.round(miny)}–${Math.round(maxy)}). Cần chuyển về EPSG:4326 trước khi cập nhật.`
      : `Tọa độ đang ở hệ phẳng/mét (X: ${Math.round(minx)}–${Math.round(maxx)}, Y: ${Math.round(miny)}–${Math.round(maxy)}). Cần chuyển về EPSG:4326 trước khi cập nhật.`;
  } else if (!inThaiNguyenApprox) {
    status = 'out_of_bounds';
    message = `Tọa độ dạng độ nhưng nằm ngoài phạm vi Thái Nguyên (lng: ${minx.toFixed(4)}–${maxx.toFixed(4)}, lat: ${miny.toFixed(4)}–${maxy.toFixed(4)}). Vui lòng kiểm tra lại file.`;
  }

  return {
    totalFeatures: geojson.features.length,
    validGeomCount,
    nullGeomCount,
    geomTypes,
    rawDeclaredCrs: rawDeclared,
    declaredCrs,
    isProjected,
    inThaiNguyenApprox,
    bbox: hasBounds ? [minx, miny, maxx, maxy] : null,
    status,
    message
  };
}

function buildTransformSqlExpr(geomExpr, crsEntry) {
  if (crsEntry.proj4) {
    return `ST_Transform(${geomExpr}, '${crsEntry.proj4}'::text, 4326)`;
  }
  return `ST_Transform(ST_SetSRID(${geomExpr}, ${Number(crsEntry.srid)}), 4326)`;
}

function buildTransformFrom4326SqlExpr(geomExpr, crsEntry) {
  if (!crsEntry || crsEntry.code === 'EPSG:4326') {
    return `ST_SetSRID(${geomExpr}, 4326)`;
  }
  if (crsEntry.proj4) {
    return `ST_Transform(ST_SetSRID(${geomExpr}, 4326), '${crsEntry.proj4}'::text)`;
  }
  return `ST_Transform(ST_SetSRID(${geomExpr}, 4326), ${Number(crsEntry.srid)})`;
}

function pickGeometryCompatibility(targetTable, geomTypes) {
  const keys = Object.keys(geomTypes);
  if (keys.length === 0) return { compatible: false, expected: isLineTable(targetTable) ? 'LineString / MultiLineString' : 'Point', found: [] };
  const expectLine = isLineTable(targetTable);
  const allowed = expectLine ? new Set(['LineString', 'MultiLineString']) : new Set(['Point']);
  const bad = keys.filter((k) => !allowed.has(k));
  return {
    compatible: bad.length === 0,
    expected: expectLine ? 'LineString / MultiLineString' : 'Point',
    found: keys,
    unexpected: bad
  };
}

function sampleValidGeometries(geojson, limit = 60) {
  const result = [];
  for (const ft of geojson.features) {
    if (hasValidCoords(ft?.geometry)) {
      result.push(ft.geometry);
      if (result.length >= limit) break;
    }
  }
  return result;
}

/**
 * Kiểm tra dry-run file GeoJSON trước khi cập nhật: nhận diện hệ tọa độ, xếp hạng hệ nguồn nếu sai,
 * kiểm tra kiểu hình học, đối chiếu ranh giới 92 xã và số dòng hiện tại của bảng đích.
 */
async function inspectImport(pool, rawTargetTable, geojson) {
  const targetTable = normalizeTableName(rawTargetTable);
  if (!isPlaceTable(targetTable)) {
    throw Object.assign(new Error('Tên bảng đích không hợp lệ (chỉ hỗ trợ 7 bảng địa danh).'), { statusCode: 400 });
  }

  const crsInfo = detectGeoJsonCrs(geojson);
  const geomCheck = pickGeometryCompatibility(targetTable, crsInfo.geomTypes);

  const hasTarget = await tableExists(pool, targetTable);
  const curRes = hasTarget
    ? await pool.query(`SELECT COUNT(*)::int AS cnt FROM "${targetTable}"`)
    : { rows: [{ cnt: 0 }] };
  const currentCount = Number(curRes.rows[0]?.cnt || 0);

  let insideCount = 0;
  let missingMaxaCount = 0;
  const candidates = [];

  if (crsInfo.validGeomCount > 0) {
    const sample = sampleValidGeometries(geojson, 80);
    if (crsInfo.isProjected) {
      const projectedList = SUPPORTED_CRS.filter((c) => c.isProjected);
      for (const crs of projectedList) {
        try {
          const expr = buildTransformSqlExpr('ST_GeomFromGeoJSON(g)', crs);
          const scoreRes = await pool.query(
            `
              SELECT
                COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM xa WHERE ST_Intersects(xa.geom, pt)))::int AS inside_cnt,
                COUNT(*)::int AS total_cnt
              FROM (
                SELECT ${expr} AS pt
                FROM jsonb_array_elements_text($1::jsonb) AS g
              ) s
            `,
            [JSON.stringify(sample.map((g) => JSON.stringify(g)))]
          );
          const insideSample = Number(scoreRes.rows[0]?.inside_cnt || 0);
          const totalSample = Number(scoreRes.rows[0]?.total_cnt || 0);
          candidates.push({
            code: crs.code,
            label: crs.label,
            sample_inside: insideSample,
            sample_total: totalSample,
            match_pct: totalSample > 0 ? Math.round((insideSample / totalSample) * 100) : 0
          });
        } catch {
          candidates.push({
            code: crs.code,
            label: crs.label,
            sample_inside: 0,
            sample_total: sample.length,
            match_pct: 0
          });
        }
      }
      candidates.sort((a, b) => {
        if (b.sample_inside !== a.sample_inside) return b.sample_inside - a.sample_inside;
        const aDeclared = a.code === crsInfo.declaredCrs ? 1 : 0;
        const bDeclared = b.code === crsInfo.declaredCrs ? 1 : 0;
        if (bDeclared !== aDeclared) return bDeclared - aDeclared;
        const aDefault = a.code === DEFAULT_VN2000_CRS ? 1 : 0;
        const bDefault = b.code === DEFAULT_VN2000_CRS ? 1 : 0;
        return bDefault - aDefault;
      });
    } else {
      // Kiểm tra độ khớp thực tế với 92 xã Thái Nguyên khi tọa độ ở dạng EPSG:4326
      const expr = 'ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(g), 4326))';
      let scoreRes;
      try {
        scoreRes = await pool.query(
          `
            SELECT
              COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM xa WHERE ST_Intersects(xa.geom, pt)))::int AS inside_cnt
            FROM (
              SELECT ${expr} AS pt
              FROM jsonb_array_elements_text($1::jsonb) AS g
            ) s
          `,
          [JSON.stringify(sample.map((g) => JSON.stringify(g)))]
        );
      } catch {
        throw Object.assign(new Error('Hình học GeoJSON không hợp lệ hoặc không thể phân tích bằng PostGIS.'), { statusCode: 400 });
      }
      insideCount = Number(scoreRes.rows[0]?.inside_cnt || 0);
      const samplePct = sample.length > 0 ? Math.round((insideCount / sample.length) * 100) : 0;

      const xaRes = await pool.query('SELECT ma_xa FROM xa');
      const validXa = new Set(xaRes.rows.map((r) => String(r.ma_xa).trim()));
      for (const ft of geojson.features) {
        const rawCode = getPropCaseInsensitive(ft?.properties, 'maxa');
        const cleaned = rawCode == null ? '' : String(rawCode).trim();
        if (!cleaned || !validXa.has(cleaned)) missingMaxaCount += 1;
      }

      candidates.push({
        code: 'EPSG:4326',
        label: 'WGS 84 (Kinh/Vĩ độ — chuẩn hệ thống)',
        sample_inside: insideCount,
        sample_total: sample.length,
        match_pct: samplePct
      });
    }
  }

  const canApply = crsInfo.status === 'ok' && geomCheck.compatible && crsInfo.validGeomCount > 0;

  return {
    target_table: targetTable,
    current_count: currentCount,
    ...crsInfo,
    geometry_check: geomCheck,
    missing_or_invalid_maxa: missingMaxaCount,
    can_apply: canApply,
    crs_candidates: candidates,
    crs_options: SUPPORTED_CRS.map((c) => ({ code: c.code, label: c.label, is_projected: c.isProjected }))
  };
}

/**
 * Kiểm tra và tự động chuyển đổi GeoJSON về EPSG:4326 nếu phát hiện hệ tọa độ phẳng/mét.
 * Ưu tiên hệ khai báo trong file, sau đó ưu tiên DEFAULT_VN2000_CRS (EPSG:3405).
 */
async function autoNormalizeImport(pool, rawTargetTable, geojson, overrideSourceCrs = null) {
  const initial = await inspectImport(pool, rawTargetTable, geojson);
  const override = typeof overrideSourceCrs === 'string' && overrideSourceCrs.trim()
    ? overrideSourceCrs.trim()
    : null;

  let sourceCode = null;
  if (override && override !== 'EPSG:4326') {
    sourceCode = override;
  } else if (initial.isProjected && initial.validGeomCount > 0 && (initial.crs_candidates[0]?.match_pct || 0) >= 50) {
    sourceCode = initial.crs_candidates[0].code;
  }

  if (!sourceCode) {
    const baseCode = initial.declaredCrs || 'EPSG:4326';
    return {
      ...initial,
      auto_reprojected: false,
      source_crs: baseCode,
      source_crs_label: getCrsByCode(baseCode)?.label || null,
      original_crs_candidates: initial.crs_candidates
    };
  }

  const reproj = await reprojectGeoJson(pool, geojson, sourceCode);
  const finalInfo = await inspectImport(pool, rawTargetTable, reproj.geojson);
  return {
    ...finalInfo,
    auto_reprojected: true,
    source_crs: sourceCode,
    source_crs_label: getCrsByCode(sourceCode)?.label || sourceCode,
    original_crs_candidates: initial.crs_candidates,
    normalized_geojson: reproj.geojson
  };
}

/**
 * Chuyển toàn bộ hình học trong GeoJSON từ hệ tọa độ nguồn (whitelist) sang EPSG:4326 bằng PostGIS.
 */
async function reprojectGeoJson(pool, geojson, sourceCrsCode) {
  if (!geojson || geojson.type !== 'FeatureCollection' || !Array.isArray(geojson.features)) {
    throw Object.assign(new Error('File không đúng chuẩn GeoJSON FeatureCollection.'), { statusCode: 400 });
  }
  const crs = CRS_BY_CODE.get(String(sourceCrsCode || '').trim());
  if (!crs) {
    throw Object.assign(new Error('Hệ tọa độ nguồn không nằm trong danh sách hỗ trợ.'), { statusCode: 400 });
  }

  if (crs.code === 'EPSG:4326') {
    return {
      source_crs: crs.code,
      target_crs: 'EPSG:4326',
      geojson: { ...geojson, crs: { type: 'name', properties: { name: 'EPSG:4326' } } }
    };
  }

  const transformExpr = buildTransformSqlExpr('ST_GeomFromGeoJSON(item.geom_text)', crs);
  const input = geojson.features.map((ft, idx) => ({
    idx,
    geom_text: hasValidCoords(ft?.geometry) ? JSON.stringify(ft.geometry) : null
  }));

  const { rows } = await pool.query(
    `
      SELECT item.idx,
             CASE WHEN item.geom_text IS NULL THEN NULL
                  ELSE ST_AsGeoJSON(${transformExpr}, 7)::jsonb
             END AS new_geom
      FROM jsonb_to_recordset($1::jsonb) AS item(idx int, geom_text text)
      ORDER BY item.idx ASC
    `,
    [JSON.stringify(input)]
  );

  const geomByIdx = new Map(rows.map((r) => [r.idx, r.new_geom]));
  const transformedFeatures = geojson.features.map((ft, idx) => ({
    ...ft,
    geometry: geomByIdx.has(idx) ? geomByIdx.get(idx) : null
  }));

  return {
    source_crs: crs.code,
    target_crs: 'EPSG:4326',
    geojson: {
      type: 'FeatureCollection',
      crs: { type: 'name', properties: { name: 'EPSG:4326' } },
      features: transformedFeatures
    }
  };
}

function getPropCaseInsensitive(props, lowerKey) {
  if (!props || typeof props !== 'object') return undefined;
  if (lowerKey in props) return props[lowerKey];
  for (const key of Object.keys(props)) {
    if (key.toLowerCase() === lowerKey) return props[key];
  }
  return undefined;
}

function coerceColumnValue(rawValue, udtName) {
  if (rawValue === undefined || rawValue === null) return null;
  if (udtName === 'int4' || udtName === 'int2' || udtName === 'int8') {
    const str = String(rawValue).trim();
    if (!str) return null;
    const num = Number(str);
    return Number.isFinite(num) ? Math.trunc(num) : null;
  }
  if (udtName === 'float8' || udtName === 'float4' || udtName === 'numeric') {
    const str = String(rawValue).trim();
    if (!str) return null;
    const num = Number(str);
    return Number.isFinite(num) ? num : null;
  }
  const str = String(rawValue);
  return str === '' ? null : str;
}

/**
 * Thay thế toàn bộ 1 bảng địa danh trong 1 SQL transaction an toàn:
 * - Dùng advisory xact lock để tuần tự hóa với luồng gửi đề xuất (pg_try_advisory_xact_lock_shared).
 * - Tự tạo bảng sao lưu _backup_<table> bên trong DB trước khi xóa dữ liệu cũ.
 * - Nạp theo lô 500 dòng/lệnh INSERT và chạy 1 UPDATE không gian duy nhất điền maxa còn thiếu.
 * - Hỗ trợ truyền externalClient để chạy chung transaction với bước phê duyệt lô & lưu trữ đề xuất.
 */
async function applyGeoJsonImport(pool, rawTargetTable, geojson, { client: externalClient } = {}) {
  const targetTable = normalizeTableName(rawTargetTable);
  if (!isPlaceTable(targetTable)) {
    throw Object.assign(new Error('Tên bảng đích không hợp lệ (chỉ hỗ trợ 7 bảng địa danh).'), { statusCode: 400 });
  }

  const crsInfo = detectGeoJsonCrs(geojson);
  if (crsInfo.status !== 'ok') {
    throw Object.assign(new Error(`Chưa thể cập nhật: ${crsInfo.message}`), { statusCode: 400 });
  }
  const geomCheck = pickGeometryCompatibility(targetTable, crsInfo.geomTypes);
  if (!geomCheck.compatible) {
    throw Object.assign(
      new Error(`Kiểu hình học không khớp bảng ${targetTable} (cần ${geomCheck.expected}, nhận ${geomCheck.found.join(', ')}).`),
      { statusCode: 400 }
    );
  }

  const colRes = await pool.query(
    `SELECT column_name, udt_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1 AND column_name NOT IN ('id', 'geom')
     ORDER BY ordinal_position`,
    [targetTable]
  );
  const cols = colRes.rows;
  const colNames = cols.map((c) => c.column_name);
  const hasMaxaCol = colNames.includes('maxa');
  const lineMode = isLineTable(targetTable);
  const backupTable = `_backup_${targetTable}`;
  const ownsTx = !externalClient;
  const client = externalClient || await pool.connect();

  try {
    if (ownsTx) {
      await client.query('BEGIN');
    }

    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [targetTable]);

    const prevRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM "${targetTable}"`);
    const previousCount = Number(prevRes.rows[0]?.cnt || 0);

    // Chụp bản sao lưu trạng thái ngay trước khi thay thế (tối đa 1 bản latest trong DB)
    await client.query(`DROP TABLE IF EXISTS "${backupTable}"`);
    await client.query(`CREATE TABLE "${backupTable}" AS TABLE "${targetTable}"`);

    const xaRes = await client.query('SELECT ma_xa FROM xa');
    const validXa = new Set(xaRes.rows.map((r) => String(r.ma_xa).trim()));

    await client.query(`DELETE FROM "${targetTable}"`);

    const colSqlList = ['geom', ...colNames.map((n) => `"${n}"`)].join(', ');
    const colsPerRow = 1 + colNames.length;
    const CHUNK_SIZE = 500;

    let insertedCount = 0;
    let nullGeomCount = 0;
    let autoFilledMaxa = 0;
    let needsSpatialMaxaFill = false;

    const preparedRows = [];
    for (const ft of geojson.features) {
      const props = ft?.properties || {};
      const geomText = hasValidCoords(ft?.geometry) ? JSON.stringify(ft.geometry) : null;
      if (!geomText) nullGeomCount += 1;

      const rowValues = [geomText];
      for (const col of cols) {
        if (col.column_name === 'matinh') {
          rowValues.push('19');
          continue;
        }
        const raw = getPropCaseInsensitive(props, col.column_name.toLowerCase());
        let val = coerceColumnValue(raw, col.udt_name);
        if (col.column_name === 'maxa') {
          const cleaned = val ? val.trim() : '';
          if (cleaned && validXa.has(cleaned)) {
            val = cleaned;
          } else {
            val = null;
            if (geomText) needsSpatialMaxaFill = true;
          }
        }
        rowValues.push(val);
      }
      preparedRows.push(rowValues);
    }

    for (let start = 0; start < preparedRows.length; start += CHUNK_SIZE) {
      const chunk = preparedRows.slice(start, start + CHUNK_SIZE);
      const values = [];
      const rowPlaceholders = chunk.map((rowVals, rowIdx) => {
        const base = rowIdx * colsPerRow;
        values.push(...rowVals);
        const geomParam = `$${base + 1}::text`;
        const geomExpr = lineMode
          ? `CASE WHEN ${geomParam} IS NULL THEN NULL ELSE ST_Multi(ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(${geomParam}), 4326))) END`
          : `CASE WHEN ${geomParam} IS NULL THEN NULL ELSE ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(${geomParam}), 4326)) END`;
        const attrParams = colNames.map((_, cIdx) => `$${base + 2 + cIdx}`);
        return `(${[geomExpr, ...attrParams].join(', ')})`;
      });
      await client.query(
        `INSERT INTO "${targetTable}" (${colSqlList}) VALUES ${rowPlaceholders.join(', ')}`,
        values
      );
      insertedCount += chunk.length;
    }

    if (hasMaxaCol && needsSpatialMaxaFill) {
      const updRes = await client.query(`
        UPDATE "${targetTable}" t
        SET maxa = s.ma_xa
        FROM (
          SELECT DISTINCT ON (t2.id) t2.id, x.ma_xa
          FROM "${targetTable}" t2
          JOIN xa x ON ST_Intersects(x.geom, t2.geom)
          WHERE t2.maxa IS NULL AND t2.geom IS NOT NULL
          ORDER BY t2.id, x.ma_xa
        ) s
        WHERE t.id = s.id
      `);
      autoFilledMaxa = Number(updRes.rowCount || 0);
    }

    await client.query(
      `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM "${targetTable}"), 1), (SELECT COUNT(*) > 0 FROM "${targetTable}"))`,
      [targetTable]
    );

    if (ownsTx) {
      await client.query('COMMIT');
    }

    return {
      target_table: targetTable,
      backup_table: backupTable,
      previous_count: previousCount,
      inserted_count: insertedCount,
      null_geom_count: nullGeomCount,
      auto_filled_maxa: autoFilledMaxa
    };
  } catch (error) {
    if (ownsTx) {
      await client.query('ROLLBACK');
    }
    throw error;
  } finally {
    if (ownsTx) {
      client.release();
    }
  }
}

module.exports = {
  DEFAULT_VN2000_CRS,
  SUPPORTED_CRS,
  getCrsByCode,
  buildTransformFrom4326SqlExpr,
  detectGeoJsonCrs,
  inspectImport,
  autoNormalizeImport,
  reprojectGeoJson,
  applyGeoJsonImport
};
