const fs = require('fs');
const path = require('path');
const { tableExists, buildPendingDataResponse } = require('../utils/dbHelpers');
const { getForestSampler } = require('./forestTileService');

const EARTH_RADIUS_M = 6371008.8;

const ORIGIN_SHIFT = 20037508.342789244;
const MAX_MERCATOR_LAT = 85.05112878;
const RASTER_DIR = process.env.RASTER_DIR || path.resolve(__dirname, '../../DuLieuTongHop/DATA/XuLyData/Raster');

const RASTER_FILES = {
  dem: path.join(RASTER_DIR, 'DEM_ThaiNguyen.tif'),
  slope: path.join(RASTER_DIR, 'Slope_ThaiNguyen.tif'),
  aspect: path.join(RASTER_DIR, 'Aspect_ThaiNguyen.tif')
};

const TIFF_TYPE_SIZE = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  12: 8 // DOUBLE
};

const MISSING_RETRY_MS = 30 * 1000;
const rasterCache = new Map();
const sharedFloatBuf = Buffer.allocUnsafe(4);

function readExact(fd, length, position) {
  const buf = Buffer.allocUnsafe(length);
  let totalRead = 0;
  while (totalRead < length) {
    const bytesRead = fs.readSync(fd, buf, totalRead, length - totalRead, position + totalRead);
    if (bytesRead === 0) break;
    totalRead += bytesRead;
  }
  return totalRead === length ? buf : null;
}

function readTagBytes(fd, type, count, entryBuf) {
  const unitSize = TIFF_TYPE_SIZE[type];
  if (!unitSize || count <= 0) return null;
  const totalBytes = unitSize * count;
  if (totalBytes <= 4) {
    return entryBuf.subarray(8, 8 + totalBytes);
  }
  const offset = entryBuf.readUInt32LE(8);
  return readExact(fd, totalBytes, offset);
}

function readIntTag(fd, type, count, entryBuf) {
  const bytes = readTagBytes(fd, type, count, entryBuf);
  if (!bytes) return null;
  if (type === 3) return bytes.readUInt16LE(0);
  if (type === 4) return bytes.readUInt32LE(0);
  return null;
}

function readUint32ArrayTag(fd, type, count, entryBuf) {
  const bytes = readTagBytes(fd, type, count, entryBuf);
  if (!bytes) return null;
  const arr = new Uint32Array(count);
  for (let i = 0; i < count; i += 1) {
    arr[i] = type === 3 ? bytes.readUInt16LE(i * 2) : bytes.readUInt32LE(i * 4);
  }
  return arr;
}

function readDoubleArrayTag(fd, type, count, entryBuf) {
  if (type !== 12) return null;
  const bytes = readTagBytes(fd, type, count, entryBuf);
  if (!bytes) return null;
  const arr = new Array(count);
  for (let i = 0; i < count; i += 1) {
    arr[i] = bytes.readDoubleLE(i * 8);
  }
  return arr;
}

/**
 * Đọc metadata IFD0 của file Classic Little-Endian Uncompressed Tiled Float32 GeoTIFF.
 * Giữ file descriptor mở trong cache để truy vấn ngẫu nhiên 1 pixel trong O(1).
 */
