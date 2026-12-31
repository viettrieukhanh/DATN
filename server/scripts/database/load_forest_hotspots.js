/**
 * Tiền xử lý & nạp bảng vùng biến động rừng nổi bật (`diem_nong_mat_rung`) cho 36 cặp năm
 * (2017 <= from < to <= 2025) gồm cả `loss` (mất rừng lớn) và `gain` (trồng/tăng rừng lớn)
 * kèm tọa độ tâm nội thất và chỉ số địa hình.
 *
 * Cách chạy:
 *   node server/scripts/database/load_forest_hotspots.js --dry-run
 *   node server/scripts/database/load_forest_hotspots.js
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { createPool } = require('../../config/db');

const ORIGIN_SHIFT = 20037508.342789244;
const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');
const TILES_DIR = path.join(ROOT_DIR, 'tiles');
const ZONES_DIR = path.join(TILES_DIR, 'forest_zones');

const ELEV_BAND_LABELS = ['', '< 50 m', '50–150 m', '150–300 m', '300–500 m', '500–800 m', '800–1100 m', '≥ 1100 m'];
const SLOPE_BAND_LABELS = ['', '< 5°', '5–15°', '15–25°', '25–35°', '≥ 35°'];

function round1(v) {
  return Math.round(v * 10) / 10;
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

function lonLatToMercator(lng, lat) {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const mx = (lng * ORIGIN_SHIFT) / 180.0;
  const my = Math.log(Math.tan(((90.0 + clampedLat) * Math.PI) / 360.0)) * (ORIGIN_SHIFT / Math.PI);
  return [mx, my];
}

function mercatorToLonLat(mx, my) {
  const lon = Number(((mx / ORIGIN_SHIFT) * 180.0).toFixed(6));
  const latRad = 2.0 * Math.atan(Math.exp((my / ORIGIN_SHIFT) * Math.PI)) - Math.PI / 2.0;
  const lat = Number(((latRad * 180.0) / Math.PI).toFixed(6));
  return [lon, lat];
}

/**
 * Rasterize MultiPolygon/Polygon (EPSG:3857) vào mảng communeIdx bằng scanline even-odd.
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
 * Quét pixel lưới 15 m bên trong 1 khoảnh mất rừng WGS84 (scanline even-odd), trả về xã chủ đạo,
 * phân cấp nguy cơ địa hình và 1 điểm neo nội thất chắc chắn nằm trong khoảnh (kể cả đa giác lõm).
 */
