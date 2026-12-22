const { tableExists, buildPendingDataResponse } = require('../utils/dbHelpers');

/**
 * Truy vấn thống kê diện tích lớp phủ rừng (2019–2025) theo mã xã và khoảng năm.
 */
async function getForestStats(pool, { maXa = null, fromYear = 2019, toYear = 2025 } = {}) {
  const hasTable = await tableExists(pool, 'lop_phu_rung_nam');
  if (!hasTable) {
    return buildPendingDataResponse(
      'lop_phu_rung_nam',
      'Bảng thống kê lớp phủ rừng 2019–2025 chưa được nạp dữ liệu.'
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
      SELECT l.id, l.ma_xa, x.ten_xa, l.nam,
             l.dt_rung_ha, l.ty_le_rung_pct, l.dt_mat_rung_ha, l.dt_tang_rung_ha,
             l.phan_bo_theo_dai_cao
      FROM lop_phu_rung_nam l
      JOIN xa x ON x.ma_xa = l.ma_xa
      WHERE l.nam BETWEEN $1 AND $2 ${whereExtra}
      ORDER BY l.nam ASC, l.ma_xa ASC
    `,
    params
  );

  return { ready: true, from: fromYear, to: toYear, data: result.rows };
}

module.exports = {
  getForestStats
};
