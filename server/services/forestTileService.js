const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const zlib = require('zlib');

const inflateAsync = promisify(zlib.inflate);
const deflateAsync = promisify(zlib.deflate);

const TILE_SIZE = 256;
const PADDED_SIZE = TILE_SIZE + 2;
const PIXEL_COUNT = TILE_SIZE * TILE_SIZE;
const ORIGIN_SHIFT = 20037508.342789244;
const MAX_INSPECT_PIXELS = 400000;
const MAX_PNG_CACHE = 1000;
const MISSING_RETRY_MS = 30 * 1000;
const TILES_ROOT = path.resolve(__dirname, '../../tiles');
const GRID_BIN_PATH = path.join(TILES_ROOT, 'forest_grid_2017_2025.bin');
const GRID_META_PATH = path.join(TILES_ROOT, 'forest_grid_meta.json');
const TERRAIN_CLASSES_BIN_PATH = path.join(TILES_ROOT, 'terrain_classes_grid.bin');
const TERRAIN_CLASSES_META_PATH = path.join(TILES_ROOT, 'terrain_classes_meta.json');

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// Bảng CRC32 dự phòng nếu phiên bản Node không có zlib.crc32
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  if (typeof zlib.crc32 === 'function') {
    return zlib.crc32(buf) >>> 0;
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.allocUnsafe(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

const IHDR_CHUNK = (() => {
  const data = Buffer.allocUnsafe(13);
  data.writeUInt32BE(TILE_SIZE, 0);
  data.writeUInt32BE(TILE_SIZE, 4);
  data[8] = 8; // bit depth
  data[9] = 3; // indexed-color (palette)
  data[10] = 0; // compression
  data[11] = 0; // filter
  data[12] = 0; // interlace
  return makeChunk('IHDR', data);
})();

// Palette:
// 0 = trong suốt, 1 = rừng xanh (#15803d), 2 = mất rừng (#ef4444), 3 = bổ sung (#06b6d4),
// 4 = viền mất rừng (#450a0a), 5 = viền bổ sung (#082f49)
const PLTE_CHUNK = makeChunk('PLTE', Buffer.from([
  0, 0, 0,
  21, 128, 61,
  239, 68, 68,
  6, 182, 212,
  69, 10, 10,
  8, 47, 73
]));

const TRNS_CHUNK = makeChunk('tRNS', Buffer.from([0, 215, 228, 222, 248, 248]));

const ELEV_BAND_LABELS = ['', '< 50 m', '50–150 m', '150–300 m', '300–500 m', '500–800 m', '800–1100 m', '≥ 1100 m'];
const SLOPE_BAND_LABELS = ['', '< 5°', '5–15°', '15–25°', '25–35°', '≥ 35°'];

// 24 hướng trong bán kính Chebyshev <= 2 pixel (8-láng giềng chéo + bắc cầu qua khe 1 pixel = 15 m)
const PATCH_NEIGHBOR_OFFSETS = (() => {
  const arr = [];
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      if (dx !== 0 || dy !== 0) arr.push([dx, dy]);
    }
  }
  return arr;
})();

// Palette đai cao DEM (khớp colorize_elevation_bands & Terrain3DPanel)
const ELEVATION_PLTE_CHUNK = makeChunk('PLTE', Buffer.from([
  0, 0, 0,
  59, 157, 111,
  120, 198, 121,
  217, 240, 163,
  254, 224, 139,
  253, 174, 97,
  244, 109, 67,
  165, 0, 38
]));
const ELEVATION_TRNS_CHUNK = makeChunk('tRNS', Buffer.from([0, 200, 200, 205, 210, 215, 220, 225]));

// Palette phân cấp độ dốc (khớp colorize_slope & Terrain3DPanel)
const SLOPE_PLTE_CHUNK = makeChunk('PLTE', Buffer.from([
  0, 0, 0,
  34, 197, 94,
  234, 179, 8,
  249, 115, 22,
  239, 68, 68,
  147, 51, 234
]));
const SLOPE_TRNS_CHUNK = makeChunk('tRNS', Buffer.from([0, 190, 200, 215, 225, 230]));