function analyzeZonePolygon(geom, areaHa, communeIdx, tcGrid, pxHaRow, meta) {
  const polygons = geom.type === 'Polygon'
    ? [geom.coordinates]
    : geom.type === 'MultiPolygon'
      ? geom.coordinates
      : [];
  const { width, height, left, top, scaleX, scaleY } = meta;

  const commCounts = new Map();
  const elevHa = new Float64Array(ELEV_BAND_LABELS.length);
  const slopeHa = new Float64Array(SLOPE_BAND_LABELS.length);
  let totalHa = 0;
  let steepHa = 0;
  let highElevHa = 0;
  let veryHighHa = 0;
  let priorityHa = 0;
  let pxCount = 0;
  let sumX = 0;
  let sumY = 0;

  // Lưu mẫu các pixel nội thất để chọn pixel gần tâm nhất (tối đa ~400 ứng viên, rất nhanh)
  const samples = [];
  const xs = [];

  for (const poly of polygons) {
    let minY = Infinity;
    let maxY = -Infinity;
    const edges = [];

    for (const ring of poly) {
      if (!Array.isArray(ring) || ring.length < 4) continue;
      let prev = lonLatToMercator(ring[0][0], ring[0][1]);
      for (let i = 1; i < ring.length; i += 1) {
        const cur = lonLatToMercator(ring[i][0], ring[i][1]);
        const x1 = prev[0];
        const y1 = prev[1];
        const x2 = cur[0];
        const y2 = cur[1];
        prev = cur;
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

    for (let r = rStart; r <= rEnd; r += 1) {
      const py = top - (r + 0.5) * scaleY;
      xs.length = 0;
      for (let e = 0; e < edges.length; e += 6) {
        if (py < edges[e + 4] || py >= edges[e + 5]) continue;
        xs.push(edges[e] + ((py - edges[e + 1]) * (edges[e + 2] - edges[e])) / (edges[e + 3] - edges[e + 1]));
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);

      const rowOff = r * width;
      const cellHa = pxHaRow[r];
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const cStart = Math.max(0, Math.ceil((xs[k] - left) / scaleX - 0.5));
        const cEnd = Math.min(width - 1, Math.floor((xs[k + 1] - left) / scaleX - 0.5));
        for (let c = cStart; c <= cEnd; c += 1) {
          const idx = rowOff + c;
          const cid = communeIdx[idx];
          if (cid > 0) commCounts.set(cid, (commCounts.get(cid) || 0) + 1);
          const tc = tcGrid[idx];
          const eCls = tc & 0x0f;
          const sCls = tc >> 4;
          if (eCls > 0 && eCls < ELEV_BAND_LABELS.length) elevHa[eCls] += cellHa;
          if (sCls > 0 && sCls < SLOPE_BAND_LABELS.length) slopeHa[sCls] += cellHa;
          const isSteep = sCls >= 4;
          const isHigh = eCls >= 5;
          if (isSteep) steepHa += cellHa;
          if (isHigh) highElevHa += cellHa;
          if (isSteep && isHigh) veryHighHa += cellHa;
          if (isSteep || isHigh) priorityHa += cellHa;
          totalHa += cellHa;
          pxCount += 1;
          sumX += c;
          sumY += r;
          if (samples.length < 400 || (pxCount & 7) === 0) {
            if (samples.length < 600) samples.push([c, r]);
            else samples[pxCount % 600] = [c, r];
          }
        }
      }
    }
  }

  if (pxCount === 0 || commCounts.size === 0 || totalHa <= 0) return null;

  let bestCid = 0;
  let bestCnt = 0;
  for (const [cid, cnt] of commCounts.entries()) {
    if (cnt > bestCnt) {
      bestCnt = cnt;
      bestCid = cid;
    }
  }

  const avgC = sumX / pxCount;
  const avgR = sumY / pxCount;
  let anchor = samples[0];
  let bestDist2 = Infinity;
  for (const pt of samples) {
    const d2 = (pt[0] - avgC) ** 2 + (pt[1] - avgR) ** 2;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      anchor = pt;
    }
  }
  const [lng, lat] = mercatorToLonLat(left + (anchor[0] + 0.5) * scaleX, top - (anchor[1] + 0.5) * scaleY);

  let domElevIdx = 0;
  for (let i = 1; i < ELEV_BAND_LABELS.length; i += 1) {
    if (elevHa[i] > elevHa[domElevIdx]) domElevIdx = i;
  }
  let domSlopeIdx = 0;
  for (let i = 1; i < SLOPE_BAND_LABELS.length; i += 1) {
    if (slopeHa[i] > slopeHa[domSlopeIdx]) domSlopeIdx = i;
  }

  const finalArea = Number(areaHa) > 0 ? Number(areaHa) : totalHa;

  return {
    cid: bestCid,
    lng,
    lat,
    area_ha: round2(finalArea),
    priority_level: 'thuong',
    priority_ha: 0,
    very_high_ha: 0,
    steep_pct: round1((steepHa / totalHa) * 100),
    high_elev_pct: round1((highElevHa / totalHa) * 100),
    dominant_elev_band: domElevIdx > 0 ? ELEV_BAND_LABELS[domElevIdx] : null,
    dominant_slope_band: domSlopeIdx > 0 ? SLOPE_BAND_LABELS[domSlopeIdx] : null
  };
}

