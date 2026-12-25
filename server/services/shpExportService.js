const zlib = require('zlib');

const PROPOSAL_DBF_FIELDS = Object.freeze([
  { name: 'prop_id', type: 'N', length: 10 },
  { name: 'src_table', type: 'C', length: 20 },
  { name: 'object_id', type: 'N', length: 10 },
  { name: 'thao_tac', type: 'C', length: 12 },
  { name: 'trang_thai', type: 'C', length: 16 },
  { name: 'ma_xa', type: 'C', length: 12 },
  { name: 'ten_xa', type: 'C', length: 60 },
  { name: 'ten_dd', type: 'C', length: 120 },
  { name: 'ten_cu', type: 'C', length: 120 },
  { name: 'ten_moi', type: 'C', length: 120 },
  { name: 'dt_chung', type: 'C', length: 60 },
  { name: 'ma_dt', type: 'C', length: 32 },
  { name: 'kieu_sua', type: 'C', length: 20 },
  { name: 'tuyen_gop', type: 'C', length: 20 },
  { name: 'ten_doan2', type: 'C', length: 120 },
  { name: 'ghi_chu', type: 'C', length: 254 },
  { name: 'nguoi_gui', type: 'C', length: 60 },
  { name: 'ngay_tao', type: 'C', length: 24 },
  { name: 'nguoi_xuly', type: 'C', length: 60 },
  { name: 'ngay_cnhat', type: 'C', length: 24 }
]);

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

/**
 * Cắt chuỗi theo giới hạn byte UTF-8 mà không cắt giữa chừng ký tự tiếng Việt nhiều byte,
 * trả về Buffer dài đúng `maxBytes` được đệm khoảng trắng `0x20` ở cuối cho cột DBF kiểu 'C'.
 */
function truncateUtf8Bytes(raw, maxBytes) {
  const out = Buffer.alloc(maxBytes, 0x20);
  if (raw === null || raw === undefined) return out;
  const str = String(raw);
  let offset = 0;
  for (const ch of str) {
    const chBuf = Buffer.from(ch, 'utf8');
    if (offset + chBuf.length > maxBytes) break;
    chBuf.copy(out, offset);
    offset += chBuf.length;
  }
  return out;
}

function formatNumericDbfCell(raw, length) {
  const out = Buffer.alloc(length, 0x20);
  if (raw === null || raw === undefined || raw === '') return out;
  const num = Number(raw);
  if (!Number.isFinite(num)) return out;
  const txt = String(Math.trunc(num)).slice(0, length);
  Buffer.from(txt, 'ascii').copy(out, length - txt.length);
  return out;
}

function formatIsoShort(raw) {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 24);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function mapProposalFeatureToDbfRow(feature) {
  const p = feature?.properties || {};
  const cu = p.du_lieu_cu && typeof p.du_lieu_cu === 'object' ? p.du_lieu_cu : {};
  const moi = p.du_lieu_moi && typeof p.du_lieu_moi === 'object' ? p.du_lieu_moi : {};
  return {
    prop_id: p.proposal_id ?? null,
    src_table: p.source_table || '',
    object_id: p.object_id ?? null,
    thao_tac: p.loai_thao_tac || '',
    trang_thai: p.trang_thai || '',
    ma_xa: p.ma_xa || '',
    ten_xa: p.ten_xa || '',
    ten_dd: p.ten_hien_thi || '',
    ten_cu: cu.tendiadanh || '',
    ten_moi: moi.tendiadanh || '',
    dt_chung: moi.danhtuchung || cu.danhtuchung || '',
    ma_dt: moi.madoituong || cu.madoituong || '',
    kieu_sua: moi.kieu_chinh_sua || '',
    tuyen_gop: moi.tuyen_gop_id ?? '',
    ten_doan2: moi.ten_doan_2 || '',
    ghi_chu: p.ghi_chu || '',
    nguoi_gui: p.nguoi_gui || '',
    ngay_tao: formatIsoShort(p.ngay_tao),
    nguoi_xuly: p.nguoi_xu_ly || '',
    ngay_cnhat: formatIsoShort(p.ngay_cap_nhat)
  };
}

function writeShpHeader(buf, fileLengthWords, shapeType, bbox) {
  buf.writeInt32BE(9994, 0);
  buf.writeInt32BE(fileLengthWords, 24);
  buf.writeInt32LE(1000, 28);
  buf.writeInt32LE(shapeType, 32);
  buf.writeDoubleLE(bbox[0], 36);
  buf.writeDoubleLE(bbox[1], 44);
  buf.writeDoubleLE(bbox[2], 52);
  buf.writeDoubleLE(bbox[3], 60);
}