const IEND_CHUNK = makeChunk('IEND', Buffer.alloc(0));

function buildRawIndexedBuffer(indices) {
  const stride = TILE_SIZE + 1;
  const raw = Buffer.alloc(TILE_SIZE * stride);
  for (let row = 0; row < TILE_SIZE; row += 1) {
    const srcOffset = row * TILE_SIZE;
    const dstOffset = row * stride;
    raw[dstOffset] = 0;
    Buffer.from(indices.buffer, indices.byteOffset + srcOffset, TILE_SIZE).copy(raw, dstOffset + 1);
  }
  return raw;
}

function encodeIndexedPng(indices, plteChunk = PLTE_CHUNK, trnsChunk = TRNS_CHUNK) {
  const compressed = zlib.deflateSync(buildRawIndexedBuffer(indices), { level: 4 });
  const idatChunk = makeChunk('IDAT', compressed);
  return Buffer.concat([PNG_SIGNATURE, IHDR_CHUNK, plteChunk, trnsChunk, idatChunk, IEND_CHUNK]);
}

async function encodeIndexedPngAsync(indices, plteChunk = PLTE_CHUNK, trnsChunk = TRNS_CHUNK) {
  const compressed = await deflateAsync(buildRawIndexedBuffer(indices), { level: 4 });
  const idatChunk = makeChunk('IDAT', compressed);
  return Buffer.concat([PNG_SIGNATURE, IHDR_CHUNK, plteChunk, trnsChunk, idatChunk, IEND_CHUNK]);
}

const EMPTY_PNG = encodeIndexedPng(new Uint8Array(PIXEL_COUNT));

const pngCache = new Map();

function getCachedPng(key) {
  if (!pngCache.has(key)) return undefined;
  const val = pngCache.get(key);
  pngCache.delete(key);
  pngCache.set(key, val);
  return val;
}

function setCachedPng(key, buf) {
  if (pngCache.has(key)) pngCache.delete(key);
  else if (pngCache.size >= MAX_PNG_CACHE) {
    const oldest = pngCache.keys().next().value;
    pngCache.delete(oldest);
  }
  pngCache.set(key, buf);
}

let cachedGridState = null;
let gridMissingRetryAt = 0;
let gridInflight = null;

let cachedTerrainClassesState = null;
let terrainMissingRetryAt = 0;
let terrainInflight = null;

async function loadTerrainClassesGrid() {
  if (cachedTerrainClassesState) return cachedTerrainClassesState;
  if (Date.now() < terrainMissingRetryAt) return null;
  if (terrainInflight) return terrainInflight;

  if (!fs.existsSync(TERRAIN_CLASSES_BIN_PATH) || !fs.existsSync(TERRAIN_CLASSES_META_PATH)) {
    terrainMissingRetryAt = Date.now() + MISSING_RETRY_MS;
    return null;
  }

  terrainInflight = (async () => {
    const [metaRaw, compressed] = await Promise.all([
      fs.promises.readFile(TERRAIN_CLASSES_META_PATH, 'utf8'),
      fs.promises.readFile(TERRAIN_CLASSES_BIN_PATH)
    ]);
    const meta = JSON.parse(metaRaw);
    const inflated = await inflateAsync(compressed);
    const grid = new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength);
    const pxW = (meta.right - meta.left) / meta.width;
    const pxH = (meta.top - meta.bottom) / meta.height;
    cachedTerrainClassesState = { meta, grid, pxW, pxH };
    terrainMissingRetryAt = 0;
    return cachedTerrainClassesState;
  })().catch((err) => {
    terrainMissingRetryAt = Date.now() + MISSING_RETRY_MS;
    throw err;
  }).finally(() => {
    terrainInflight = null;
  });

  return terrainInflight;
}

