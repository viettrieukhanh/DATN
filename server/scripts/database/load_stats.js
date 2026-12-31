/**
 * Nạp thống kê địa hình (bảng `dia_hinh`, 92 xã) và biến động lớp phủ rừng theo năm
 * (bảng `lop_phu_rung_nam`, 92 xã × 9 năm 2017–2025) vào PostgreSQL/PostGIS `DATN_TN`.
 *
 * Nguồn dữ liệu (cùng lưới EPSG:3857 6111×11361, pixel 15 m, hiệu chỉnh diện tích thực cos²(lat)):
 *   - DuLieuTongHop/DATA/XuLyData/Raster/{DEM,Slope,Aspect}_ThaiNguyen.tif
 *   - tiles/forest_grid_2017_2025.bin + forest_grid_meta.json
 *   - tiles/terrain_classes_grid.bin + terrain_classes_meta.json
 *   - Bảng `xa` (92 xã/phường chuẩn sau sáp nhập) trong DATN_TN
 *
 * Cách chạy:
 *   node server/scripts/database/load_stats.js --dry-run   # chỉ tính & đối chiếu, không ghi DB
 *   node server/scripts/database/load_stats.js             # tạo bảng (nếu chưa có) & nạp 1 transaction
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { createPool } = require('../../config/db');

const ORIGIN_SHIFT = 20037508.342789244;
const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');
const RASTER_DIR = process.env.RASTER_DIR || path.join(ROOT_DIR, 'DuLieuTongHop', 'DATA', 'XuLyData', 'Raster');
const TILES_DIR = path.join(ROOT_DIR, 'tiles');

const ELEV_LABELS = ['', '<50', '50-150', '150-300', '300-500', '500-800', '800-1100', '>=1100'];
const SLOPE_LABELS = ['', '<5', '5-15', '15-25', '25-35', '>=35'];
const ASPECT_LABELS = ['Phang', 'B', 'DB', 'D', 'DN', 'N', 'TN', 'T', 'TB'];

function readExact(fd, length, position) {
  const buf = Buffer.allocUnsafe(length);
  let total = 0;
  while (total < length) {
    const n = fs.readSync(fd, buf, total, length - total, position + total);
    if (n === 0) break;
    total += n;
  }
  if (total !== length) {
    throw new Error(`Đọc thiếu bytes từ GeoTIFF (offset=${position}, len=${length}, got=${total})`);
  }
  return buf;
}

function openTiledFloat32GeoTiff(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const hdr = readExact(fd, 8, 0);
  if (hdr.toString('ascii', 0, 2) !== 'II' || hdr.readUInt16LE(2) !== 42) {
    fs.closeSync(fd);
    throw new Error(`Không hỗ trợ định dạng TIFF cho ${path.basename(filePath)}`);
  }
  const ifdOff = hdr.readUInt32LE(4);
  const countBuf = readExact(fd, 2, ifdOff);
  const entryCount = countBuf.readUInt16LE(0);
  const entries = readExact(fd, entryCount * 12, ifdOff + 2);
  const typeSize = { 1: 1, 2: 1, 3: 2, 4: 4, 12: 8 };

  let width = 0;
  let height = 0;
  let bitsPerSample = 0;
  let compression = 1;
  let tileWidth = 0;
  let tileLength = 0;
  let tileOffsets = null;
  let pixelScale = null;
  let tiepoint = null;

  const readTag = (entry, type, count) => {
    const unit = typeSize[type];
    if (!unit || count <= 0) return null;
    const total = unit * count;
    if (total <= 4) return entry.subarray(8, 8 + total);
    return readExact(fd, total, entry.readUInt32LE(8));
  };

  for (let i = 0; i < entryCount; i += 1) {
    const e = entries.subarray(i * 12, i * 12 + 12);
    const tag = e.readUInt16LE(0);
    const type = e.readUInt16LE(2);
    const count = e.readUInt32LE(4);
    const bytes = readTag(e, type, count);
    if (!bytes) continue;

    if (tag === 256) width = type === 3 ? bytes.readUInt16LE(0) : bytes.readUInt32LE(0);
    else if (tag === 257) height = type === 3 ? bytes.readUInt16LE(0) : bytes.readUInt32LE(0);
    else if (tag === 258) bitsPerSample = type === 3 ? bytes.readUInt16LE(0) : bytes.readUInt32LE(0);
    else if (tag === 259) compression = type === 3 ? bytes.readUInt16LE(0) : bytes.readUInt32LE(0);
    else if (tag === 322) tileWidth = type === 3 ? bytes.readUInt16LE(0) : bytes.readUInt32LE(0);
    else if (tag === 323) tileLength = type === 3 ? bytes.readUInt16LE(0) : bytes.readUInt32LE(0);
    else if (tag === 324) {
      tileOffsets = new Uint32Array(count);
      for (let j = 0; j < count; j += 1) {
        tileOffsets[j] = type === 3 ? bytes.readUInt16LE(j * 2) : bytes.readUInt32LE(j * 4);
      }
    } else if (tag === 33550 && type === 12) {
      pixelScale = [bytes.readDoubleLE(0), bytes.readDoubleLE(8)];
    } else if (tag === 33922 && type === 12) {
      tiepoint = [
        bytes.readDoubleLE(0), bytes.readDoubleLE(8), bytes.readDoubleLE(16),
        bytes.readDoubleLE(24), bytes.readDoubleLE(32), bytes.readDoubleLE(40)
      ];
    }
  }

  if (compression !== 1 || bitsPerSample !== 32 || !tileOffsets || !pixelScale || !tiepoint) {
    fs.closeSync(fd);
    throw new Error(`GeoTIFF không phải Uncompressed Tiled Float32: ${path.basename(filePath)}`);
  }

  return {
    fd,
    width,
    height,
    tileWidth,
    tileLength,
    tilesAcross: Math.ceil(width / tileWidth),
    tilesDown: Math.ceil(height / tileLength),
    tileOffsets,
    scaleX: pixelScale[0],
    scaleY: pixelScale[1],
    originX: tiepoint[3],
    originY: tiepoint[4]
  };
}

function classifyElevBin(elev) {
  if (elev < 50) return 1;
  if (elev < 150) return 2;
  if (elev < 300) return 3;
  if (elev < 500) return 4;
  if (elev < 800) return 5;
  if (elev < 1100) return 6;
  return 7;
}

function classifySlopeBin(slope) {
  if (slope < 5) return 1;
  if (slope < 15) return 2;
  if (slope < 25) return 3;
  if (slope < 35) return 4;
  return 5;
}

function classifyAspectBin(aspect, slope) {
  if (aspect !== null && aspect < 0) return 0; // Phẳng
  if (aspect === null) {
    return slope !== null && slope < 0.5 ? 0 : -1;
  }
  const deg = ((aspect % 360) + 360) % 360;
  if (deg >= 337.5 || deg < 22.5) return 1; // B
  if (deg < 67.5) return 2; // ĐB
  if (deg < 112.5) return 3; // Đ
  if (deg < 157.5) return 4; // ĐN
  if (deg < 202.5) return 5; // N
  if (deg < 247.5) return 6; // TN
  if (deg < 292.5) return 7; // T
  return 8; // TB
}

/**
 * Rasterize MultiPolygon/Polygon (EPSG:3857) vào mảng communeIdx bằng scanline even-odd
 * ngay tại tâm pixel (col + 0.5, row + 0.5), tự xử lý chính xác vòng ngoài và lỗ thủng.
 */
