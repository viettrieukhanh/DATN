const POINT_TABLES = Object.freeze(['dan_cu', 'hanh_chinh', 'kx_diem', 'sv_diem', 'tv_diem']);
const LINE_TABLES = Object.freeze(['kx_tuyen', 'tv_tuyen']);
const ALL_PLACE_TABLES = Object.freeze([...POINT_TABLES, ...LINE_TABLES]);

const POINT_TABLE_SET = new Set(POINT_TABLES);
const LINE_TABLE_SET = new Set(LINE_TABLES);
const ALL_PLACE_TABLE_SET = new Set(ALL_PLACE_TABLES);

const PLACE_LABELS = Object.freeze({
  dan_cu: 'Dân cư',
  hanh_chinh: 'Hành chính',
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

function buildValidNameCondition(alias = 't') {
  return `${alias}.tendiadanh IS NOT NULL AND TRIM(${alias}.tendiadanh) <> '' AND LOWER(TRIM(${alias}.tendiadanh)) <> 'null'`;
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
  normalizeTableName,
  isPointTable,
  isLineTable,
  isPlaceTable,
  buildValidNameCondition,
  buildNameExpr
};