async function loadForestGrid() {
  if (cachedGridState) return cachedGridState;
  if (Date.now() < gridMissingRetryAt) return null;
  if (gridInflight) return gridInflight;

  if (!fs.existsSync(GRID_BIN_PATH) || !fs.existsSync(GRID_META_PATH)) {
    gridMissingRetryAt = Date.now() + MISSING_RETRY_MS;
    return null;
  }

  gridInflight = (async () => {
    const [metaRaw, compressed] = await Promise.all([
      fs.promises.readFile(GRID_META_PATH, 'utf8'),
      fs.promises.readFile(GRID_BIN_PATH)
    ]);
    const meta = JSON.parse(metaRaw);
    const inflated = await inflateAsync(compressed);
    // Dùng zero-copy Uint16Array khi byteOffset/byteLength căn chỉnh 2 byte để tiết kiệm ~139 MB RAM đỉnh
    let grid;
    if (inflated.byteOffset % 2 === 0 && inflated.byteLength % 2 === 0) {
      grid = new Uint16Array(inflated.buffer, inflated.byteOffset, inflated.byteLength / 2);
    } else {
      const alignedBytes = new Uint8Array(inflated.length);
      alignedBytes.set(inflated);
      grid = new Uint16Array(alignedBytes.buffer);
    }
    const pxW = (meta.right - meta.left) / meta.width;
    const pxH = (meta.top - meta.bottom) / meta.height;

    // Bảng diện tích thực (ha) theo từng hàng y (hiệu chỉnh cos^2(lat) từ EPSG:3857)
    const rowHa = new Float64Array(meta.height);
    const cellAreaM2 = pxW * pxH;
    for (let r = 0; r < meta.height; r += 1) {
      const my = meta.top - (r + 0.5) * pxH;
      const lat = 2.0 * Math.atan(Math.exp((my / ORIGIN_SHIFT) * Math.PI)) - Math.PI / 2.0;
      const c = Math.cos(lat);
      rowHa[r] = (cellAreaM2 * c * c) / 10000.0;
    }

    cachedGridState = { meta, grid, pxW, pxH, rowHa };
    gridMissingRetryAt = 0;
    return cachedGridState;
  })().catch((err) => {
    gridMissingRetryAt = Date.now() + MISSING_RETRY_MS;
    throw err;
  }).finally(() => {
    gridInflight = null;
  });

  return gridInflight;
}

function classifyCell(cell, hasFrom, fromBit, toBit, showLoss, showGain) {
  if ((cell & 0x8000) === 0) return 0;
  const toOn = (cell >> toBit) & 1;
  if (toOn === 1) {
    return hasFrom && showGain && ((cell >> fromBit) & 1) === 0 ? 3 : 1;
  }
  if (hasFrom && showLoss && ((cell >> fromBit) & 1) === 1) {
    return 2;
  }
  return 0;
}

/**
 * Render tile PNG trực tiếp từ lưới bitmask 15 m gốc (Uint16) kèm viền 1 px nằm gọn
 * bên trong từng khoảnh mất/bổ sung để các vùng tách biệt hoàn toàn, không đè nét.
 */
