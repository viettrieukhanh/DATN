---
name: excel-data-workflow
description: >-
  Quy trình chuẩn và tiết kiệm quota khi lập trình hoặc xử lý dữ liệu Excel/CSV
  (.xlsx, .xlsm, .csv) bằng Python hoặc excelmcp. Kích hoạt khi đọc, làm sạch,
  biến đổi, tổng hợp hoặc xuất file Excel/bảng dữ liệu lớn.
---

# Quy Trình Xử Lý Dữ Liệu Excel An Toàn & Tiết Kiệm Quota

Áp dụng checklist này khi làm việc với file Excel/CSV hoặc viết script xử lý dữ liệu bảng:

1. **Khảo sát nhẹ trước khi đọc toàn bộ (`excelmcp` & script):**
   * Với `excelmcp`, luôn gọi `workbook_metadata` hoặc `get_used_range` trước để biết kích thước sheet; tránh dùng `read_sheet_all` trên file lớn làm phình ngữ cảnh và tốn quota.
   * Với file hàng nghìn dòng trở lên, ưu tiên viết script Python (`pandas`, `polars`, `openpyxl`) xử lý qua terminal và chỉ in ra tóm tắt/5–10 dòng mẫu để đối chiếu.
2. **Bảo vệ dữ liệu gốc:**
   * Không ghi đè trực tiếp lên file `.xlsx`/`.xlsm` gốc khi thực hiện biến đổi dữ liệu hàng loạt; ưu tiên xuất sang file mới (ví dụ `*_processed.xlsx`) hoặc tạo backup trước khi sửa tại chỗ.
   * Kiểm tra giữ nguyên công thức, kiểu dữ liệu ngày/số/tiền tệ và bỏ qua file khóa tạm (`~$*.xlsx`).
3. **Chọn công cụ đúng việc:**
   * Tính toán/làm sạch/gộp bảng lớn: ưu tiên Python script (nhanh, tiết kiệm quota).
   * Sửa giữ định dạng/style phức tạp, pivot table, hoặc thao tác cửa sổ Excel đang mở trên Windows: dùng `excelmcp`.