function cmpArea(a, b) {
  return b.area_ha - a.area_ha;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const t0 = Date.now();
  const pool = createPool();

  try {
    console.log('1/3 Đang nạp ranh giới 92 xã và lưới địa hình 15 m...');
    const { rows: communes } = await pool.query(`
      SELECT ma_xa, ten_xa,
             ST_AsGeoJSON(ST_Transform(geom, 3857), 2)::jsonb AS geom3857
      FROM xa
      ORDER BY ma_xa ASC
    `);
    if (communes.length === 0) throw new Error('Bảng `xa` chưa có dữ liệu.');

    const tMeta = JSON.parse(fs.readFileSync(path.join(TILES_DIR, 'terrain_classes_meta.json'), 'utf8'));
    const fMeta = JSON.parse(fs.readFileSync(path.join(TILES_DIR, 'forest_grid_meta.json'), 'utf8'));
    const { width, height, left, top, right, bottom } = tMeta;
    const scaleX = (right - left) / width;
    const scaleY = (top - bottom) / height;
    const gridMeta = { width, height, left, top, scaleX, scaleY };

    const pxHaRow = new Float64Array(height);
    const cellAreaM2 = scaleX * scaleY;
    for (let r = 0; r < height; r += 1) {
      const my = top - (r + 0.5) * scaleY;
      const lat = 2 * Math.atan(Math.exp((my / ORIGIN_SHIFT) * Math.PI)) - Math.PI / 2;
      const c = Math.cos(lat);
      pxHaRow[r] = (cellAreaM2 * c * c) / 10000;
    }

    const communeIdx = new Uint16Array(width * height);
    for (let i = 0; i < communes.length; i += 1) {
      rasterizeGeometry(communes[i].geom3857, i + 1, communeIdx, gridMeta);
    }
    const tcRaw = zlib.inflateSync(fs.readFileSync(path.join(TILES_DIR, 'terrain_classes_grid.bin')));
    const tcGrid = new Uint8Array(tcRaw.buffer, tcRaw.byteOffset, width * height);

    const years = fMeta.years;
    const pairs = [];
    for (let i = 0; i < years.length; i += 1) {
      for (let j = i + 1; j < years.length; j += 1) {
        pairs.push([years[i], years[j]]);
      }
    }

    console.log(`2/3 Đang lọc Top khoảnh mất rừng lớn & trồng rừng lớn cho ${pairs.length} cặp năm...`);
    const allHotspots = [];
    let totalLossSelected = 0;
    let totalGainSelected = 0;

    for (const [fromY, toY] of pairs) {
      const gzPath = path.join(ZONES_DIR, `${fromY}_${toY}.geojson.gz`);
      if (!fs.existsSync(gzPath)) continue;
      const fc = JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8'));
      const buckets = { loss: [], gain: [] };

      for (const feat of fc.features || []) {
        const kind = feat?.properties?.kind;
        if (kind !== 'loss' && kind !== 'gain') continue;
        if (!feat.geometry) continue;
        const info = analyzeZonePolygon(feat.geometry, feat.properties.area_ha, communeIdx, tcGrid, pxHaRow, gridMeta);
        if (!info) continue;
        buckets[kind].push({
          fid: `${kind}:${feat.id}`,
          kind,
          from: fromY,
          to: toY,
          ma_xa: communes[info.cid - 1].ma_xa,
          ten_xa: communes[info.cid - 1].ten_xa,
          nearest: null,
          nearest_summary: null,
          ...info
        });
      }

      for (const kind of ['loss', 'gain']) {
        const candidates = buckets[kind];
        const selectedIds = new Set();
        const addTop = (arr, n) => {
          for (let i = 0; i < Math.min(n, arr.length); i += 1) {
            selectedIds.add(arr[i].fid);
          }
        };

        // Chọn Top 25 toàn tỉnh và Top 5 mỗi xã theo diện tích giảm dần
        addTop([...candidates].sort(cmpArea), 25);

        const byCommune = new Map();
        for (const c of candidates) {
          let list = byCommune.get(c.ma_xa);
          if (!list) {
            list = [];
            byCommune.set(c.ma_xa, list);
          }
          list.push(c);
        }
        for (const list of byCommune.values()) {
          addTop([...list].sort(cmpArea), 5);
        }

        for (const c of candidates) {
          if (selectedIds.has(c.fid)) {
            allHotspots.push(c);
            if (kind === 'loss') totalLossSelected += 1;
            else totalGainSelected += 1;
          }
        }
      }
    }
    console.log(`   -> Đã chọn ${allHotspots.length.toLocaleString('vi-VN')} khoảnh (loss=${totalLossSelected.toLocaleString('vi-VN')}, gain=${totalGainSelected.toLocaleString('vi-VN')}) (${((Date.now() - t0) / 1000).toFixed(1)}s).`);

    for (const kind of ['loss', 'gain']) {
      const demo = allHotspots
        .filter((h) => h.from === 2017 && h.to === 2025 && h.kind === kind)
        .sort(cmpArea)
        .slice(0, 5);
      console.log(`\n=== TOP 5 KHOẢNH ${kind === 'loss' ? 'MẤT RỪNG' : 'TRỒNG/TĂNG RỪNG'} LỚN (2017 → 2025) ===`);
      for (let i = 0; i < demo.length; i += 1) {
        const h = demo[i];
        console.log(`  #${i + 1} ${h.area_ha} ha | ${h.ten_xa} | (${h.lng}, ${h.lat}) | ${h.dominant_elev_band || '—'} · ${h.dominant_slope_band || '—'}`);
      }
    }

    if (dryRun) {
      console.log(`\n[DRY-RUN] Hoàn tất trong ${((Date.now() - t0) / 1000).toFixed(1)}s (không ghi CSDL).`);
      return;
    }

    console.log('\n3/3 Đang cập nhật bảng `diem_nong_mat_rung` và nạp dữ liệu trong 1 transaction...');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`
        CREATE TABLE IF NOT EXISTS diem_nong_mat_rung (
          id                  SERIAL PRIMARY KEY,
          nam_dau             INTEGER NOT NULL CHECK (nam_dau BETWEEN 2000 AND 2100),
          nam_cuoi            INTEGER NOT NULL CHECK (nam_cuoi BETWEEN 2000 AND 2100 AND nam_cuoi > nam_dau),
          kind                VARCHAR(8) NOT NULL DEFAULT 'loss' CHECK (kind IN ('loss', 'gain')),
          ma_xa               VARCHAR(20) NOT NULL REFERENCES xa(ma_xa) ON UPDATE CASCADE ON DELETE CASCADE,
          lng                 DOUBLE PRECISION NOT NULL,
          lat                 DOUBLE PRECISION NOT NULL,
          area_ha             NUMERIC(10, 2) NOT NULL,
          priority_level      VARCHAR(16) NOT NULL CHECK (priority_level IN ('rat_cao', 'cao', 'thuong')),
          priority_ha         NUMERIC(10, 2) NOT NULL DEFAULT 0,
          very_high_ha        NUMERIC(10, 2) NOT NULL DEFAULT 0,
          steep_pct           NUMERIC(5, 1) NOT NULL DEFAULT 0,
          high_elev_pct       NUMERIC(5, 1) NOT NULL DEFAULT 0,
          dominant_elev_band  VARCHAR(32),
          dominant_slope_band VARCHAR(32),
          nearest             JSONB,
          nearest_summary     TEXT,
          updated_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        ALTER TABLE diem_nong_mat_rung
          ADD COLUMN IF NOT EXISTS kind VARCHAR(8) NOT NULL DEFAULT 'loss' CHECK (kind IN ('loss', 'gain'));
        CREATE INDEX IF NOT EXISTS idx_dnmr_pair_kind_area ON diem_nong_mat_rung (nam_dau, nam_cuoi, kind, area_ha DESC);
        CREATE INDEX IF NOT EXISTS idx_dnmr_pair_kind_xa ON diem_nong_mat_rung (nam_dau, nam_cuoi, kind, ma_xa);
      `);
      await client.query('TRUNCATE TABLE diem_nong_mat_rung RESTART IDENTITY');

      const BATCH_SIZE = 200;
      for (let off = 0; off < allHotspots.length; off += BATCH_SIZE) {
        const chunk = allHotspots.slice(off, off + BATCH_SIZE);
        const placeholders = [];
        const params = [];
        for (let j = 0; j < chunk.length; j += 1) {
          const h = chunk[j];
          const b = j * 16;
          placeholders.push(
            `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10},$${b + 11},$${b + 12},$${b + 13},$${b + 14},$${b + 15}::jsonb,$${b + 16},NOW())`
          );
          params.push(
            h.from,
            h.to,
            h.kind,
            h.ma_xa,
            h.lng,
            h.lat,
            h.area_ha,
            h.priority_level,
            h.priority_ha,
            h.very_high_ha,
            h.steep_pct,
            h.high_elev_pct,
            h.dominant_elev_band,
            h.dominant_slope_band,
            null,
            null
          );
        }
        await client.query(
          `
            INSERT INTO diem_nong_mat_rung (
              nam_dau, nam_cuoi, kind, ma_xa, lng, lat, area_ha,
              priority_level, priority_ha, very_high_ha, steep_pct, high_elev_pct,
              dominant_elev_band, dominant_slope_band, nearest, nearest_summary, updated_at
            )
            VALUES ${placeholders.join(',')}
          `,
          params
        );
      }

      await client.query('COMMIT');
      console.log(`[OK] Đã nạp ${allHotspots.length.toLocaleString('vi-VN')} khoảnh (loss/gain) vào \`diem_nong_mat_rung\` (${((Date.now() - t0) / 1000).toFixed(1)}s).`);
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

module.exports = { analyzeZonePolygon };
