/**
 * Kiểm tra sự tồn tại của bảng trong schema public (an toàn khi CSDL mới chỉ mới nạp phần nền).
 */
async function tableExists(queryable, tableName) {
  const result = await queryable.query('SELECT to_regclass($1) IS NOT NULL AS exists', [`public.${tableName}`]);
  return Boolean(result.rows[0]?.exists);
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
