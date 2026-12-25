---
name: probe-fix
description: >-
  Áp dụng Propose–Probe–Compose bản gọn cho bug khó hoặc bài toán có 2 hướng
  sửa ngang nhau: thử nghiệm đối chiếu bằng subagent độc lập trên cùng lệnh
  test rồi tổng hợp lời giải từ bằng chứng thực tế.
---

# Thử Nghiệm Đối Chiếu Hai Hướng Sửa

Mượn cơ chế *Propose–Probe–Compose* của Harness² ở quy mô gọn, chỉ dùng khi có lệnh repro/test kiểm chứng được.

1. **Điều kiện kích hoạt (tránh tốn quota vô ích):**
   * Chỉ dùng khi lỗi đã sửa >= 2 lần chưa dứt, hoặc có đúng 2 hướng kiến trúc/fix cạnh tranh ngang nhau. Bỏ qua với bug nhỏ hay lỗi typo.
2. **Propose (Chốt 2 phương án tương phản + 1 bài test chung):**
   * *Hướng A (Sửa hẹp):* Vá tối thiểu tại điểm phát sinh lỗi, ít đụng code xung quanh.
   * *Hướng B (Sửa gốc):* Đổi cấu trúc hoặc luồng xử lý tận gốc.
   * Chọn sẵn **1 lệnh repro/test duy nhất** để chấm cả A và B công bằng.
3. **Probe (Chạy thử tách biệt):**
   * Dùng `invoke_subagent` (chọn `Workspace: "branch"` hoặc `"share"` khi sửa song song trong Git repo; nếu không hỗ trợ worktree thì chạy tuần tự và hoàn tác sạch giữa 2 lần thử).
   * Mỗi nhánh chỉ trả về: diff tóm tắt, output chạy lệnh test chung, và tác dụng phụ phát hiện được.
4. **Compose (Tổng hợp từ bằng chứng):**
   * Đối chiếu kết quả chạy thật của A và B (không đoán theo cảm tính).
   * Chọn phương án đạt hoặc gộp điểm mạnh của cả hai vào bản cuối, rồi chạy lại toàn bộ test/lint xác nhận **Đạt** trước khi kết luận.