function extractLineParts(geometry) {
  if (!geometry || !Array.isArray(geometry.coordinates)) return [];
  const rawParts = geometry.type === 'LineString'
    ? [geometry.coordinates]
    : geometry.type === 'MultiLineString'
      ? geometry.coordinates
      : [];
  const validParts = [];
  for (const part of rawParts) {
    if (!Array.isArray(part)) continue;
    const pts = [];
    for (const pt of part) {
      if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
        pts.push([Number(pt[0]), Number(pt[1])]);
      }
    }
    if (pts.length >= 2) validParts.push(pts);
  }
  return validParts;
}

/**
 * Dựng cặp buffer nhị phân .shp và .shx theo chuẩn ESRI Shapefile (Point = 1, PolyLine = 3).
 */
function buildShpAndShx(features, kind) {
  const shapeType = kind === 'lines' ? 3 : 1;
  const records = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const updateGlobalBbox = (x, y) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (let idx = 0; idx < features.length; idx += 1) {
    const geom = features[idx]?.geometry;
    let content;
    if (shapeType === 1) {
      const coords = geom?.type === 'Point' && Array.isArray(geom.coordinates) ? geom.coordinates : null;
      if (coords && coords.length >= 2 && Number.isFinite(coords[0]) && Number.isFinite(coords[1])) {
        const x = Number(coords[0]);
        const y = Number(coords[1]);
        updateGlobalBbox(x, y);
        content = Buffer.alloc(20);
        content.writeInt32LE(1, 0);
        content.writeDoubleLE(x, 4);
        content.writeDoubleLE(y, 12);
      } else {
        content = Buffer.alloc(4);
        content.writeInt32LE(0, 0);
      }
    } else {
      const parts = extractLineParts(geom);
      if (parts.length === 0) {
        content = Buffer.alloc(4);
        content.writeInt32LE(0, 0);
      } else {
        const numParts = parts.length;
        const numPoints = parts.reduce((sum, p) => sum + p.length, 0);
        let rMinX = Infinity;
        let rMinY = Infinity;
        let rMaxX = -Infinity;
        let rMaxY = -Infinity;
        for (const part of parts) {
          for (const [x, y] of part) {
            if (x < rMinX) rMinX = x;
            if (y < rMinY) rMinY = y;
            if (x > rMaxX) rMaxX = x;
            if (y > rMaxY) rMaxY = y;
            updateGlobalBbox(x, y);
          }
        }
        const byteLen = 44 + numParts * 4 + numPoints * 16;
        content = Buffer.alloc(byteLen);
        content.writeInt32LE(3, 0);
        content.writeDoubleLE(rMinX, 4);
        content.writeDoubleLE(rMinY, 12);
        content.writeDoubleLE(rMaxX, 20);
        content.writeDoubleLE(rMaxY, 28);
        content.writeInt32LE(numParts, 36);
        content.writeInt32LE(numPoints, 40);

        let ptOffset = 0;
        let partCursor = 44;
        let ptsCursor = 44 + numParts * 4;
        for (const part of parts) {
          content.writeInt32LE(ptOffset, partCursor);
          partCursor += 4;
          for (const [x, y] of part) {
            content.writeDoubleLE(x, ptsCursor);
            content.writeDoubleLE(y, ptsCursor + 8);
            ptsCursor += 16;
          }
          ptOffset += part.length;
        }
      }
    }

    const recHeader = Buffer.alloc(8);
    recHeader.writeInt32BE(idx + 1, 0);
    recHeader.writeInt32BE(content.length / 2, 4);
    records.push({ recHeader, content });
  }

  const bbox = Number.isFinite(minX) ? [minX, minY, maxX, maxY] : [0, 0, 0, 0];
  const shpContentBytes = records.reduce((sum, r) => sum + 8 + r.content.length, 0);
  const shpBuf = Buffer.alloc(100 + shpContentBytes);
  writeShpHeader(shpBuf, shpBuf.length / 2, shapeType, bbox);

  const shxBuf = Buffer.alloc(100 + records.length * 8);
  writeShpHeader(shxBuf, shxBuf.length / 2, shapeType, bbox);

  let shpOffset = 100;
  let shxOffset = 100;
  for (const r of records) {
    shxBuf.writeInt32BE(shpOffset / 2, shxOffset);
    shxBuf.writeInt32BE(r.content.length / 2, shxOffset + 4);
    shxOffset += 8;

    r.recHeader.copy(shpBuf, shpOffset);
    r.content.copy(shpBuf, shpOffset + 8);
    shpOffset += 8 + r.content.length;
  }

  return { shp: shpBuf, shx: shxBuf };
}

