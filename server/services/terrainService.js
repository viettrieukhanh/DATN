const fs = require('fs');
const path = require('path');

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

async function getElevationProfile(coordinates) {
  return {
    ready: false,
    points_count: Array.isArray(coordinates) ? coordinates.length : 0,
    samples: [],
    message: 'Dịch vụ tính mặt cắt địa hình dọc tuyến từ DEM sẽ hoàn thiện sau.'
  };
}

module.exports = {
  getElevationAt,
  getElevationProfile,
  classifySlope,
  classifyAspect
};