function rasterizeGeometry(geom, communeId, communeIdx, meta) {
  const polygons = geom.type === 'Polygon'
    ? [geom.coordinates]
    : geom.type === 'MultiPolygon'
      ? geom.coordinates
      : [];
  const { width, height, left, top, scaleX, scaleY } = meta;

  for (const poly of polygons) {
    let minY = Infinity;
    let maxY = -Infinity;
    const edges = [];

    for (const ring of poly) {
      for (let i = 0; i < ring.length - 1; i += 1) {
        const [x1, y1] = ring[i];
        const [x2, y2] = ring[i + 1];
        if (y1 === y2) continue;
        const yMin = y1 < y2 ? y1 : y2;
        const yMax = y1 > y2 ? y1 : y2;
        if (yMin < minY) minY = yMin;
        if (yMax > maxY) maxY = yMax;
        edges.push(x1, y1, x2, y2, yMin, yMax);
      }
    }
    if (edges.length === 0) continue;

    const rStart = Math.max(0, Math.floor((top - maxY) / scaleY));
    const rEnd = Math.min(height - 1, Math.ceil((top - minY) / scaleY));
    const xs = [];

    for (let r = rStart; r <= rEnd; r += 1) {
      const py = top - (r + 0.5) * scaleY;
      xs.length = 0;
      for (let e = 0; e < edges.length; e += 6) {
        const yMin = edges[e + 4];
        const yMax = edges[e + 5];
        if (py < yMin || py >= yMax) continue;
        const x1 = edges[e];
        const y1 = edges[e + 1];
        const x2 = edges[e + 2];
        const y2 = edges[e + 3];
        xs.push(x1 + ((py - y1) * (x2 - x1)) / (y2 - y1));
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);

      const rowOff = r * width;
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const cStart = Math.max(0, Math.ceil((xs[k] - left) / scaleX - 0.5));
        const cEnd = Math.min(width - 1, Math.floor((xs[k + 1] - left) / scaleX - 0.5));
        for (let c = cStart; c <= cEnd; c += 1) {
          communeIdx[rowOff + c] = communeId;
        }
      }
    }
  }
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