function openGeoTiff(filePath) {
  if (rasterCache.has(filePath)) {
    const cached = rasterCache.get(filePath);
    if (cached && cached.retryAt !== undefined) {
      if (Date.now() < cached.retryAt) return null;
      rasterCache.delete(filePath);
    } else {
      return cached;
    }
  }

  if (!fs.existsSync(filePath)) {
    rasterCache.set(filePath, { value: null, retryAt: Date.now() + MISSING_RETRY_MS });
    return null;
  }

  let fd = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const header = readExact(fd, 8, 0);
    if (!header || header.toString('ascii', 0, 2) !== 'II' || header.readUInt16LE(2) !== 42) {
      throw new Error(`Không hỗ trợ định dạng TIFF cho ${path.basename(filePath)}`);
    }

    const ifdOffset = header.readUInt32LE(4);
    const countBuf = readExact(fd, 2, ifdOffset);
    if (!countBuf) throw new Error('Không đọc được số lượng IFD tag.');
    const entryCount = countBuf.readUInt16LE(0);
    const entriesBuf = readExact(fd, entryCount * 12, ifdOffset + 2);
    if (!entriesBuf) throw new Error('Không đọc được bảng IFD.');

    let width = 0;
    let height = 0;
    let compression = 1;
    let tileWidth = 0;
    let tileLength = 0;
    let tileOffsets = null;
    let pixelScale = null;
    let tiepoint = null;

    for (let i = 0; i < entryCount; i += 1) {
      const entry = entriesBuf.subarray(i * 12, (i + 1) * 12);
      const tag = entry.readUInt16LE(0);
      const type = entry.readUInt16LE(2);
      const count = entry.readUInt32LE(4);

      if (tag === 256) width = readIntTag(fd, type, count, entry) || 0;
      else if (tag === 257) height = readIntTag(fd, type, count, entry) || 0;
      else if (tag === 259) compression = readIntTag(fd, type, count, entry) || 1;
      else if (tag === 322) tileWidth = readIntTag(fd, type, count, entry) || 0;
      else if (tag === 323) tileLength = readIntTag(fd, type, count, entry) || 0;
      else if (tag === 324) tileOffsets = readUint32ArrayTag(fd, type, count, entry);
      else if (tag === 33550) pixelScale = readDoubleArrayTag(fd, type, count, entry);
      else if (tag === 33922) tiepoint = readDoubleArrayTag(fd, type, count, entry);
    }

    if (
      compression !== 1
      || width <= 0
      || height <= 0
      || tileWidth <= 0
      || tileLength <= 0
      || !tileOffsets
      || !pixelScale || pixelScale.length < 2
      || !tiepoint || tiepoint.length < 6
    ) {
      throw new Error(`Metadata GeoTIFF không hợp lệ: ${path.basename(filePath)}`);
    }

    const meta = {
      fd,
      width,
      height,
      tileWidth,
      tileLength,
      tilesAcross: Math.ceil(width / tileWidth),
      tileOffsets,
      originX: tiepoint[3],
      originY: tiepoint[4],
      scaleX: pixelScale[0],
      scaleY: pixelScale[1]
    };

    rasterCache.set(filePath, meta);
    return meta;
  } catch (error) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* bỏ qua lỗi đóng file */ }
    }
    console.error(`Lỗi mở GeoTIFF ${filePath}:`, error.message);
    rasterCache.set(filePath, null);
    return null;
  }
}

function lngLatToMercator(lng, lat) {
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const x = (lng * ORIGIN_SHIFT) / 180;
  const y = Math.log(Math.tan(((90 + clampedLat) * Math.PI) / 360)) * (ORIGIN_SHIFT / Math.PI);
  return { x, y };
}

function readGeoTiffPixel(meta, x, y) {
  if (!meta) return null;
  const col = Math.floor((x - meta.originX) / meta.scaleX);
  const row = Math.floor((meta.originY - y) / meta.scaleY);
  if (col < 0 || col >= meta.width || row < 0 || row >= meta.height) {
    return null;
  }

  const tileCol = Math.floor(col / meta.tileWidth);
  const tileRow = Math.floor(row / meta.tileLength);
  const inTileCol = col % meta.tileWidth;
  const inTileRow = row % meta.tileLength;
  const tileIndex = tileRow * meta.tilesAcross + tileCol;
  const tileOffset = meta.tileOffsets[tileIndex];
  if (!tileOffset) return null;

  const byteOffset = tileOffset + (inTileRow * meta.tileWidth + inTileCol) * 4;
  const bytesRead = fs.readSync(meta.fd, sharedFloatBuf, 0, 4, byteOffset);
  if (bytesRead !== 4) return null;

  const val = sharedFloatBuf.readFloatLE(0);
  if (!Number.isFinite(val) || Math.abs(val) > 1e20) {
    return null;
  }
  return val;
}