async function renderForestRangeTile(fromYear, toYear, z, x, y, show = 'all') {
  const cacheKey = `f:${fromYear}:${toYear}:${show}:${z}/${x}/${y}`;
  const cached = getCachedPng(cacheKey);
  if (cached !== undefined) return cached || EMPTY_PNG;

  const state = await loadForestGrid();
  if (!state) return EMPTY_PNG;
  const { meta, grid, pxW, pxH } = state;
  const tileSpan = (2.0 * ORIGIN_SHIFT) / (1 << z);
  const minx = -ORIGIN_SHIFT + x * tileSpan;
  const maxx = minx + tileSpan;
  const maxy = ORIGIN_SHIFT - y * tileSpan;
  const miny = maxy - tileSpan;

  if (maxx <= meta.left || minx >= meta.right || maxy <= meta.bottom || miny >= meta.top) {
    setCachedPng(cacheKey, null);
    return EMPTY_PNG;
  }

  const step = tileSpan / TILE_SIZE;
  const ix = new Int32Array(PADDED_SIZE);
  const iy = new Int32Array(PADDED_SIZE);
  for (let i = 0; i < PADDED_SIZE; i += 1) {
    const offset = i - 0.5;
    const mx = minx + offset * step;
    const my = maxy - offset * step;
    ix[i] = Math.round((mx - meta.left) / pxW - 0.5);
    iy[i] = Math.round((meta.top - my) / pxH - 0.5);
  }

  const toBit = toYear - 2017;
  const hasFrom = fromYear < toYear;
  const fromBit = fromYear - 2017;
  const showLoss = show === 'all' || show === 'loss';
  const showGain = show === 'all' || show === 'gain';
  const { width, height } = meta;

  const padded = new Uint8Array(PADDED_SIZE * PADDED_SIZE);
  let hasVisible = false;

  for (let pr = 0; pr < PADDED_SIZE; pr += 1) {
    const sy = iy[pr];
    if (sy < 0 || sy >= height) continue;
    const rowOffset = sy * width;
    const pRow = pr * PADDED_SIZE;

    for (let pc = 0; pc < PADDED_SIZE; pc += 1) {
      const sx = ix[pc];
      if (sx < 0 || sx >= width) continue;
      const cellIdx = rowOffset + sx;
      const cls = classifyCell(grid[cellIdx], hasFrom, fromBit, toBit, showLoss, showGain);
      if (cls !== 0) {
        padded[pRow + pc] = cls;
        if (pr >= 1 && pr <= TILE_SIZE && pc >= 1 && pc <= TILE_SIZE) {
          hasVisible = true;
        }
      }
    }
  }

  if (!hasVisible) {
    setCachedPng(cacheKey, null);
    return EMPTY_PNG;
  }

  const indices = new Uint8Array(PIXEL_COUNT);
  for (let row = 0; row < TILE_SIZE; row += 1) {
    const pr = row + 1;
    const pRow = pr * PADDED_SIZE;
    const dstRow = row * TILE_SIZE;

    for (let col = 0; col < TILE_SIZE; col += 1) {
      const pc = col + 1;
      const s = padded[pRow + pc];
      if (s === 0) continue;

      if (hasFrom && (s === 2 || s === 3)) {
        const up = padded[pRow - PADDED_SIZE + pc];
        const down = padded[pRow + PADDED_SIZE + pc];
        const left = padded[pRow + pc - 1];
        const right = padded[pRow + pc + 1];
        // Chỉ tô viền 1 px khi vùng dày >= 2 px trên màn hình để khoảnh nhỏ không bị đen đặc
        if ((up !== s && down === s) || (down !== s && up === s) || (left !== s && right === s) || (right !== s && left === s)) {
          indices[dstRow + col] = s === 2 ? 4 : 5;
          continue;
        }
      }

      indices[dstRow + col] = s;
    }
  }

  const buf = await encodeIndexedPngAsync(indices);
  setCachedPng(cacheKey, buf);
  return buf;
}

/**
 * Render tile PNG sắc nét z7-z19 cho lớp đai cao DEM hoặc phân cấp độ dốc từ lưới 15 m nén,
 * đồng bộ cơ chế nearest-neighbor với lớp phủ rừng để không bị nhòe/lóa khi zoom gần.
 */
