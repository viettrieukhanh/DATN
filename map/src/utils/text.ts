/**
 * Chuẩn hóa chuỗi tiếng Việt để so khớp tìm kiếm không dấu, không phân biệt hoa/thường.
 */
export function normalizeViText(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}