/**
 * Phân cấp độ dốc địa hình (đơn vị độ).
 */
function classifySlope(slopeDeg) {
  if (slopeDeg === null || !Number.isFinite(slopeDeg)) return null;
  if (slopeDeg < 3) return 'Bằng phẳng';
  if (slopeDeg < 8) return 'Dốc nhẹ';
  if (slopeDeg < 15) return 'Dốc vừa';
  if (slopeDeg < 25) return 'Dốc khá';
  if (slopeDeg < 35) return 'Dốc mạnh';
  return 'Rất dốc';
}

/**
 * Quy đổi góc hướng sườn (0°..360° theo chiều kim đồng hồ từ Bắc) sang 8 hướng la bàn.
 */
function classifyAspect(aspectDeg) {
  if (aspectDeg === null || !Number.isFinite(aspectDeg)) return null;
  if (aspectDeg < 0) return 'Bằng phẳng (Không hướng)';
  const deg = ((aspectDeg % 360) + 360) % 360;
  if (deg >= 337.5 || deg < 22.5) return 'Bắc';
  if (deg < 67.5) return 'Đông Bắc';
  if (deg < 112.5) return 'Đông';
  if (deg < 157.5) return 'Đông Nam';
  if (deg < 202.5) return 'Nam';
  if (deg < 247.5) return 'Tây Nam';
  if (deg < 292.5) return 'Tây';
  return 'Tây Bắc';
}

/**
 * Truy vấn độ cao (m), độ dốc (°), hướng sườn (°) từ 3 file GeoTIFF gốc
 * và xác định xã/phường chứa điểm từ PostGIS (nếu có pool).
 */
async function getElevationAt(lng, lat, { pool } = {}) {
  const demMeta = openGeoTiff(RASTER_FILES.dem);
  if (!demMeta) {
    return {
      ready: false,
      inside: false,
      lng,
      lat,
      elevation_m: null,
      slope_deg: null,
      slope_class: null,
      aspect_deg: null,
      aspect_direction: null,
      commune: null,
      message: 'Chưa tìm thấy file DEM_ThaiNguyen.tif để trích xuất cao độ.'
    };
  }

  const slopeMeta = openGeoTiff(RASTER_FILES.slope);
  const aspectMeta = openGeoTiff(RASTER_FILES.aspect);
  const { x, y } = lngLatToMercator(lng, lat);

  const rawDem = readGeoTiffPixel(demMeta, x, y);
  if (rawDem === null) {
    return {
      ready: true,
      inside: false,
      lng,
      lat,
      elevation_m: null,
      slope_deg: null,
      slope_class: null,
      aspect_deg: null,
      aspect_direction: null,
      commune: null
    };
  }

  const rawSlope = readGeoTiffPixel(slopeMeta, x, y);
  const rawAspect = readGeoTiffPixel(aspectMeta, x, y);

  const elevation_m = Math.round(rawDem * 10) / 10;
  const slope_deg = rawSlope !== null && rawSlope >= 0 ? Math.round(rawSlope * 10) / 10 : null;
  const slope_class = classifySlope(slope_deg);

  let aspect_deg = null;
  let aspect_direction = null;
  if (rawAspect !== null && rawAspect < 0) {
    aspect_direction = 'Bằng phẳng (Không hướng)';
  } else if (rawAspect !== null) {
    aspect_deg = Math.round((((rawAspect % 360) + 360) % 360) * 10) / 10;
    aspect_direction = classifyAspect(aspect_deg);
  } else if (slope_deg !== null && slope_deg < 0.5) {
    aspect_direction = 'Bằng phẳng (Không hướng)';
  }

  let commune = null;
  if (pool) {
    try {
      const { rows } = await pool.query(
        'SELECT ma_xa, ten_xa FROM xa WHERE ST_Covers(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)) LIMIT 1',
        [lng, lat]
      );
      if (rows[0]) {
        commune = { ma_xa: rows[0].ma_xa, ten_xa: rows[0].ten_xa };
      }
    } catch {
      // Không chặn tra cứu địa hình nếu bảng xã chưa sẵn sàng hoặc mất kết nối DB tạm thời
    }
  }

  return {
    ready: true,
    inside: true,
    lng,
    lat,
    elevation_m,
    slope_deg,
    slope_class,
    aspect_deg,
    aspect_direction,
    commune
  };
}