async function renderTerrainClassTile(layer, z, x, y) {
  const cacheKey = `t:${layer}:${z}/${x}/${y}`;
  const cached = getCachedPng(cacheKey);
  if (cached !== undefined) return cached || EMPTY_PNG;

  const state = await loadTerrainClassesGrid();
  if (!state) return EMPTY_PNG;

  const { meta, grid, pxW, pxH } = state;
  const tileSpan = (2.0 * ORIGIN_SHIFT) / (1 << z);
  const minx = -ORIGIN_SHIFT + x * tileSpan;
  const maxx = minx + tileSpan;
  const maxy = ORIGIN_SHIFT - y * tileSpan;
  const miny = maxy - tileSpan;

  if (maxx <= meta.left || minx >= meta.right || maxy <= meta.bottom || miny >= meta.top) {
    setCachedPng(cacheKey, null);
    return EMPTY_PNG;
  }

  const step = tileSpan / TILE_SIZE;
  const ix = new Int32Array(TILE_SIZE);
  const iy = new Int32Array(TILE_SIZE);
  for (let i = 0; i < TILE_SIZE; i += 1) {
    const offset = i + 0.5;
    const mx = minx + offset * step;
    const my = maxy - offset * step;
    ix[i] = Math.round((mx - meta.left) / pxW - 0.5);
    iy[i] = Math.round((meta.top - my) / pxH - 0.5);
  }

  const isElevation = layer === 'elevation_bands';
  const { width, height } = meta;
  const indices = new Uint8Array(PIXEL_COUNT);
  let hasVisible = false;

  for (let row = 0; row < TILE_SIZE; row += 1) {
    const sy = iy[row];
    if (sy < 0 || sy >= height) continue;
    const srcRowOffset = sy * width;
    const dstRowOffset = row * TILE_SIZE;

    for (let col = 0; col < TILE_SIZE; col += 1) {
      const sx = ix[col];
      if (sx < 0 || sx >= width) continue;
      const cell = grid[srcRowOffset + sx];
      const cls = isElevation ? (cell & 0x0f) : ((cell >> 4) & 0x0f);
      if (cls !== 0) {
        indices[dstRowOffset + col] = cls;
        hasVisible = true;
      }
    }
  }

  if (!hasVisible) {
    setCachedPng(cacheKey, null);
    return EMPTY_PNG;
  }
  const buf = isElevation
    ? await encodeIndexedPngAsync(indices, ELEVATION_PLTE_CHUNK, ELEVATION_TRNS_CHUNK)
    : await encodeIndexedPngAsync(indices, SLOPE_PLTE_CHUNK, SLOPE_TRNS_CHUNK);
  setCachedPng(cacheKey, buf);
  return buf;
}

function mercatorToLonLat(mx, my) {
  const lon = Number(((mx / ORIGIN_SHIFT) * 180.0).toFixed(6));
  const latRad = 2.0 * Math.atan(Math.exp((my / ORIGIN_SHIFT) * Math.PI)) - Math.PI / 2.0;
  const lat = Number(((latRad * 180.0) / Math.PI).toFixed(6));
  return [lon, lat];
}

function lonLatToMercator(lng, lat) {
  const mx = (lng * ORIGIN_SHIFT) / 180.0;
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const my = (Math.log(Math.tan(((90.0 + clampedLat) * Math.PI) / 360.0)) / (Math.PI / 180.0)) * (ORIGIN_SHIFT / 180.0);
  return [mx, my];
}

/**
 * Dựng đường viền GeoJSON (Polygon/MultiPolygon) cho tập pixel liền thông vừa click.
 */