function buildDistJson(arr, labels, totalHa, startIdx = 1) {
  const out = {};
  for (let i = startIdx; i < labels.length; i += 1) {
    const ha = round2(arr[i]);
    out[labels[i]] = {
      ha,
      pct: totalHa > 0 ? round2((arr[i] / totalHa) * 100) : 0
    };
  }
  return out;
}

function buildForestDistJson(arr, labels, startIdx = 1) {
  const out = {};
  for (let i = startIdx; i < labels.length; i += 1) {
    out[labels[i]] = round2(arr[i]);
  }
  return out;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const t0 = Date.now();
  const pool = createPool();

  let dem;
  let slope;
  let aspect;
  try {
    console.log('1/5 Đang nạp ranh giới 92 xã/phường (EPSG:3857) từ DATN_TN...');
    const { rows: communes } = await pool.query(`
      SELECT ma_xa, ten_xa, dien_tich_km2::float AS dien_tich_km2,
             ST_AsGeoJSON(ST_Transform(geom, 3857), 2)::jsonb AS geom3857
      FROM xa
      ORDER BY ma_xa ASC
    `);
    if (communes.length === 0) throw new Error('Bảng `xa` chưa có dữ liệu.');

    const fMeta = JSON.parse(fs.readFileSync(path.join(TILES_DIR, 'forest_grid_meta.json'), 'utf8'));
    const tMeta = JSON.parse(fs.readFileSync(path.join(TILES_DIR, 'terrain_classes_meta.json'), 'utf8'));
    dem = openTiledFloat32GeoTiff(path.join(RASTER_DIR, 'DEM_ThaiNguyen.tif'));
    slope = openTiledFloat32GeoTiff(path.join(RASTER_DIR, 'Slope_ThaiNguyen.tif'));
    aspect = openTiledFloat32GeoTiff(path.join(RASTER_DIR, 'Aspect_ThaiNguyen.tif'));

    // Kiểm tra đồng nhất lưới trước khi tính
    const gridOk =
      dem.width === fMeta.width && dem.height === fMeta.height
      && dem.width === tMeta.width && dem.height === tMeta.height
      && slope.width === dem.width && slope.height === dem.height
      && aspect.width === dem.width && aspect.height === dem.height
      && Math.abs(dem.originX - fMeta.left) < 1e-3
      && Math.abs(dem.originY - fMeta.top) < 1e-3;
    if (!gridOk) {
      throw new Error('Các file GeoTIFF và lưới .bin không khớp kích thước/tọa độ gốc.');
    }

    const width = dem.width;
    const height = dem.height;
    const meta = {
      width,
      height,
      left: dem.originX,
      top: dem.originY,
      scaleX: dem.scaleX,
      scaleY: dem.scaleY
    };

    const years = fMeta.years;
    const numYears = years.length;
    const nC = communes.length;

    // Diện tích thực (ha) của 1 pixel theo từng hàng (hiệu chỉnh cos²(lat) cho EPSG:3857)
    const pxHaRow = new Float64Array(height);
    const pxAreaM2 = dem.scaleX * dem.scaleY;
    for (let r = 0; r < height; r += 1) {
      const y = meta.top - (r + 0.5) * dem.scaleY;
      const lat = 2 * Math.atan(Math.exp((y / ORIGIN_SHIFT) * Math.PI)) - Math.PI / 2;
      const cosLat = Math.cos(lat);
      pxHaRow[r] = (pxAreaM2 * cosLat * cosLat) / 10000;
    }

    console.log(`2/5 Đang gán ${nC} xã lên lưới ${width}×${height} (15 m)...`);
    const communeIdx = new Uint16Array(width * height);
    for (let i = 0; i < nC; i += 1) {
      rasterizeGeometry(communes[i].geom3857, i + 1, communeIdx, meta);
    }

    // Khởi tạo bộ tích lũy cho từng xã (index 1..nC)
    const terrainAcc = Array.from({ length: nC + 1 }, () => ({
      pxCount: 0,
      areaHa: 0,
      demCount: 0,
      demMin: Infinity,
      demMax: -Infinity,
      demSum: 0,
      slopeCount: 0,
      slopeHa: 0,
      slopeSum: 0,
      slopeGt15Ha: 0,
      slopeGt25Ha: 0,
      elevHa: new Float64Array(ELEV_LABELS.length),
      slopeBinsHa: new Float64Array(SLOPE_LABELS.length),
      aspectHa: new Float64Array(ASPECT_LABELS.length),
      aspectTotalHa: 0
    }));

    console.log('3/5 Đang quét DEM / Slope / Aspect GeoTIFF theo từng khối 128×128...');
    const tileBytes = dem.tileWidth * dem.tileLength * 4;
    const demBuf = Buffer.allocUnsafe(tileBytes);
    const slopeBuf = Buffer.allocUnsafe(tileBytes);
    const aspectBuf = Buffer.allocUnsafe(tileBytes);
    const demF32 = new Float32Array(demBuf.buffer, demBuf.byteOffset, dem.tileWidth * dem.tileLength);
    const slopeF32 = new Float32Array(slopeBuf.buffer, slopeBuf.byteOffset, dem.tileWidth * dem.tileLength);
    const aspectF32 = new Float32Array(aspectBuf.buffer, aspectBuf.byteOffset, dem.tileWidth * dem.tileLength);

    let tilesProcessed = 0;
    for (let tr = 0; tr < dem.tilesDown; tr += 1) {
      const r0 = tr * dem.tileLength;
      const rMax = Math.min(height, r0 + dem.tileLength);
      for (let tc = 0; tc < dem.tilesAcross; tc += 1) {
        const c0 = tc * dem.tileWidth;
        const cMax = Math.min(width, c0 + dem.tileWidth);

        // Bỏ qua khối nằm hoàn toàn ngoài ranh giới 92 xã
        let hasAny = false;
        for (let r = r0; r < rMax && !hasAny; r += 1) {
          const rowOff = r * width;
          for (let c = c0; c < cMax; c += 1) {
            if (communeIdx[rowOff + c] !== 0) {
              hasAny = true;
              break;
            }
          }
        }
        if (!hasAny) continue;

        const tileIdx = tr * dem.tilesAcross + tc;
        const dOff = dem.tileOffsets[tileIdx];
        const sOff = slope.tileOffsets[tileIdx];
        const aOff = aspect.tileOffsets[tileIdx];
        if (!dOff || !sOff || !aOff) continue;

        fs.readSync(dem.fd, demBuf, 0, tileBytes, dOff);
        fs.readSync(slope.fd, slopeBuf, 0, tileBytes, sOff);
        fs.readSync(aspect.fd, aspectBuf, 0, tileBytes, aOff);
        tilesProcessed += 1;

        for (let r = r0; r < rMax; r += 1) {
          const rowOff = r * width;
          const tileRowOff = (r - r0) * dem.tileWidth;
          const pxHa = pxHaRow[r];
          for (let c = c0; c < cMax; c += 1) {
            const cid = communeIdx[rowOff + c];
            if (cid === 0) continue;
            const acc = terrainAcc[cid];
            acc.pxCount += 1;
            acc.areaHa += pxHa;

            const ti = tileRowOff + (c - c0);
            const dv = demF32[ti];
            const sv = slopeF32[ti];
            const av = aspectF32[ti];

            if (Number.isFinite(dv) && dv > -1000 && Math.abs(dv) < 1e20) {
              acc.demCount += 1;
              if (dv < acc.demMin) acc.demMin = dv;
              if (dv > acc.demMax) acc.demMax = dv;
              acc.demSum += dv;
              acc.elevHa[classifyElevBin(dv)] += pxHa;
            }

            const validSlope = Number.isFinite(sv) && sv >= 0 && Math.abs(sv) < 1e20 ? sv : null;
            if (validSlope !== null) {
              acc.slopeCount += 1;
              acc.slopeHa += pxHa;
              acc.slopeSum += validSlope;
              acc.slopeBinsHa[classifySlopeBin(validSlope)] += pxHa;
              if (validSlope > 15) acc.slopeGt15Ha += pxHa;
              if (validSlope > 25) acc.slopeGt25Ha += pxHa;
            }

            const validAspect = Number.isFinite(av) && Math.abs(av) < 1e20 ? av : null;
            const aBin = classifyAspectBin(validAspect, validSlope);
            if (aBin >= 0) {
              acc.aspectHa[aBin] += pxHa;
              acc.aspectTotalHa += pxHa;
            }
          }
        }
      }
    }

    console.log(`   -> Đã quét ${tilesProcessed}/${dem.tilesAcross * dem.tilesDown} khối GeoTIFF.`);

    console.log(`4/5 Đang giải nén & thống kê chuỗi rừng ${years[0]}–${years[numYears - 1]} giao với đai cao/độ dốc...`);
    const forestRaw = zlib.inflateSync(fs.readFileSync(path.join(TILES_DIR, 'forest_grid_2017_2025.bin')));
    const forestGrid = new Uint16Array(forestRaw.buffer, forestRaw.byteOffset, width * height);
    const tcRaw = zlib.inflateSync(fs.readFileSync(path.join(TILES_DIR, 'terrain_classes_grid.bin')));
    const tcGrid = new Uint8Array(tcRaw.buffer, tcRaw.byteOffset, width * height);

    const forestAcc = Array.from({ length: nC + 1 }, () =>
      Array.from({ length: numYears }, () => ({
        validHa: 0,
        forestHa: 0,
        lossHa: 0,
        gainHa: 0,
        lossHighSlopeHa: 0,
        byElevHa: new Float64Array(ELEV_LABELS.length),
        bySlopeHa: new Float64Array(SLOPE_LABELS.length)
      }))
    );

    for (let r = 0; r < height; r += 1) {
      const rowOff = r * width;
      const pxHa = pxHaRow[r];
      for (let c = 0; c < width; c += 1) {
        const idx = rowOff + c;
        const cid = communeIdx[idx];
        if (cid === 0) continue;
        const fv = forestGrid[idx];
        if ((fv & 0x8000) === 0) continue;

        const tcVal = tcGrid[idx];
        const eCls = tcVal & 0x0f;
        const sCls = tcVal >> 4;
        const cArr = forestAcc[cid];

        let prevForest = false;
        for (let y = 0; y < numYears; y += 1) {
          const isForest = (fv & (1 << y)) !== 0;
          const fa = cArr[y];
          fa.validHa += pxHa;
          if (isForest) {
            fa.forestHa += pxHa;
            if (eCls > 0 && eCls < ELEV_LABELS.length) fa.byElevHa[eCls] += pxHa;
            if (sCls > 0 && sCls < SLOPE_LABELS.length) fa.bySlopeHa[sCls] += pxHa;
          }
          if (y > 0) {
            if (prevForest && !isForest) {
              fa.lossHa += pxHa;
              if (sCls >= 4) fa.lossHighSlopeHa += pxHa; // độ dốc >= 25°
            } else if (!prevForest && isForest) {
              fa.gainHa += pxHa;
            }
          }
          prevForest = isForest;
        }
      }
    }

    // Tổng hợp & đối chiếu chéo toàn tỉnh
    let sumAreaHa = 0;
    let sumXaKm2 = 0;
    const yearTotals = years.map(() => ({ forest: 0, loss: 0, gain: 0, lossHighSlope: 0 }));
    for (let i = 0; i < nC; i += 1) {
      sumAreaHa += terrainAcc[i + 1].areaHa;
      sumXaKm2 += communes[i].dien_tich_km2;
      for (let y = 0; y < numYears; y += 1) {
        const fa = forestAcc[i + 1][y];
        yearTotals[y].forest += fa.forestHa;
        yearTotals[y].loss += fa.lossHa;
        yearTotals[y].gain += fa.gainHa;
        yearTotals[y].lossHighSlope += fa.lossHighSlopeHa;
      }
    }

    console.log('\n=== ĐỐI CHIẾU TOÀN TỈNH (92 xã) ===');
    console.log(`Tổng diện tích tính từ lưới 15m (cos²lat): ${(sumAreaHa / 100).toFixed(2)} km² | Bảng xa: ${sumXaKm2.toFixed(2)} km² (lệch ${(((sumAreaHa / 100 - sumXaKm2) / sumXaKm2) * 100).toFixed(2)}%)`);
    for (let y = 0; y < numYears; y += 1) {
      const t = yearTotals[y];
      console.log(
        `  ${years[y]}: rừng=${t.forest.toFixed(1)} ha | mất=${t.loss.toFixed(1)} ha (dốc>=25°: ${t.lossHighSlope.toFixed(1)} ha) | tăng=${t.gain.toFixed(1)} ha`
      );
    }

    const summaryPath = path.join(TILES_DIR, 'forest_zones', 'summary.json');
    if (fs.existsSync(summaryPath)) {
      const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
      const ref = summary['2024_2025'];
      const cur = yearTotals[years.indexOf(2025)];
      if (ref && cur) {
        console.log(`So với summary.json (2024->2025): ref loss=${ref.total_loss_ha} ha, gain=${ref.total_gain_ha} ha | calc loss=${cur.loss.toFixed(1)} ha, gain=${cur.gain.toFixed(1)} ha`);
      }
    }

    if (dryRun) {
      console.log(`\n[DRY-RUN] Hoàn tất tính toán trong ${((Date.now() - t0) / 1000).toFixed(1)}s (không ghi CSDL).`);
      return;
    }

    console.log('\n5/5 Đang tạo bảng (nếu chưa có) và nạp dữ liệu trong 1 transaction...');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`
        CREATE TABLE IF NOT EXISTS dia_hinh (
          ma_xa              VARCHAR(20) PRIMARY KEY REFERENCES xa(ma_xa) ON UPDATE CASCADE ON DELETE CASCADE,
          do_cao_min         NUMERIC(8, 2),
          do_cao_max         NUMERIC(8, 2),
          do_cao_tb          NUMERIC(8, 2),
          do_doc_tb          NUMERIC(6, 2),
          pct_doc_15         NUMERIC(6, 2),
          pct_doc_cao        NUMERIC(6, 2),
          phan_bo_dai_cao    JSONB,
          phan_bo_do_doc     JSONB,
          phan_bo_huong_suon JSONB,
          so_pixel           INTEGER,
          dt_tinh_ha         NUMERIC(12, 2),
          updated_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS lop_phu_rung_nam (
          id                   SERIAL PRIMARY KEY,
          ma_xa                VARCHAR(20) NOT NULL REFERENCES xa(ma_xa) ON UPDATE CASCADE ON DELETE CASCADE,
          nam                  INTEGER NOT NULL CHECK (nam BETWEEN 2000 AND 2100),
          dt_rung_ha           NUMERIC(12, 2) NOT NULL DEFAULT 0,
          ty_le_rung_pct       NUMERIC(6, 2) NOT NULL DEFAULT 0,
          dt_mat_rung_ha       NUMERIC(12, 2) NOT NULL DEFAULT 0,
          dt_tang_rung_ha      NUMERIC(12, 2) NOT NULL DEFAULT 0,
          dt_mat_doc_cao_ha    NUMERIC(12, 2) NOT NULL DEFAULT 0,
          phan_bo_theo_dai_cao JSONB,
          phan_bo_theo_do_doc  JSONB,
          updated_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT uq_lop_phu_rung_ma_xa_nam UNIQUE (ma_xa, nam)
        );

        CREATE INDEX IF NOT EXISTS idx_lop_phu_rung_nam_ma_xa ON lop_phu_rung_nam(ma_xa, nam);
      `);

      for (let i = 0; i < nC; i += 1) {
        const c = communes[i];
        const a = terrainAcc[i + 1];
        const demMin = a.demCount > 0 ? round2(a.demMin) : null;
        const demMax = a.demCount > 0 ? round2(a.demMax) : null;
        const demTb = a.demCount > 0 ? round2(a.demSum / a.demCount) : null;
        const slopeTb = a.slopeCount > 0 ? round2(a.slopeSum / a.slopeCount) : null;
        const pct15 = a.slopeHa > 0 ? round2((a.slopeGt15Ha / a.slopeHa) * 100) : null;
        const pct25 = a.slopeHa > 0 ? round2((a.slopeGt25Ha / a.slopeHa) * 100) : null;
        const totalElevHa = a.elevHa.reduce((s, v) => s + v, 0);
        const totalSlopeHa = a.slopeBinsHa.reduce((s, v) => s + v, 0);

        await client.query(
          `
            INSERT INTO dia_hinh (
              ma_xa, do_cao_min, do_cao_max, do_cao_tb, do_doc_tb,
              pct_doc_15, pct_doc_cao, phan_bo_dai_cao, phan_bo_do_doc,
              phan_bo_huong_suon, so_pixel, dt_tinh_ha, updated_at
            )
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12,NOW())
            ON CONFLICT (ma_xa) DO UPDATE SET
              do_cao_min = EXCLUDED.do_cao_min,
              do_cao_max = EXCLUDED.do_cao_max,
              do_cao_tb = EXCLUDED.do_cao_tb,
              do_doc_tb = EXCLUDED.do_doc_tb,
              pct_doc_15 = EXCLUDED.pct_doc_15,
              pct_doc_cao = EXCLUDED.pct_doc_cao,
              phan_bo_dai_cao = EXCLUDED.phan_bo_dai_cao,
              phan_bo_do_doc = EXCLUDED.phan_bo_do_doc,
              phan_bo_huong_suon = EXCLUDED.phan_bo_huong_suon,
              so_pixel = EXCLUDED.so_pixel,
              dt_tinh_ha = EXCLUDED.dt_tinh_ha,
              updated_at = NOW()
          `,
          [
            c.ma_xa,
            demMin,
            demMax,
            demTb,
            slopeTb,
            pct15,
            pct25,
            JSON.stringify(buildDistJson(a.elevHa, ELEV_LABELS, totalElevHa, 1)),
            JSON.stringify(buildDistJson(a.slopeBinsHa, SLOPE_LABELS, totalSlopeHa, 1)),
            JSON.stringify(buildDistJson(a.aspectHa, ASPECT_LABELS, a.aspectTotalHa, 0)),
            a.pxCount,
            round2(a.areaHa)
          ]
        );
      }

      // Batch upsert lop_phu_rung_nam theo từng xã (9 dòng/xã)
      let forestRows = 0;
      for (let i = 0; i < nC; i += 1) {
        const c = communes[i];
        const cArr = forestAcc[i + 1];
        for (let y = 0; y < numYears; y += 1) {
          const fa = cArr[y];
          const pct = fa.validHa > 0 ? round2((fa.forestHa / fa.validHa) * 100) : 0;
          await client.query(
            `
              INSERT INTO lop_phu_rung_nam (
                ma_xa, nam, dt_rung_ha, ty_le_rung_pct,
                dt_mat_rung_ha, dt_tang_rung_ha, dt_mat_doc_cao_ha,
                phan_bo_theo_dai_cao, phan_bo_theo_do_doc, updated_at
              )
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,NOW())
              ON CONFLICT (ma_xa, nam) DO UPDATE SET
                dt_rung_ha = EXCLUDED.dt_rung_ha,
                ty_le_rung_pct = EXCLUDED.ty_le_rung_pct,
                dt_mat_rung_ha = EXCLUDED.dt_mat_rung_ha,
                dt_tang_rung_ha = EXCLUDED.dt_tang_rung_ha,
                dt_mat_doc_cao_ha = EXCLUDED.dt_mat_doc_cao_ha,
                phan_bo_theo_dai_cao = EXCLUDED.phan_bo_theo_dai_cao,
                phan_bo_theo_do_doc = EXCLUDED.phan_bo_theo_do_doc,
                updated_at = NOW()
            `,
            [
              c.ma_xa,
              years[y],
              round2(fa.forestHa),
              pct,
              round2(fa.lossHa),
              round2(fa.gainHa),
              round2(fa.lossHighSlopeHa),
              JSON.stringify(buildForestDistJson(fa.byElevHa, ELEV_LABELS, 1)),
              JSON.stringify(buildForestDistJson(fa.bySlopeHa, SLOPE_LABELS, 1))
            ]
          );
          forestRows += 1;
        }
      }

      await client.query('COMMIT');
      console.log(`[OK] Đã nạp ${nC} dòng vào \`dia_hinh\` và ${forestRows} dòng vào \`lop_phu_rung_nam\` (${((Date.now() - t0) / 1000).toFixed(1)}s).`);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } finally {
    if (dem) fs.closeSync(dem.fd);
    if (slope) fs.closeSync(slope.fd);
    if (aspect) fs.closeSync(aspect.fd);
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[LỖI]', err.message);
  process.exit(1);
});
