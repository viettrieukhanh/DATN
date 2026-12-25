---
name: harness-check
description: >-
  Khám sức khỏe bộ harness của workspace (rules, memory, hooks, verify scripts,
  skills, plugins) để tìm điểm thiếu, trùng lặp hoặc nguy cơ tràn context.
---

# Kiểm Tra Sức Khỏe Harness Dự Án

Rà soát nhanh (chỉ đọc, chưa sửa) theo khung thành phần quanh model rồi đề xuất vá đúng chỗ hổng:

1. **Thu thập hiện trạng workspace:**
   * Kiểm tra `AGENTS.md` / `GEMINI.md` (độ dài có gần ngưỡng 24 KB?), `.agents/WORKLOG.md` (có vượt 80 dòng?), `.agents/verify.ps1`, `.agents/hooks.json`, `.agents/skills/*/SKILL.md`.
   * Kiểm tra danh sách plugin/skill đang nạp trong phiên xem có kỹ năng bị cắt vì tràn context budget hoặc chồng chéo vai trò không.
2. **Đánh giá theo 5 tiêu chí thực dụng:**
   * *Rules & Guardrails:* Có lệnh build/lint/test chuẩn xác và rào chắn an toàn không? Có mâu thuẫn giữa rule toàn cục và rule dự án không?
   * *Memory:* Có `.agents/WORKLOG.md` và hook `SessionStart` nạp ngữ cảnh đầu phiên chưa?
   * *Verification & Scripts:* Có kiểm chứng cơ học tự chạy khi sửa code (`.agents/verify.ps1` + hook `Stop`) chưa?
   * *Skills & Subagents:* Có tách tác vụ lặp thành skill on-demand thay vì nhồi hết vào rule luôn bật chưa?
   * *Plugins:* Có bật thừa plugin chuyên biệt ngoài nhu cầu hiện tại không?
3. **Xuất bảng chẩn đoán gọn:**
   * Bảng `Thành phần | Trạng thái | Vấn đề | Đề xuất cụ thể`.
   * Hỏi chốt hạng mục người dùng muốn xử lý trước khi tạo/sửa file.