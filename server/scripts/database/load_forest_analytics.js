/**
 * Tiền xử lý & nạp bảng phân tích kết hợp "Rừng × Địa hình × Địa danh"
 * (`phan_tich_mat_rung_cap_nam`, 36 cặp năm × 92 xã = 3.312 dòng) vào PostGIS `DATN_TN`.
 *
 * Cách chạy:
 *   node server/scripts/database/load_forest_analytics.js --dry-run   # chỉ tính & đối chiếu
 *   node server/scripts/database/load_forest_analytics.js             # tạo bảng & nạp 1 transaction
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { createPool } = require('../../config/db');
const { buildValidNameCondition } = require('../../utils/placeTables');

const ORIGIN_SHIFT = 20037508.342789244;
const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');
const TILES_DIR = path.join(ROOT_DIR, 'tiles');

const ELEV_LABELS = ['<50', '50-150', '150-300', '300-500', '500-800', '800-1100', '>=1100'];
const SLOPE_LABELS = ['<5', '5-15', '15-25', '25-35', '>=35'];

const ROAD_THRESHOLDS_M = [500, 1000, 2000, 5000];
const ROAD_BIN_KEYS = ['<500m', '500m-1km', '1-2km', '2-5km', '>5km'];

const SETTLEMENT_THRESHOLDS_M = [250, 500, 1000, 2000];
const SETTLEMENT_BIN_KEYS = ['<250m', '250-500m', '500m-1km', '1-2km', '>2km'];

const NO_SEED = 65535;
const INF_D2 = 1e15;

function round2(v) {
  return Math.round(v * 100) / 100;
}

/**
 * Rasterize MultiPolygon/Polygon (EPSG:3857) vào mảng communeIdx bằng scanline even-odd
 * ngay tại tâm pixel (col + 0.5, row + 0.5), tự xử lý vòng ngoài và lỗ thủng.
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

/**
 * Đánh dấu các đoạn LineString/MultiLineString lên seedMask (bước <= 0.5 pixel tránh đứt nét).
 */
function rasterizeLineSeeds(geom, seedMask, meta) {
  if (!geom) return;
  const lines = geom.type === 'LineString'
    ? [geom.coordinates]
    : geom.type === 'MultiLineString'
      ? geom.coordinates
      : [];
  const { width, height, left, top, scaleX, scaleY } = meta;
  const stepMax = Math.min(scaleX, scaleY) * 0.5;

  for (const line of lines) {
    for (let i = 0; i < line.length - 1; i += 1) {
      const [x1, y1] = line[i];
      const [x2, y2] = line[i + 1];
      const segLen = Math.hypot(x2 - x1, y2 - y1);
      const steps = Math.max(1, Math.ceil(segLen / stepMax));
      for (let s = 0; s <= steps; s += 1) {
        const t = s / steps;
        const px = x1 + t * (x2 - x1);
        const py = y1 + t * (y2 - y1);
        const col = Math.floor((px - left) / scaleX);
        const row = Math.floor((top - py) / scaleY);
        if (col >= 0 && col < width && row >= 0 && row < height) {
          seedMask[row * width + col] = 1;
        }
      }
    }
  }
}

/**
 * Tính lưới bin khoảng cách Euclidean 2D chính xác (Felzenszwalb & Huttenlocher, O(W×H)):
 *   - Pass 1 (dọc): lưu khoảng cách dọc nguyên (Uint16, tối đa height <= 65534) để giảm 1/2 RAM.
 *   - Pass 2 (ngang): parabola lower envelope theo từng hàng rồi lượng tử hóa ngay sang Uint8Array.
 */