function traceComponentRings(pixelSet, meta, pxW, pxH) {
  const { width, height } = meta;
  const outgoing = new Map();

  const addEdge = (x1, y1, x2, y2) => {
    const k = `${x1},${y1}`;
    let list = outgoing.get(k);
    if (!list) {
      list = [];
      outgoing.set(k, list);
    }
    list.push([x2, y2]);
  };

  for (const idx of pixelSet) {
    const y = Math.floor(idx / width);
    const x = idx - y * width;
    if (y === 0 || !pixelSet.has((y - 1) * width + x)) addEdge(x, y, x + 1, y);
    if (x + 1 >= width || !pixelSet.has(y * width + (x + 1))) addEdge(x + 1, y, x + 1, y + 1);
    if (y + 1 >= height || !pixelSet.has((y + 1) * width + x)) addEdge(x + 1, y + 1, x, y + 1);
    if (x === 0 || !pixelSet.has(y * width + (x - 1))) addEdge(x, y + 1, x, y);
  }

  const pointInRing = (pt, ring) => {
    let inside = false;
    const [px, py] = pt;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      const intersects = ((yi > py) !== (yj > py))
        && (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
      if (intersects) inside = !inside;
    }
    return inside;
  };

  const rings = [];
  for (const [startKey, list] of outgoing.entries()) {
    while (list.length > 0) {
      const [sx, sy] = startKey.split(',').map(Number);
      const [nx0, ny0] = list.pop();
      const rawPts = [[sx, sy], [nx0, ny0]];
      let px = sx;
      let py = sy;
      let cx = nx0;
      let cy = ny0;

      let guard = 0;
      while ((cx !== sx || cy !== sy) && guard < 200000) {
        guard += 1;
        const nextList = outgoing.get(`${cx},${cy}`);
        if (!nextList || nextList.length === 0) break;

        let chosenIdx = nextList.length - 1;
        if (nextList.length > 1) {
          // Ưu tiên rẽ phải trong hệ tọa độ (x phải, y xuống) để tách vòng ngoài/lỗ không tự cắt
          const dx = cx - px;
          const dy = cy - py;
          const rightDir = [-dy, dx];
          const found = nextList.findIndex(([tx, ty]) => (tx - cx) === rightDir[0] && (ty - cy) === rightDir[1]);
          if (found !== -1) chosenIdx = found;
        }
        const [nx, ny] = nextList.splice(chosenIdx, 1)[0];
        rawPts.push([nx, ny]);
        px = cx;
        py = cy;
        cx = nx;
        cy = ny;
      }

      // Lược bỏ đỉnh thẳng hàng giữ nguyên góc vuông 15 m
      const simplified = [];
      for (let i = 0; i < rawPts.length - 1; i += 1) {
        const prev = rawPts[(i - 1 + rawPts.length - 1) % (rawPts.length - 1)];
        const curr = rawPts[i];
        const next = rawPts[i + 1];
        const cross = (curr[0] - prev[0]) * (next[1] - curr[1]) - (curr[1] - prev[1]) * (next[0] - curr[0]);
        if (cross !== 0) simplified.push(curr);
      }

      if (simplified.length >= 3) {
        simplified.push(simplified[0]);
        const coords = simplified.map(([vx, vy]) =>
          mercatorToLonLat(meta.left + vx * pxW, meta.top - vy * pxH)
        );
        // Do trục y ảnh đi xuống (lat = top - y*pxH), addEdge tạo vòng ngoài CW (signed < 0) và lỗ CCW (signed > 0).
        // Đảo chiều đỉnh để tuân chuẩn RFC 7946: vòng ngoài CCW (signed > 0), lỗ CW (signed < 0).
        let signed = 0;
        for (let i = 0; i < coords.length - 1; i += 1) {
          signed += coords[i][0] * coords[i + 1][1] - coords[i + 1][0] * coords[i][1];
        }
        if (signed === 0) continue;
        const isHole = signed > 0;
        coords.reverse();
        rings.push({ coords, isHole, area: Math.abs(signed) });
      }
    }
  }

  const outerEntries = rings
    .filter((r) => !r.isHole)
    .sort((a, b) => b.area - a.area);
  const outers = outerEntries.map((r) => [r.coords]);
  if (outers.length === 0) return null;
  for (const r of rings) {
    if (!r.isHole) continue;
    const probe = r.coords[0];
    let targetIdx = 0;
    for (let i = outerEntries.length - 1; i >= 0; i -= 1) {
      if (pointInRing(probe, outerEntries[i].coords)) {
        targetIdx = i;
        break;
      }
    }
    outers[targetIdx].push(r.coords);
  }
  return outers.length === 1
    ? { type: 'Polygon', coordinates: outers[0] }
    : { type: 'MultiPolygon', coordinates: outers };
}

/**
 * Truy vấn thông tin khoảnh biến động (mất/bổ sung) tại tọa độ click bằng flood-fill
 * trực tiếp trên lưới 15 m, kèm tâm khoảnh, xã và chỉ số địa hình chủ đạo.
 */
