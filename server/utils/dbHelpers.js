const TABLE_EXISTS_TTL_MS = 60 * 1000;
const tableExistsCache = new WeakMap();

/**
 * Kiểm tra sự tồn tại của bảng trong schema public (an toàn khi CSDL mới chỉ mới nạp phần nền).
 * Chỉ cache kết quả dương tính (true) theo từng đối tượng queryable qua WeakMap (TTL 60s)
 * để tránh rò rỉ giữa các pool giả lập trong unit test và phát hiện ngay bảng vừa tạo mới.
 */
async function tableExists(queryable, tableName) {
  const now = Date.now();
  let cacheForPool = tableExistsCache.get(queryable);
  if (cacheForPool) {
    const expiresAt = cacheForPool.get(tableName);
    if (expiresAt && expiresAt > now) {
      return true;
    }
    if (expiresAt) {
      cacheForPool.delete(tableName);
    }
  }

  const result = await queryable.query('SELECT to_regclass($1) IS NOT NULL AS exists', [`public.${tableName}`]);
  const exists = Boolean(result.rows[0]?.exists);
  if (exists) {
    if (!cacheForPool) {
      cacheForPool = new Map();
      tableExistsCache.set(queryable, cacheForPool);
    }
    cacheForPool.set(tableName, now + TABLE_EXISTS_TTL_MS);
  }
  return exists;
}

/**
 * Trả về phản hồi tiêu chuẩn cho các endpoint khung đang chờ nạp dữ liệu (Tuần 2–6).
 */
function buildPendingDataResponse(tableName, message) {
  return {
    ready: false,
    pending_table: tableName,
    message: message || `Bảng "${tableName}" chưa được tạo hoặc chưa nạp dữ liệu.`,
    data: []
  };
}

module.exports = {
  tableExists,
  buildPendingDataResponse
};