function computeDistanceBins(width, height, seedMask, pxW, rowCosLat, thresholdsM) {
  const total = width * height;
  const colDy = new Uint16Array(total);

  // Pass 1: quét dọc 2 chiều để lấy |dy| nhỏ nhất tới pixel seed trong từng cột
  for (let r = 0; r < height; r += 1) {
    const rowOff = r * width;
    if (r === 0) {
      for (let c = 0; c < width; c += 1) {
        colDy[c] = seedMask[c] ? 0 : NO_SEED;
      }
    } else {
      const prevOff = rowOff - width;
      for (let c = 0; c < width; c += 1) {
        if (seedMask[rowOff + c]) {
          colDy[rowOff + c] = 0;
        } else {
          const prev = colDy[prevOff + c];
          colDy[rowOff + c] = prev < NO_SEED - 1 ? prev + 1 : NO_SEED;
        }
      }
    }
  }

  for (let r = height - 2; r >= 0; r -= 1) {
    const rowOff = r * width;
    const nextOff = rowOff + width;
    for (let c = 0; c < width; c += 1) {
      const cur = colDy[rowOff + c];
      const next = colDy[nextOff + c];
      if (next < NO_SEED - 1 && next + 1 < cur) {
        colDy[rowOff + c] = next + 1;
      }
    }
  }

  // Pass 2: biến đổi parabola 1D theo từng hàng
  const bins = new Uint8Array(total);
  const f = new Float64Array(width);
  const v = new Int32Array(width);
  const z = new Float64Array(width + 1);
  const numThresholds = thresholdsM.length;
  const threshSqPx = new Float64Array(numThresholds);

  for (let r = 0; r < height; r += 1) {
    const rowOff = r * width;
    const scaleM = pxW * rowCosLat[r];
    for (let t = 0; t < numThresholds; t += 1) {
      const px = thresholdsM[t] / scaleM;
      threshSqPx[t] = px * px;
    }

    let k = -1;
    for (let q = 0; q < width; q += 1) {
      const dy = colDy[rowOff + q];
      if (dy === NO_SEED) {
        f[q] = INF_D2;
        continue;
      }
      const fq = dy * dy;
      f[q] = fq;
      if (k < 0) {
        k = 0;
        v[0] = q;
        z[0] = -Infinity;
        z[1] = Infinity;
        continue;
      }
      let s;
      while (true) {
        const vk = v[k];
        s = ((fq + q * q) - (f[vk] + vk * vk)) / (2 * (q - vk));
        if (k > 0 && s <= z[k]) {
          k -= 1;
        } else {
          break;
        }
      }
      k += 1;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }

    if (k < 0) {
      bins.fill(numThresholds, rowOff, rowOff + width);
      continue;
    }

    let envIdx = 0;
    for (let q = 0; q < width; q += 1) {
      while (z[envIdx + 1] < q) envIdx += 1;
      const vq = v[envIdx];
      const dx = q - vq;
      const d2 = dx * dx + f[vq];
      let b = 0;
      while (b < numThresholds && d2 >= threshSqPx[b]) b += 1;
      bins[rowOff + q] = b;
    }
  }

  return bins;
}

