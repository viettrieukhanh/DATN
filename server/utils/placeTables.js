const POINT_TABLES = Object.freeze(['dan_cu', 'hanh_chinh', 'kx_diem', 'sv_diem', 'tv_diem']);
const LINE_TABLES = Object.freeze(['kx_tuyen', 'tv_tuyen']);
const ALL_PLACE_TABLES = Object.freeze([...POINT_TABLES, ...LINE_TABLES]);

const POINT_TABLE_SET = new Set(POINT_TABLES);
const LINE_TABLE_SET = new Set(LINE_TABLES);
const ALL_PLACE_TABLE_SET = new Set(ALL_PLACE_TABLES);

const PLACE_LABELS = Object.freeze({
  dan_cu: 'Dân cư',
  hanh_chinh: 'Trụ sở hành chính',
  kx_diem: 'KT - XH (Điểm)',
  sv_diem: 'Sơn văn',
  tv_diem: 'Thủy văn (Điểm)',
  kx_tuyen: 'KT - XH / GT (Tuyến)',
  tv_tuyen: 'Thủy văn (Tuyến)'
});

const PROPOSAL_STATUSES = Object.freeze(['cho_xu_ly', 'dang_xu_ly', 'da_xu_ly', 'tu_choi']);
const PROPOSAL_ACTIONS = Object.freeze(['them', 'sua', 'xoa']);

function normalizeTableName(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function isPointTable(table) {
  return POINT_TABLE_SET.has(normalizeTableName(table));
}

function isLineTable(table) {
  return LINE_TABLE_SET.has(normalizeTableName(table));
}

function isPlaceTable(table) {
  return ALL_PLACE_TABLE_SET.has(normalizeTableName(table));
}

const VI_DIACRITIC_GROUPS = Object.freeze([
  ['a', 'àáạảãâầấậẩẫăằắặẳẵ'],
  ['e', 'èéẹẻẽêềếệểễ'],
  ['i', 'ìíịỉĩ'],
  ['o', 'òóọỏõôồốộổỗơờớợởỡ'],
  ['u', 'ùúụủũưừứựửữ'],
  ['y', 'ỳýỵỷỹ'],
  ['d', 'đ']
]);

const VI_FROM_CHARS = VI_DIACRITIC_GROUPS.map(([, chars]) => chars).join('');
const VI_TO_CHARS = VI_DIACRITIC_GROUPS.map(([base, chars]) => base.repeat(chars.length)).join('');

function normalizeViText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

function buildUnaccentSqlExpr(expr) {
  return `translate(LOWER(COALESCE(${expr}, '')), '${VI_FROM_CHARS}', '${VI_TO_CHARS}')`;
}

function buildValidNameCondition(alias = 't') {
  const norm = buildUnaccentSqlExpr(`TRIM(${alias}.tendiadanh)`);
  return `${alias}.tendiadanh IS NOT NULL AND ${norm} NOT IN ('', 'null', '<null>', 'none', 'undefined', 'khong ton tai', 'khong con ton tai') AND ${norm} NOT LIKE '%khong ton tai%'`;
}

function buildNameExpr(alias = 't') {
  return `TRIM(${alias}.tendiadanh)`;
}

module.exports = {
  POINT_TABLES,
  LINE_TABLES,
  ALL_PLACE_TABLES,
  PLACE_LABELS,
  PROPOSAL_STATUSES,
  PROPOSAL_ACTIONS,
  VI_FROM_CHARS,
  VI_TO_CHARS,
  normalizeTableName,
  normalizeViText,
  buildUnaccentSqlExpr,
  isPointTable,
  isLineTable,
  isPlaceTable,
  buildValidNameCondition,
  buildNameExpr
};
