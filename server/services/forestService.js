const { tableExists, buildPendingDataResponse } = require('../utils/dbHelpers');

const ANALYTICS_ELEV_LABELS = ['<50', '50-150', '150-300', '300-500', '500-800', '800-1100', '>=1100'];
const ANALYTICS_SLOPE_LABELS = ['<5', '5-15', '15-25', '25-35', '>=35'];

const ROAD_BIN_DEFS = [
  { key: '<500m', label: '< 500 m' },
  { key: '500m-1km', label: '500 m – 1 km' },
  { key: '1-2km', label: '1 – 2 km' },
  { key: '2-5km', label: '2 – 5 km' },
  { key: '>5km', label: '> 5 km' }
];

const SETTLEMENT_BIN_DEFS = [
  { key: '<250m', label: '< 250 m' },
  { key: '250-500m', label: '250 – 500 m' },
  { key: '500m-1km', label: '500 m – 1 km' },
  { key: '1-2km', label: '1 – 2 km' },
  { key: '>2km', label: '> 2 km' }
];

function round2(v) {
  return Math.round(v * 100) / 100;
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

/**
 * Truy vấn thống kê diện tích lớp phủ rừng (2017–2025) theo mã xã và khoảng năm.
 */
async function getForestStats(pool, { maXa = null, fromYear = 2017, toYear = 2025 } = {}) {
  const hasTable = await tableExists(pool, 'lop_phu_rung_nam');
  if (!hasTable) {
    return buildPendingDataResponse(
      'lop_phu_rung_nam',
      'Bảng thống kê lớp phủ rừng 2017–2025 chưa được nạp dữ liệu.'
    );
  }

  const params = [fromYear, toYear];
  let whereExtra = '';
  if (maXa) {
    params.push(maXa);
    whereExtra = `AND l.ma_xa = $${params.length}`;
  }

  const result = await pool.query(
    `
      SELECT l.id, l.ma_xa, x.ten_xa, x.dien_tich_km2::float AS dien_tich_km2, l.nam,
             l.dt_rung_ha::float AS dt_rung_ha,
             l.ty_le_rung_pct::float AS ty_le_rung_pct,
             l.dt_mat_rung_ha::float AS dt_mat_rung_ha,
             l.dt_tang_rung_ha::float AS dt_tang_rung_ha,
             l.dt_mat_doc_cao_ha::float AS dt_mat_doc_cao_ha,
             l.phan_bo_theo_dai_cao,
             l.phan_bo_theo_do_doc
      FROM lop_phu_rung_nam l
      JOIN xa x ON x.ma_xa = l.ma_xa
      WHERE l.nam BETWEEN $1 AND $2 ${whereExtra}
      ORDER BY l.nam ASC, l.ma_xa ASC
    `,
    params
  );

  return { ready: true, from: fromYear, to: toYear, data: result.rows };
}

/**
 * Truy vấn phân tích kết hợp Rừng × Địa hình × Địa danh (ma trận 7×5, ưu tiên kiểm lâm,
 * phân bố khoảng cách tới trục QL/ĐT & dân cư) cho cặp năm `from → to`.
 */
async function getForestAnalytics(pool, { maXa = null, fromYear = 2017, toYear = 2025 } = {}) {
  const hasTable = await tableExists(pool, 'phan_tich_mat_rung_cap_nam');
  if (!hasTable) {
    return buildPendingDataResponse(
      'phan_tich_mat_rung_cap_nam',
      'Bảng phân tích mất rừng theo địa hình và khoảng cách chưa được nạp dữ liệu.'
    );
  }

  const params = [fromYear, toYear];
  let whereExtra = '';
  if (maXa) {
    params.push(maXa);
    whereExtra = `AND p.ma_xa = $${params.length}`;
  }

  const result = await pool.query(
    `
      SELECT p.ma_xa, x.ten_xa,
             p.dt_mat_rong_ha::float AS dt_mat_rong_ha,
             p.dt_tang_rong_ha::float AS dt_tang_rong_ha,
             p.dt_uu_tien_rat_cao_ha::float AS dt_uu_tien_rat_cao_ha,
             p.dt_uu_tien_cao_ha::float AS dt_uu_tien_cao_ha,
             p.ma_tran_doc_cao,
             p.phan_bo_kc_duong,
             p.phan_bo_kc_dan_cu
      FROM phan_tich_mat_rung_cap_nam p
      JOIN xa x ON x.ma_xa = p.ma_xa
      WHERE p.nam_dau = $1 AND p.nam_cuoi = $2 ${whereExtra}
      ORDER BY x.ten_xa ASC
    `,
    params
  );

  const rows = result.rows || [];
  let lossHa = 0;
  let gainHa = 0;
  let priorityVeryHighHa = 0;
  let priorityHighHa = 0;
  const cells = Array.from({ length: 7 }, () => new Array(5).fill(0));
  const roadSums = new Array(ROAD_BIN_DEFS.length).fill(0);
  const settleSums = new Array(SETTLEMENT_BIN_DEFS.length).fill(0);

  for (const r of rows) {
    lossHa += Number(r.dt_mat_rong_ha || 0);
    gainHa += Number(r.dt_tang_rong_ha || 0);
    priorityVeryHighHa += Number(r.dt_uu_tien_rat_cao_ha || 0);
    priorityHighHa += Number(r.dt_uu_tien_cao_ha || 0);

    if (Array.isArray(r.ma_tran_doc_cao)) {
      for (let e = 0; e < 7; e += 1) {
        const rowArr = r.ma_tran_doc_cao[e];
        if (!Array.isArray(rowArr)) continue;
        for (let s = 0; s < 5; s += 1) {
          cells[e][s] += Number(rowArr[s] || 0);
        }
      }
    }

    if (r.phan_bo_kc_duong && typeof r.phan_bo_kc_duong === 'object') {
      ROAD_BIN_DEFS.forEach((def, idx) => {
        roadSums[idx] += Number(r.phan_bo_kc_duong[def.key] || 0);
      });
    }

    if (r.phan_bo_kc_dan_cu && typeof r.phan_bo_kc_dan_cu === 'object') {
      SETTLEMENT_BIN_DEFS.forEach((def, idx) => {
        settleSums[idx] += Number(r.phan_bo_kc_dan_cu[def.key] || 0);
      });
    }
  }

  let steepGe25Ha = 0;
  let elevGe500Ha = 0;
  const roundedCells = cells.map((rowArr, e) =>
    rowArr.map((val, s) => {
      if (s >= 3) steepGe25Ha += val;
      if (e >= 4) elevGe500Ha += val;
      return round2(val);
    })
  );

  const priorityTotalHa = priorityVeryHighHa + priorityHighHa;
  const roadTotal = roadSums.reduce((a, b) => a + b, 0);
  const settleTotal = settleSums.reduce((a, b) => a + b, 0);

  const topPriorityCommunes = !maXa
    ? rows
        .map((r) => {
          const vh = Number(r.dt_uu_tien_rat_cao_ha || 0);
          const hi = Number(r.dt_uu_tien_cao_ha || 0);
          return {
            ma_xa: r.ma_xa,
            ten_xa: r.ten_xa,
            loss_ha: round2(Number(r.dt_mat_rong_ha || 0)),
            priority_very_high_ha: round2(vh),
            priority_high_ha: round2(hi),
            priority_total_ha: round2(vh + hi)
          };
        })
        .filter((item) => item.priority_total_ha > 0)
        .sort((a, b) => b.priority_total_ha - a.priority_total_ha)
        .slice(0, 5)
    : [];

  return {
    ready: true,
    from: fromYear,
    to: toYear,
    ma_xa: maXa,
    summary: {
      loss_ha: round2(lossHa),
      gain_ha: round2(gainHa),
      priority_very_high_ha: round2(priorityVeryHighHa),
      priority_high_ha: round2(priorityHighHa),
      priority_total_ha: round2(priorityTotalHa),
      priority_pct: lossHa > 0 ? round1((priorityTotalHa / lossHa) * 100) : 0,
      steep_ge25_ha: round2(steepGe25Ha),
      elev_ge500_ha: round2(elevGe500Ha)
    },
    matrix: {
      elev_labels: ANALYTICS_ELEV_LABELS,
      slope_labels: ANALYTICS_SLOPE_LABELS,
      cells: roundedCells
    },
    distance: {
      road_bins: ROAD_BIN_DEFS.map((def, idx) => ({
        key: def.key,
        label: def.label,
        ha: round2(roadSums[idx]),
        pct: roadTotal > 0 ? round1((roadSums[idx] / roadTotal) * 100) : 0
      })),
      settlement_bins: SETTLEMENT_BIN_DEFS.map((def, idx) => ({
        key: def.key,
        label: def.label,
        ha: round2(settleSums[idx]),
        pct: settleTotal > 0 ? round1((settleSums[idx] / settleTotal) * 100) : 0
      }))
    },
    top_priority_communes: topPriorityCommunes
  };
}

function haversineMeters(lng1, lat1, lng2, lat2) {
  const R = 6371008.8;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Truy vấn danh sách Top khoảnh mất rừng hoặc trồng/tăng rừng lớn (`diem_nong_mat_rung`)
 * theo cặp năm `from → to`, sắp xếp theo diện tích giảm dần và khử trùng lặp không gian.
 */
async function getForestHotspots(pool, {
  maXa = null,
  fromYear = 2017,
  toYear = 2025,
  kind = 'loss',
  limit = 10
} = {}) {
  const hasTable = await tableExists(pool, 'diem_nong_mat_rung');
  if (!hasTable) {
    return buildPendingDataResponse(
      'diem_nong_mat_rung',
      'Bảng điểm nóng biến động rừng chưa được nạp dữ liệu.'
    );
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 30);
  const fetchLimit = Math.min(safeLimit * 6, 120);
  const minSpacingM = maXa ? 400 : 1500;
  const safeKind = kind === 'gain' ? 'gain' : 'loss';

  const params = [fromYear, toYear, safeKind];
  let whereExtra = '';
  if (maXa) {
    params.push(maXa);
    whereExtra = `AND d.ma_xa = $${params.length}`;
  }
  params.push(fetchLimit);

  const result = await pool.query(
    `
      SELECT d.id,
             d.nam_dau AS "from",
             d.nam_cuoi AS "to",
             d.kind,
             d.ma_xa,
             x.ten_xa,
             d.lng::float AS lng,
             d.lat::float AS lat,
             d.area_ha::float AS area_ha,
             d.steep_pct::float AS steep_pct,
             d.high_elev_pct::float AS high_elev_pct,
             d.dominant_elev_band,
             d.dominant_slope_band
      FROM diem_nong_mat_rung d
      JOIN xa x ON x.ma_xa = d.ma_xa
      WHERE d.nam_dau = $1 AND d.nam_cuoi = $2 AND d.kind = $3 ${whereExtra}
      ORDER BY d.area_ha DESC, d.id ASC
      LIMIT $${params.length}
    `,
    params
  );

  const rows = result.rows || [];
  const chosen = [];
  const skipped = [];
  for (const row of rows) {
    if (chosen.length >= safeLimit) break;
    const tooClose = chosen.some((c) => haversineMeters(c.lng, c.lat, row.lng, row.lat) < minSpacingM);
    if (tooClose) skipped.push(row);
    else chosen.push(row);
  }
  for (const row of skipped) {
    if (chosen.length >= safeLimit) break;
    chosen.push(row);
  }

  const data = chosen.map((row, idx) => ({
    rank: idx + 1,
    ...row
  }));

  return {
    ready: true,
    from: fromYear,
    to: toYear,
    ma_xa: maXa,
    kind: safeKind,
    total: data.length,
    data
  };
}

module.exports = {
  getForestStats,
  getForestAnalytics,
  getForestHotspots
};