async function inspectForestPatch(lng, lat, fromYear, toYear, show = 'all', { pool = null } = {}) {
  if (fromYear >= toYear) {
    return { found: false };
  }

  const [state, terrainState] = await Promise.all([
    loadForestGrid(),
    loadTerrainClassesGrid().catch(() => null)
  ]);
  if (!state) return { found: false };

  const { meta, grid, pxW, pxH, rowHa } = state;
  const terrainGrid = terrainState ? terrainState.grid : null;
  const [mx, my] = lonLatToMercator(lng, lat);
  const cx = Math.floor((mx - meta.left) / pxW);
  const cy = Math.floor((meta.top - my) / pxH);
  const { width, height } = meta;

  if (cx < 0 || cx >= width || cy < 0 || cy >= height) {
    return { found: false };
  }

  const toBit = toYear - 2017;
  const fromBit = fromYear - 2017;
  const showLoss = show === 'all' || show === 'loss';
  const showGain = show === 'all' || show === 'gain';

  const matchesTarget = (idx) => {
    const cls = classifyCell(grid[idx], true, fromBit, toBit, showLoss, showGain);
    return cls === 2 || cls === 3 ? cls : 0;
  };

  let startX = -1;
  let startY = -1;
  let targetClass = 0;

  // Tìm pixel mất/bổ sung tại điểm click hoặc lân cận 1 pixel (khi người dùng bấm sát mép viền)
  const offsets = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
  for (const [dx, dy] of offsets) {
    const nx = cx + dx;
    const ny = cy + dy;
    if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
    const cls = matchesTarget(ny * width + nx);
    if (cls === 2 || cls === 3) {
      startX = nx;
      startY = ny;
      targetClass = cls;
      break;
    }
  }

  if (targetClass === 0) {
    return { found: false };
  }

  const visited = new Set();
  const startIdx = startY * width + startX;
  const queue = [startIdx];
  visited.add(startIdx);
  let head = 0;
  let areaHa = 0;
  let truncated = false;
  let sumX = 0;
  let sumY = 0;

  const isLossPatch = targetClass === 2;
  let steepHa = 0;
  let highElevHa = 0;
  let veryHighHa = 0;
  let maxSlopeClass = 0;
  const elevClassHa = new Float64Array(ELEV_BAND_LABELS.length);
  const slopeClassHa = new Float64Array(SLOPE_BAND_LABELS.length);

  while (head < queue.length) {
    const idx = queue[head];
    head += 1;
    const y = Math.floor(idx / width);
    const x = idx - y * width;
    const cellHa = rowHa[y];
    areaHa += cellHa;
    sumX += x;
    sumY += y;

    if (terrainGrid) {
      const tc = terrainGrid[idx];
      const eCls = tc & 0x0f;
      const sCls = tc >> 4;
      if (eCls > 0 && eCls < ELEV_BAND_LABELS.length) elevClassHa[eCls] += cellHa;
      if (sCls > 0 && sCls < SLOPE_BAND_LABELS.length) {
        slopeClassHa[sCls] += cellHa;
        if (sCls > maxSlopeClass) maxSlopeClass = sCls;
      }
      const isSteep = sCls >= 4;
      const isHigh = eCls >= 5;
      if (isSteep) steepHa += cellHa;
      if (isHigh) highElevHa += cellHa;
      if (isSteep && isHigh) veryHighHa += cellHa;
    }

    if (visited.size >= MAX_INSPECT_PIXELS) {
      truncated = true;
      continue;
    }

    for (const [dx, dy] of PATCH_NEIGHBOR_OFFSETS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const nIdx = ny * width + nx;
      if (visited.has(nIdx)) continue;
      if (matchesTarget(nIdx) === targetClass) {
        visited.add(nIdx);
        queue.push(nIdx);
      }
    }
  }

  const geometry = !truncated && visited.size <= 60000
    ? traceComponentRings(visited, meta, pxW, pxH)
    : null;

  const avgX = sumX / visited.size;
  const avgY = sumY / visited.size;
  const [centroidLng, centroidLat] = mercatorToLonLat(
    meta.left + (avgX + 0.5) * pxW,
    meta.top - (avgY + 0.5) * pxH
  );

  let terrain = null;
  if (terrainGrid && areaHa > 0) {
    let domElevIdx = 0;
    for (let i = 1; i < ELEV_BAND_LABELS.length; i += 1) {
      if (elevClassHa[i] > elevClassHa[domElevIdx]) domElevIdx = i;
    }
    let domSlopeIdx = 0;
    for (let i = 1; i < SLOPE_BAND_LABELS.length; i += 1) {
      if (slopeClassHa[i] > slopeClassHa[domSlopeIdx]) domSlopeIdx = i;
    }
    terrain = {
      steep_ha: Number(steepHa.toFixed(2)),
      steep_pct: Number(((steepHa / areaHa) * 100).toFixed(1)),
      high_elev_ha: Number(highElevHa.toFixed(2)),
      high_elev_pct: Number(((highElevHa / areaHa) * 100).toFixed(1)),
      very_high_ha: Number(veryHighHa.toFixed(2)),
      dominant_elev_band: domElevIdx > 0 ? ELEV_BAND_LABELS[domElevIdx] : null,
      dominant_slope_band: domSlopeIdx > 0 ? SLOPE_BAND_LABELS[domSlopeIdx] : null,
      max_slope_band: maxSlopeClass > 0 ? SLOPE_BAND_LABELS[maxSlopeClass] : null
    };
  }

  let commune = null;
  if (pool) {
    const communeRes = await pool.query(
      'SELECT ma_xa, ten_xa FROM xa WHERE ST_Covers(geom, ST_SetSRID(ST_MakePoint($1, $2), 4326)) LIMIT 1',
      [centroidLng, centroidLat]
    ).catch(() => null);
    if (communeRes?.rows?.[0]) {
      commune = { ma_xa: communeRes.rows[0].ma_xa, ten_xa: communeRes.rows[0].ten_xa };
    }
  }

  const areaRounded = Number(areaHa.toFixed(2));
  const kind = isLossPatch ? 'loss' : 'gain';

  return {
    found: true,
    kind,
    from: fromYear,
    to: toYear,
    center: { lng: centroidLng, lat: centroidLat },
    area_ha: areaRounded,
    pixel_count: visited.size,
    truncated,
    commune,
    terrain,
    feature: geometry
      ? {
          type: 'Feature',
          properties: {
            kind,
            area_ha: areaRounded
          },
          geometry
        }
      : null
  };
}