/**
 * Dựng bảng thuộc tính .dbf chuẩn dBASE III (kèm .cpg = UTF-8 cho ArcGIS/QGIS).
 */
function buildDbf(rows, fields = PROPOSAL_DBF_FIELDS) {
  const numRecords = rows.length;
  const headerLength = 32 + fields.length * 32 + 1;
  const recordLength = 1 + fields.reduce((sum, f) => sum + f.length, 0);
  const totalBytes = headerLength + numRecords * recordLength + 1;
  const buf = Buffer.alloc(totalBytes, 0x00);

  const now = new Date();
  buf[0] = 0x03;
  buf[1] = now.getUTCFullYear() - 1900;
  buf[2] = now.getUTCMonth() + 1;
  buf[3] = now.getUTCDate();
  buf.writeUInt32LE(numRecords, 4);
  buf.writeUInt16LE(headerLength, 8);
  buf.writeUInt16LE(recordLength, 10);

  let fieldDescOffset = 32;
  for (const f of fields) {
    Buffer.from(f.name.slice(0, 10), 'ascii').copy(buf, fieldDescOffset);
    buf[fieldDescOffset + 11] = f.type.charCodeAt(0);
    buf[fieldDescOffset + 16] = f.length;
    buf[fieldDescOffset + 17] = 0;
    fieldDescOffset += 32;
  }
  buf[headerLength - 1] = 0x0d;

  let recOffset = headerLength;
  for (const row of rows) {
    buf[recOffset] = 0x20;
    let colOffset = recOffset + 1;
    for (const f of fields) {
      const cell = f.type === 'N'
        ? formatNumericDbfCell(row[f.name], f.length)
        : truncateUtf8Bytes(row[f.name], f.length);
      cell.copy(buf, colOffset);
      colOffset += f.length;
    }
    recOffset += recordLength;
  }
  buf[totalBytes - 1] = 0x1a;
  return buf;
}

/**
 * Đóng gói mảng `{ name, data: Buffer }` thành file PKZIP tiêu chuẩn trong RAM.
 */
function buildZipArchive(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const crc = crc32(rawData);
    const deflated = zlib.deflateRawSync(rawData, { level: 6 });
    const useDeflate = deflated.length < rawData.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : rawData;

    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0);
    localHdr.writeUInt16LE(20, 4);
    localHdr.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHdr.writeUInt16LE(method, 8);
    localHdr.writeUInt32LE(crc, 14);
    localHdr.writeUInt32LE(payload.length, 18);
    localHdr.writeUInt32LE(rawData.length, 22);
    localHdr.writeUInt16LE(nameBuf.length, 26);

    localParts.push(localHdr, nameBuf, payload);

    const centralHdr = Buffer.alloc(46);
    centralHdr.writeUInt32LE(0x02014b50, 0);
    centralHdr.writeUInt16LE(20, 4);
    centralHdr.writeUInt16LE(20, 6);
    centralHdr.writeUInt16LE(0x0800, 8);
    centralHdr.writeUInt16LE(method, 10);
    centralHdr.writeUInt32LE(crc, 16);
    centralHdr.writeUInt32LE(payload.length, 20);
    centralHdr.writeUInt32LE(rawData.length, 24);
    centralHdr.writeUInt16LE(nameBuf.length, 28);
    centralHdr.writeUInt32LE(offset, 42);

    centralParts.push(centralHdr, nameBuf);
    offset += localHdr.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

/**
 * Tạo file .zip chứa đủ 5 thành phần Shapefile (.shp, .shx, .dbf, .prj, .cpg) từ FeatureCollection đề xuất.
 */
function buildProposalShapefileZip({ baseName, kind, features = [], esriWkt = '' }) {
  const safeBase = String(baseName || 'de_xuat')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 80) || 'de_xuat';
  const { shp, shx } = buildShpAndShx(features, kind);
  const dbfRows = features.map(mapProposalFeatureToDbfRow);
  const dbf = buildDbf(dbfRows, PROPOSAL_DBF_FIELDS);
  const prj = Buffer.from(esriWkt || '', 'ascii');
  const cpg = Buffer.from('UTF-8', 'ascii');

  return buildZipArchive([
    { name: `${safeBase}.shp`, data: shp },
    { name: `${safeBase}.shx`, data: shx },
    { name: `${safeBase}.dbf`, data: dbf },
    { name: `${safeBase}.prj`, data: prj },
    { name: `${safeBase}.cpg`, data: cpg }
  ]);
}

module.exports = {
  PROPOSAL_DBF_FIELDS,
  truncateUtf8Bytes,
  mapProposalFeatureToDbfRow,
  buildShpAndShx,
  buildDbf,
  buildZipArchive,
  buildProposalShapefileZip
};