function haversineMeters(lng1, lat1, lng2, lat2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function indexToVertexLabel(idx) {
  let n = idx;
  let label = '';
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

/**
 * Truy vấn thống kê địa hình (bảng `dia_hinh`, gồm các cột phân bố JSONB) toàn tỉnh hoặc theo mã xã.
 */
async function getTerrainStats(pool, { maXa = null } = {}) {
  const hasTable = await tableExists(pool, 'dia_hinh');
  if (!hasTable) {
    return buildPendingDataResponse(
      'dia_hinh',
      'Bảng thống kê địa hình cấp xã chưa được nạp dữ liệu.'
    );
  }

  const params = [];
  let whereExtra = '';
  if (maXa) {
    params.push(maXa);
    whereExtra = `WHERE dh.ma_xa = $1`;
  }

  const result = await pool.query(
    `
      SELECT dh.ma_xa, x.ten_xa, x.dien_tich_km2::float AS dien_tich_km2,
             dh.do_cao_min::float AS do_cao_min,
             dh.do_cao_max::float AS do_cao_max,
             dh.do_cao_tb::float AS do_cao_tb,
             dh.do_doc_tb::float AS do_doc_tb,
             dh.pct_doc_15::float AS pct_doc_15,
             dh.pct_doc_cao::float AS pct_doc_cao,
             dh.phan_bo_dai_cao,
             dh.phan_bo_do_doc,
             dh.phan_bo_huong_suon,
             dh.dt_tinh_ha::float AS dt_tinh_ha
      FROM dia_hinh dh
      JOIN xa x ON x.ma_xa = dh.ma_xa
      ${whereExtra}
      ORDER BY x.ten_xa ASC
    `,
    params
  );

  return { ready: true, data: result.rows };
}

/**
 * Lấy mẫu độ cao (m), độ dốc (°), xã/phường đi qua, các đỉnh A/B/C..., điểm cực trị
 * và tùy chọn trạng thái phủ rừng dọc theo tuyến polyline WGS84.
 */
async function getElevationProfile(coordinates, { sampleCount = null, forestFrom = null, forestTo = null, pool = null } = {}) {
  const points = Array.isArray(coordinates)
    ? coordinates
        .filter(
          (c) => Array.isArray(c)
            && c.length >= 2
            && Number.isFinite(Number(c[0]))
            && Number.isFinite(Number(c[1]))
            && Number(c[0]) >= -180 && Number(c[0]) <= 180
            && Number(c[1]) >= -90 && Number(c[1]) <= 90
        )
        .map((c) => [Number(c[0]), Number(c[1])])
    : [];

  if (points.length < 2) {
    return {
      ready: true,
      inside: false,
      points_count: points.length,
      total_distance_m: 0,
      min_elevation_m: null,
      max_elevation_m: null,
      avg_elevation_m: null,
      elevation_gain_m: 0,
      elevation_loss_m: 0,
      max_slope_deg: null,
      valid_count: 0,
      samples: [],
      message: 'Cần tối thiểu 2 cặp tọa độ [lng, lat] hợp lệ.'
    };
  }

  const demMeta = openGeoTiff(RASTER_FILES.dem);
  if (!demMeta) {
    return {
      ready: false,
      inside: false,
      points_count: points.length,
      total_distance_m: 0,
      samples: [],
      message: 'Chưa tìm thấy file DEM_ThaiNguyen.tif để dựng mặt cắt địa hình.'
    };
  }

  const slopeMeta = openGeoTiff(RASTER_FILES.slope);
  const wantForest = Number.isInteger(forestFrom) && Number.isInteger(forestTo);
  const forestSampler = wantForest ? await getForestSampler(forestFrom, forestTo) : null;
  const cum = [0];
  for (let i = 1; i < points.length; i += 1) {
    const segM = haversineMeters(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
    cum.push(cum[i - 1] + segM);
  }
  const totalDistanceM = cum[cum.length - 1];

  const desiredCount = Number.isInteger(sampleCount)
    ? Math.max(10, Math.min(300, sampleCount))
    : totalDistanceM > 0
      ? Math.max(40, Math.min(180, Math.round(totalDistanceM / 25)))
      : 2;

  const samples = [];
  let segIdx = 0;
  let validCount = 0;
  let minElev = Infinity;
  let maxElev = -Infinity;
  let sumElev = 0;
  let gainM = 0;
  let lossM = 0;
  let prevElev = null;
  let maxSlope = null;
  let minExtreme = null;
  let maxExtreme = null;
  let steepestExtreme = null;
  const fCounts = { stable: 0, loss: 0, gain: 0, none: 0 };
  let fValid = 0;

  for (let k = 0; k < desiredCount; k += 1) {
    const targetDist = totalDistanceM > 0 ? (k / (desiredCount - 1)) * totalDistanceM : 0;
    while (segIdx < cum.length - 2 && cum[segIdx + 1] < targetDist) {
      segIdx += 1;
    }
    const segStart = cum[segIdx];
    const segLen = cum[segIdx + 1] - segStart;
    const t = segLen > 0 ? Math.max(0, Math.min(1, (targetDist - segStart) / segLen)) : 0;
    const lng = points[segIdx][0] + t * (points[segIdx + 1][0] - points[segIdx][0]);
    const lat = points[segIdx][1] + t * (points[segIdx + 1][1] - points[segIdx][1]);

    const { x, y } = lngLatToMercator(lng, lat);
    const rawDem = readGeoTiffPixel(demMeta, x, y);
    const rawSlope = readGeoTiffPixel(slopeMeta, x, y);

    const elevation_m = rawDem !== null ? round1(rawDem) : null;
    const slope_deg = rawSlope !== null && rawSlope >= 0 ? round1(rawSlope) : null;
    const slope_class = classifySlope(slope_deg);

    if (elevation_m !== null) {
      validCount += 1;
      if (elevation_m < minElev) {
        minElev = elevation_m;
        minExtreme = {
          sample_index: k,
          distance_m: round1(targetDist),
          lng: Number(lng.toFixed(6)),
          lat: Number(lat.toFixed(6)),
          elevation_m,
          slope_deg
        };
      }
      if (elevation_m > maxElev) {
        maxElev = elevation_m;
        maxExtreme = {
          sample_index: k,
          distance_m: round1(targetDist),
          lng: Number(lng.toFixed(6)),
          lat: Number(lat.toFixed(6)),
          elevation_m,
          slope_deg
        };
      }
      sumElev += elevation_m;
      if (prevElev !== null) {
        const diff = elevation_m - prevElev;
        if (diff > 0) gainM += diff;
        else if (diff < 0) lossM += -diff;
      }
      prevElev = elevation_m;
    } else {
      prevElev = null;
    }

    if (slope_deg !== null && (maxSlope === null || slope_deg > maxSlope)) {
      maxSlope = slope_deg;
      steepestExtreme = {
        sample_index: k,
        distance_m: round1(targetDist),
        lng: Number(lng.toFixed(6)),
        lat: Number(lat.toFixed(6)),
        elevation_m,
        slope_deg
      };
    }

    const sample = {
      distance_m: round1(targetDist),
      lng: Number(lng.toFixed(6)),
      lat: Number(lat.toFixed(6)),
      elevation_m,
      slope_deg,
      slope_class,
      commune_name: null
    };
    if (forestSampler) {
      const fStatus = forestSampler.sampleAtMercator(x, y);
      sample.forest_status = fStatus;
      if (fStatus) {
        fValid += 1;
        fCounts[fStatus] += 1;
      }
    }
    samples.push(sample);
  }

  // Vị trí các đỉnh A, B, C... trên tuyến vẽ
  const vertices = points.map((pt, idx) => {
    const { x, y } = lngLatToMercator(pt[0], pt[1]);
    const rawDem = readGeoTiffPixel(demMeta, x, y);
    const rawSlope = readGeoTiffPixel(slopeMeta, x, y);
    return {
      label: indexToVertexLabel(idx),
      lng: Number(pt[0].toFixed(6)),
      lat: Number(pt[1].toFixed(6)),
      distance_m: round1(cum[idx]),
      elevation_m: rawDem !== null ? round1(rawDem) : null,
      slope_deg: rawSlope !== null && rawSlope >= 0 ? round1(rawSlope) : null
    };
  });

  // Truy vấn tên xã/phường cho toàn bộ mẫu trong 1 câu SQL PostGIS (dùng GiST index)
  const communes_crossed = [];
  if (pool && samples.length > 0) {
    try {
      const lngs = samples.map((s) => s.lng);
      const lats = samples.map((s) => s.lat);
      const { rows } = await pool.query(
        `
          WITH pts AS (
            SELECT ord::int AS ord, ST_SetSRID(ST_MakePoint(lng, lat), 4326) AS g
            FROM unnest($1::float8[], $2::float8[]) WITH ORDINALITY AS t(lng, lat, ord)
          )
          SELECT p.ord, cx.ten_xa
          FROM pts p
          LEFT JOIN LATERAL (
            SELECT x.ten_xa
            FROM xa x
            WHERE ST_Covers(x.geom, p.g)
            LIMIT 1
          ) cx ON true
          ORDER BY p.ord ASC
        `,
        [lngs, lats]
      );
      const seen = new Set();
      for (const row of rows) {
        const s = samples[row.ord - 1];
        if (!s) continue;
        s.commune_name = row.ten_xa || null;
        if (row.ten_xa && !seen.has(row.ten_xa)) {
          seen.add(row.ten_xa);
          communes_crossed.push(row.ten_xa);
        }
      }
    } catch {
      // Giữ mặt cắt hoạt động khi bảng xã chưa sẵn sàng hoặc unit test không có DB
    }
  }

  const forest_summary = forestSampler && fValid > 0
    ? {
        from: forestSampler.from,
        to: forestSampler.to,
        valid_count: fValid,
        stable_pct: round1((fCounts.stable / fValid) * 100),
        loss_pct: round1((fCounts.loss / fValid) * 100),
        gain_pct: round1((fCounts.gain / fValid) * 100),
        none_pct: round1((fCounts.none / fValid) * 100),
        stable_m: round1((fCounts.stable / fValid) * totalDistanceM),
        loss_m: round1((fCounts.loss / fValid) * totalDistanceM),
        gain_m: round1((fCounts.gain / fValid) * totalDistanceM),
        none_m: round1((fCounts.none / fValid) * totalDistanceM)
      }
    : null;

  return {
    ready: true,
    inside: validCount > 0,
    points_count: points.length,
    total_distance_m: round1(totalDistanceM),
    min_elevation_m: validCount > 0 ? round1(minElev) : null,
    max_elevation_m: validCount > 0 ? round1(maxElev) : null,
    avg_elevation_m: validCount > 0 ? round1(sumElev / validCount) : null,
    elevation_gain_m: round1(gainM),
    elevation_loss_m: round1(lossM),
    max_slope_deg: maxSlope,
    valid_count: validCount,
    vertices,
    extremes: {
      min: minExtreme,
      max: maxExtreme,
      steepest: steepestExtreme
    },
    communes_crossed,
    ...(forestSampler ? { forest_summary } : {}),
    samples
  };
}

module.exports = {
  getElevationAt,
  getElevationProfile,
  getTerrainStats,
  classifySlope,
  classifyAspect
};
