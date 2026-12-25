---
name: skill-evolve
description: >-
  Chưng cất bài học thực nghiệm sau khi sửa lỗi lặp lại hoặc tìm ra mẹo kỹ
  thuật thành cập nhật gọn (1–3 dòng) cho AGENTS.md, .agents/WORKLOG.md hoặc
  SKILL.md mới (chờ duyệt trước khi ghi).
---

# Tiến Hóa Rule & Skill Từ Lỗi Thực Tế

Mượn cơ chế *harnessing-level recursion*: biến kinh nghiệm vừa kiểm chứng thành trí nhớ bền vững mà không làm phình context.

1. **Đối chiếu tương phản (3 dòng):**
   * *Vấn đề cũ:* Agent đã sai hoặc chậm ở bước nào?
   * *Nguyên nhân gốc:* Thiếu ràng buộc nào trong rule/skill/tool?
   * *Cách sửa đã chạy thật:* Thay đổi cụ thể nào giải quyết được lỗi?
2. **Chọn đúng tầng lưu trữ (Anti-bloat):**
   * Bẫy kỹ thuật hoặc quy ước riêng của một dự án $\rightarrow$ thêm **1–3 dòng** vào `AGENTS.md` hoặc mục `Decisions` trong `.agents/WORKLOG.md`.
   * Quy trình lặp lại nhiều bước $\rightarrow$ tạo hoặc cập nhật `.agents/skills/<tên-ngắn>/SKILL.md` (tên 1–2 từ, giữ dưới 60 dòng).
   * Không ghi lỗi nhất thời hay log chi tiết vào rule toàn cục (`GEMINI.md`).
3. **Soát trùng & chờ duyệt:**
   * Đọc file đích trước; nếu đã có ý tương tự thì **gộp/thay thế** thay vì viết thêm dòng mới.
   * Trình bày đoạn dự kiến thêm/sửa và chờ người dùng xác nhận (`ok`/`y`) rồi mới ghi file.