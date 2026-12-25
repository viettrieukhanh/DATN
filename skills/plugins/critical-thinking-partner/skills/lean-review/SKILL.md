---
name: lean-review
description: >-
  Review chất lượng và độ gọn code (chắt lọc từ ponytail-review): đọc cả
  caller/callee/test, tìm bug, rủi ro bảo mật/mất dữ liệu, lỗi chịu tải, test
  thiếu và code dư thừa. Kích hoạt khi review code, kiểm tra PR/commit, dọn code
  thừa hoặc rà soát trước khi chốt mốc đồ án và đóng gói tool.
---

# Review Code Sâu & Tinh Gọn

Soi thay đổi như người trực tiếp vận hành và sửa lỗi về sau; chỉ báo cáo phát hiện có căn cứ, chưa tự sửa code nếu chưa được yêu cầu.

1. **Đọc đủ ngữ cảnh (không chỉ đọc diff):**
   * Xác định phạm vi cần soi (file/commit/PR được chỉ định; mặc định là thay đổi chưa commit hoặc commit gần nhất).
   * Đọc cả các caller gọi tới hàm vừa sửa, hàm được gọi bên trong, test và config liên quan; `grep` toàn bộ caller nếu thay đổi chữ ký hoặc giá trị trả về.
2. **Soi theo thứ tự ưu tiên:**
   * *Bug:* sai logic, crash, sót edge case (rỗng, `0`, phần tử cuối, múi giờ, làm tròn), vỡ caller hoặc chỉ vá 1 nhánh gọi mà bỏ quên hàm dùng chung.
   * *Rủi ro:* lỗ hổng bảo mật (injection, hardcode secrets, thiếu kiểm tra input), mất dữ liệu (nuốt lỗi, ghi sai thứ tự, thiếu transaction).
   * *Chịu tải & Tốc độ:* race condition, N+1 query, danh sách/bộ nhớ phình vô hạn, `O(n^2)` trên dữ liệu lớn, lặp lại xử lý nặng trong vòng lặp.
   * *Thiếu test:* logic rủi ro (nhánh rẽ, parser, tiền tệ, bảo mật, ghi DB, sửa bug) chưa có test bắt lỗi.
   * *Độ gọn (Lean):* code chết, option/config không dùng, wrapper/abstraction chỉ phục vụ 1 chỗ, tự viết lại thứ repo hoặc stdlib/thư viện đã cài làm sẵn, hàm ôm quá nhiều việc khác nhau.
3. **Kỷ luật báo cáo:**
   * **Mỗi phát hiện phải kèm tình huống hỏng cụ thể** (`input/trạng thái X -> kết quả sai Y` tại `file:line`); bỏ qua góp ý cảm tính.
   * Ghi chú `shortcut: <giới hạn>, <khi nâng cấp>` là quyết định chủ đích — chỉ cảnh báo nếu tải thực tế đã vượt ngưỡng.
   * Chia 3 nhóm (bỏ nhóm rỗng): **Phải sửa** | **Nên sửa** | **Gợi ý gọn thêm**, đánh số liên tục (`1, 2, 3...`) và đề xuất cách sửa gọn nhất (ưu tiên xóa code thừa).
   * Chốt bằng: `Kết luận: Đạt.` hoặc `Kết luận: Cần sửa mục <số> trước.` kèm `Chưa kiểm:` nếu có phần quan trọng chưa chạy kiểm chứng.