const FOREST_STATUS_BY_CODE = ['none', 'stable', 'loss', 'gain'];

/**
 * Tạo hàm lấy mẫu trạng thái lớp phủ rừng O(1) tại tọa độ EPSG:3857 từ lưới 15 m trong RAM.
 */
async function getForestSampler(fromYear, toYear) {
  const state = await loadForestGrid();
  if (!state) return null;
  const { meta, grid, pxW, pxH } = state;
  const minYear = Array.isArray(meta.years) && meta.years.length > 0 ? meta.years[0] : 2017;
  const maxYear = Array.isArray(meta.years) && meta.years.length > 0 ? meta.years[meta.years.length - 1] : 2025;
  const safeFrom = Math.max(minYear, Math.min(maxYear, fromYear));
  const safeTo = Math.max(minYear, Math.min(maxYear, toYear));
  const hasFrom = safeFrom < safeTo;
  const fromBit = safeFrom - minYear;
  const toBit = safeTo - minYear;

  return {
    from: safeFrom,
    to: safeTo,
    sampleAtMercator(mx, my) {
      const col = Math.floor((mx - meta.left) / pxW);
      const row = Math.floor((meta.top - my) / pxH);
      if (col < 0 || col >= meta.width || row < 0 || row >= meta.height) {
        return null;
      }
      const cell = grid[row * meta.width + col];
      if ((cell & 0x8000) === 0) return null;
      const code = classifyCell(cell, hasFrom, fromBit, toBit, true, true);
      return FOREST_STATUS_BY_CODE[code] || 'none';
    }
  };
}

function hasCachedTile(key) {
  return pngCache.has(key);
}

module.exports = {
  EMPTY_PNG,
  encodeIndexedPng,
  hasCachedTile,
  traceComponentRings,
  renderForestRangeTile,
  renderTerrainClassTile,
  inspectForestPatch,
  getForestSampler
};
