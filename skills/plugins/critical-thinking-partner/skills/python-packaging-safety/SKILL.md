---
name: python-packaging-safety
description: >-
  Rà soát phụ thuộc ẩn, pre-flight smoke test và an toàn thread/file lock khi đóng gói
  phần mềm (.exe, PyInstaller, bundle binary, container) hoặc xử lý ứng dụng desktop
  và file Office (~$*.xlsx). Kích hoạt khi build executable, đóng gói app, hoặc sửa mã
  nguồn tiến trình GUI/desktop.
---

# Rà Soát Đóng Gói & Thực Thi An Toàn

Áp dụng checklist này trước khi báo hoàn tất các tác vụ đóng gói hoặc xử lý tiến trình desktop:

1. **Kiểm soát Dependency ẩn:** Rà soát toàn bộ thư viện nạp động (`importlib`, lazy import, reflection, plugin drivers) để khai báo tường minh (`import ...`) hoặc thêm cờ đóng gói (`--collect-all`, `--hidden-import`), tránh thiếu thư viện lúc chạy thực tế.
2. **Pre-flight Smoke Test (Bắt buộc):** Sau khi biên dịch hoặc sửa mã nguồn liên quan đến tiến trình khởi động, phải chạy khởi động thử ứng dụng thực tế và kiểm tra luồng bắt lỗi trước khi báo hoàn tất.
3. **Thread-Safety & File Locks:**
   * Đảm bảo các thao tác cập nhật GUI/UI chỉ chạy trên Main Thread (qua Queue/dispatcher), không gọi trực tiếp từ worker thread.
   * Lọc bỏ các file khóa tạm (như `~$*.xlsx`, `~$*.docx`) khi quét thư mục để tránh lỗi `Permission denied`.