function buildDistMap(arr, keys) {
  const out = {};
  for (let i = 0; i < keys.length; i += 1) {
    out[keys[i]] = round2(arr[i]);
  }
  return out;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const t0 = Date.now();
  const pool = createPool();

  try {
    console.log('1/5 Đang nạp ranh giới 92 xã, trục đường kx_tuyen và điểm dân cư dan_cu (EPSG:3857)...');
    const [xaRes, roadRes, settleRes] = await Promise.all([
      pool.query(`
        SELECT ma_xa, ten_xa,
               ST_AsGeoJSON(ST_Transform(geom, 3857), 2)::jsonb AS geom3857
        FROM xa
        ORDER BY ma_xa ASC
      `),
      pool.query(`
        SELECT ST_AsGeoJSON(ST_Transform(t.geom, 3857), 2)::jsonb AS geom3857
        FROM kx_tuyen t
        WHERE t.geom IS NOT NULL AND ${buildValidNameCondition('t')}
      `),
      pool.query(`
        SELECT ST_X(g3857) AS x, ST_Y(g3857) AS y
        FROM (
          SELECT ST_Transform(t.geom, 3857) AS g3857
          FROM dan_cu t
          WHERE t.geom IS NOT NULL AND ${buildValidNameCondition('t')}
        ) s
      `)
    ]);

    const communes = xaRes.rows;
    if (communes.length === 0) throw new Error('Bảng `xa` chưa có dữ liệu.');
    console.log(`   -> ${communes.length} xã | ${roadRes.rows.length} tuyến kx_tuyen | ${settleRes.rows.length} điểm dan_cu (chỉ lấy tendiadanh hợp lệ).`);

    const fMeta = JSON.parse(fs.readFileSync(path.join(TILES_DIR, 'forest_grid_meta.json'), 'utf8'));
    const tMeta = JSON.parse(fs.readFileSync(path.join(TILES_DIR, 'terrain_classes_meta.json'), 'utf8'));
    if (
      fMeta.width !== tMeta.width
      || fMeta.height !== tMeta.height
      || Math.abs(fMeta.left - tMeta.left) > 1e-3
      || Math.abs(fMeta.top - tMeta.top) > 1e-3
    ) {
      throw new Error('Hai file metadata forest_grid và terrain_classes_grid không khớp lưới.');
    }

    const { width, height, left, top, right, bottom, years } = fMeta;
    const scaleX = (right - left) / width;
    const scaleY = (top - bottom) / height;
    const gridMeta = { width, height, left, top, scaleX, scaleY };
    const total = width * height;
    const numYears = years.length;

    const rowCosLat = new Float64Array(height);
    const pxHaRow = new Float64Array(height);
    const cellAreaM2 = scaleX * scaleY;
    for (let r = 0; r < height; r += 1) {
      const my = top - (r + 0.5) * scaleY;
      const lat = 2 * Math.atan(Math.exp((my / ORIGIN_SHIFT) * Math.PI)) - Math.PI / 2;
      const c = Math.cos(lat);
      rowCosLat[r] = c;
      pxHaRow[r] = (cellAreaM2 * c * c) / 10000;
    }

    console.log(`2/5 Đang tính bản đồ khoảng cách Euclidean 2D (${width}×${height}, 15 m)...`);
    const tEdt = Date.now();
    let seedMask = new Uint8Array(total);
    for (const row of roadRes.rows) {
      rasterizeLineSeeds(row.geom3857, seedMask, gridMeta);
    }
    const roadBins = computeDistanceBins(width, height, seedMask, scaleX, rowCosLat, ROAD_THRESHOLDS_M);
    console.log(`   -> Xong khoảng cách kx_tuyen (${((Date.now() - tEdt) / 1000).toFixed(1)}s).`);

    const tEdt2 = Date.now();
    seedMask.fill(0);
    for (const row of settleRes.rows) {
      const col = Math.floor((row.x - left) / scaleX);
      const r = Math.floor((top - row.y) / scaleY);
      if (col >= 0 && col < width && r >= 0 && r < height) {
        seedMask[r * width + col] = 1;
      }
    }
    const settleBins = computeDistanceBins(width, height, seedMask, scaleX, rowCosLat, SETTLEMENT_THRESHOLDS_M);
    seedMask = null; // giải phóng bộ đệm seed trước khi giải nén lưới rừng
    console.log(`   -> Xong khoảng cách dan_cu (${((Date.now() - tEdt2) / 1000).toFixed(1)}s).`);

    console.log('3/5 Đang gán 92 xã và giải nén lưới rừng + địa hình...');
    const communeIdx = new Uint16Array(total);
    const nC = communes.length;
    for (let i = 0; i < nC; i += 1) {
      rasterizeGeometry(communes[i].geom3857, i + 1, communeIdx, gridMeta);
    }

    const forestRaw = zlib.inflateSync(fs.readFileSync(path.join(TILES_DIR, 'forest_grid_2017_2025.bin')));
    const forestGrid = new Uint16Array(forestRaw.buffer, forestRaw.byteOffset, total);
    const tcRaw = zlib.inflateSync(fs.readFileSync(path.join(TILES_DIR, 'terrain_classes_grid.bin')));
    const tcGrid = new Uint8Array(tcRaw.buffer, tcRaw.byteOffset, total);

    // Lập danh sách 36 cặp năm (2017 <= from < to <= 2025)
    const pairs = [];
    for (let i = 0; i < numYears; i += 1) {
      for (let j = i + 1; j < numYears; j += 1) {
        pairs.push({
          idx: pairs.length,
          fromIdx: i,
          toIdx: j,
          fromBit: 1 << i,
          toBit: 1 << j,
          fromYear: years[i],
          toYear: years[j]
        });
      }
    }
    const nP = pairs.length;
    const allBitsMask = (1 << numYears) - 1;

    // Cấp phát bộ tích lũy TypedArray cho nP × nC (gọn & nhanh)
    const nSlots = nP * nC;
    const lossHaArr = new Float64Array(nSlots);
    const gainHaArr = new Float64Array(nSlots);
    const pVeryHighArr = new Float64Array(nSlots);
    const pHighArr = new Float64Array(nSlots);
    const matrixArr = new Float64Array(nSlots * 35); // 7 × 5
    const roadDistArr = new Float64Array(nSlots * 5);
    const settleDistArr = new Float64Array(nSlots * 5);

    console.log(`4/5 Đang quét ${nP} cặp năm × ${nC} xã trên ${width}×${height} pixel...`);
    const tScan = Date.now();
    let changedPixels = 0;
    let unclassifiedLoss2017_2025 = 0;
    const pair2017_2025Idx = pairs.findIndex((p) => p.fromYear === 2017 && p.toYear === 2025);

    for (let r = 0; r < height; r += 1) {
      const rowOff = r * width;
      const pxHa = pxHaRow[r];
      for (let c = 0; c < width; c += 1) {
        const idx = rowOff + c;
        const cid = communeIdx[idx];
        if (cid === 0) continue;
        const fv = forestGrid[idx];
        if ((fv & 0x8000) === 0) continue;

        const yearBits = fv & allBitsMask;
        // Bỏ qua nhanh pixel không đổi qua toàn bộ 9 năm
        if (yearBits === 0 || yearBits === allBitsMask) continue;
        changedPixels += 1;

        const tc = tcGrid[idx];
        const eCls = tc & 0x0f;
        const sCls = tc >> 4;
        const hasTerrain = eCls >= 1 && eCls <= 7 && sCls >= 1 && sCls <= 5;
        const matCellOff = hasTerrain ? (eCls - 1) * 5 + (sCls - 1) : -1;
        const isSteep = sCls >= 4;
        const isHigh = eCls >= 5;
        const rBin = roadBins[idx];
        const sBin = settleBins[idx];
        const cOffset = cid - 1;

        for (let p = 0; p < nP; p += 1) {
          const pair = pairs[p];
          const fromOn = (yearBits & pair.fromBit) !== 0;
          const toOn = (yearBits & pair.toBit) !== 0;
          if (fromOn === toOn) continue;

          const slot = p * nC + cOffset;
          if (fromOn) {
            lossHaArr[slot] += pxHa;
            if (isSteep && isHigh) pVeryHighArr[slot] += pxHa;
            else if (isSteep || isHigh) pHighArr[slot] += pxHa;
            if (matCellOff >= 0) matrixArr[slot * 35 + matCellOff] += pxHa;
            else if (p === pair2017_2025Idx) unclassifiedLoss2017_2025 += 1;
            roadDistArr[slot * 5 + rBin] += pxHa;
            settleDistArr[slot * 5 + sBin] += pxHa;
          } else {
            gainHaArr[slot] += pxHa;
          }
        }
      }
    }
    console.log(`   -> Đã xử lý ${changedPixels.toLocaleString('vi-VN')} pixel biến động (${((Date.now() - tScan) / 1000).toFixed(1)}s).`);

    // Đối chiếu cặp 2017 -> 2025
    if (pair2017_2025Idx >= 0) {
      let totLoss = 0;
      let totGain = 0;
      let totVeryHigh = 0;
      let totHigh = 0;
      let totSteep = 0;
      let totElev500 = 0;
      let totMat = 0;
      const totRoad = new Float64Array(5);
      const totSettle = new Float64Array(5);

      for (let i = 0; i < nC; i += 1) {
        const slot = pair2017_2025Idx * nC + i;
        totLoss += lossHaArr[slot];
        totGain += gainHaArr[slot];
        totVeryHigh += pVeryHighArr[slot];
        totHigh += pHighArr[slot];
        for (let e = 0; e < 7; e += 1) {
          for (let s = 0; s < 5; s += 1) {
            const v = matrixArr[slot * 35 + e * 5 + s];
            totMat += v;
            if (s >= 3) totSteep += v;
            if (e >= 4) totElev500 += v;
          }
        }
        for (let b = 0; b < 5; b += 1) {
          totRoad[b] += roadDistArr[slot * 5 + b];
          totSettle[b] += settleDistArr[slot * 5 + b];
        }
      }

      const roadSum = totRoad.reduce((a, b) => a + b, 0);
      const settleSum = totSettle.reduce((a, b) => a + b, 0);
      console.log('\n=== ĐỐI CHIẾU TOÀN TỈNH (2017 → 2025, 92 xã) ===');
      console.log(`Mất ròng: ${totLoss.toFixed(1)} ha | Tăng ròng: ${totGain.toFixed(1)} ha`);
      console.log(`Tổng ô ma trận: ${totMat.toFixed(1)} ha (pixel thiếu địa hình: ${unclassifiedLoss2017_2025})`);
      console.log(`Dốc ≥25°: ${totSteep.toFixed(1)} ha (${((totSteep / totLoss) * 100).toFixed(1)}%) | Cao ≥500m: ${totElev500.toFixed(1)} ha (${((totElev500 / totLoss) * 100).toFixed(1)}%)`);
      console.log(`Ưu tiên Rất cao (≥25° & ≥500m): ${totVeryHigh.toFixed(1)} ha (${((totVeryHigh / totLoss) * 100).toFixed(1)}%) | Cao (chỉ 1 ĐK): ${totHigh.toFixed(1)} ha (${((totHigh / totLoss) * 100).toFixed(1)}%)`);
      console.log(`Khoảng cách kx_tuyen (tổng=${roadSum.toFixed(1)} ha):`, ROAD_BIN_KEYS.map((k, i) => `${k}=${totRoad[i].toFixed(1)}`).join(', '));
      console.log(`Khoảng cách dan_cu   (tổng=${settleSum.toFixed(1)} ha):`, SETTLEMENT_BIN_KEYS.map((k, i) => `${k}=${totSettle[i].toFixed(1)}`).join(', '));
    }

    if (dryRun) {
      console.log(`\n[DRY-RUN] Hoàn tất trong ${((Date.now() - t0) / 1000).toFixed(1)}s (không ghi CSDL).`);
      return;
    }

    console.log('\n5/5 Đang tạo bảng `phan_tich_mat_rung_cap_nam` và nạp 3.312 dòng trong 1 transaction...');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`
        CREATE TABLE IF NOT EXISTS phan_tich_mat_rung_cap_nam (
          nam_dau               INTEGER NOT NULL CHECK (nam_dau BETWEEN 2000 AND 2100),
          nam_cuoi              INTEGER NOT NULL CHECK (nam_cuoi BETWEEN 2000 AND 2100 AND nam_cuoi > nam_dau),
          ma_xa                 VARCHAR(20) NOT NULL REFERENCES xa(ma_xa) ON UPDATE CASCADE ON DELETE CASCADE,
          dt_mat_rong_ha        NUMERIC(12, 2) NOT NULL DEFAULT 0,
          dt_tang_rong_ha       NUMERIC(12, 2) NOT NULL DEFAULT 0,
          dt_uu_tien_rat_cao_ha NUMERIC(12, 2) NOT NULL DEFAULT 0,
          dt_uu_tien_cao_ha     NUMERIC(12, 2) NOT NULL DEFAULT 0,
          ma_tran_doc_cao       JSONB NOT NULL,
          phan_bo_kc_duong      JSONB NOT NULL,
          phan_bo_kc_dan_cu     JSONB NOT NULL,
          updated_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (nam_dau, nam_cuoi, ma_xa)
        );
        CREATE INDEX IF NOT EXISTS idx_ptmr_pair ON phan_tich_mat_rung_cap_nam (nam_dau, nam_cuoi);
      `);

      const BATCH_SIZE = 100;
      const rowsToInsert = [];
      for (let p = 0; p < nP; p += 1) {
        const pair = pairs[p];
        for (let i = 0; i < nC; i += 1) {
          const slot = p * nC + i;
          const matrix = Array.from({ length: 7 }, (_, e) =>
            Array.from({ length: 5 }, (__, s) => round2(matrixArr[slot * 35 + e * 5 + s]))
          );
          const roadSub = roadDistArr.subarray(slot * 5, slot * 5 + 5);
          const settleSub = settleDistArr.subarray(slot * 5, slot * 5 + 5);

          rowsToInsert.push([
            pair.fromYear,
            pair.toYear,
            communes[i].ma_xa,
            round2(lossHaArr[slot]),
            round2(gainHaArr[slot]),
            round2(pVeryHighArr[slot]),
            round2(pHighArr[slot]),
            JSON.stringify(matrix),
            JSON.stringify(buildDistMap(roadSub, ROAD_BIN_KEYS)),
            JSON.stringify(buildDistMap(settleSub, SETTLEMENT_BIN_KEYS))
          ]);
        }
      }

      for (let off = 0; off < rowsToInsert.length; off += BATCH_SIZE) {
        const chunk = rowsToInsert.slice(off, off + BATCH_SIZE);
        const placeholders = [];
        const params = [];
        for (let j = 0; j < chunk.length; j += 1) {
          const base = j * 10;
          placeholders.push(
            `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8}::jsonb,$${base + 9}::jsonb,$${base + 10}::jsonb,NOW())`
          );
          params.push(...chunk[j]);
        }
        await client.query(
          `
            INSERT INTO phan_tich_mat_rung_cap_nam (
              nam_dau, nam_cuoi, ma_xa, dt_mat_rong_ha, dt_tang_rong_ha,
              dt_uu_tien_rat_cao_ha, dt_uu_tien_cao_ha,
              ma_tran_doc_cao, phan_bo_kc_duong, phan_bo_kc_dan_cu, updated_at
            )
            VALUES ${placeholders.join(',')}
            ON CONFLICT (nam_dau, nam_cuoi, ma_xa) DO UPDATE SET
              dt_mat_rong_ha = EXCLUDED.dt_mat_rong_ha,
              dt_tang_rong_ha = EXCLUDED.dt_tang_rong_ha,
              dt_uu_tien_rat_cao_ha = EXCLUDED.dt_uu_tien_rat_cao_ha,
              dt_uu_tien_cao_ha = EXCLUDED.dt_uu_tien_cao_ha,
              ma_tran_doc_cao = EXCLUDED.ma_tran_doc_cao,
              phan_bo_kc_duong = EXCLUDED.phan_bo_kc_duong,
              phan_bo_kc_dan_cu = EXCLUDED.phan_bo_kc_dan_cu,
              updated_at = NOW()
          `,
          params
        );
      }

      await client.query('COMMIT');
      console.log(`[OK] Đã nạp ${rowsToInsert.length} dòng vào \`phan_tich_mat_rung_cap_nam\` (${((Date.now() - t0) / 1000).toFixed(1)}s).`);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[LỖI]', err);
    process.exit(1);
  });
}

module.exports = {
  ELEV_LABELS,
  SLOPE_LABELS,
  ROAD_THRESHOLDS_M,
  ROAD_BIN_KEYS,
  SETTLEMENT_THRESHOLDS_M,
  SETTLEMENT_BIN_KEYS,
  computeDistanceBins,
  rasterizeLineSeeds
};
