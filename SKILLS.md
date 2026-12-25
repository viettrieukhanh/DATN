# SKILLS.md — Bộ Plugin & Skill AI Agent cho Dự án DATN

Tài liệu này tổng hợp toàn bộ **plugin, rule và skill** đang dùng trong Antigravity để khi chuyển sang máy mới có thể cài lại nhanh và đồng bộ cách làm việc.

---

## 1. Plugin & Skill đi kèm sẵn trong repo (`skills/`)

Các gói dưới đây được đóng gói sẵn trong thư mục `skills/` (tách khỏi `.agents/` để tránh nạp trùng rule trên máy hiện tại):

1. **Plugin `critical-thinking-partner` (`critical` v1.2.0)** — [skills/plugins/critical-thinking-partner/](skills/plugins/critical-thinking-partner/plugin.json)
   - **Rule toàn cục:** `rules/GEMINI.md` (v5.1 — phản biện, rào chắn an toàn, Answer-first, YAGNI).
   - **7 skills đi kèm:** `excel-data-workflow`, `harness-check`, `lean-review`, `probe-fix`, `python-packaging-safety`, `skill-evolve`, `viet-bao-cao`.
2. **3 skill cục bộ cho dự án WebGIS** — [skills/custom/](skills/custom/)
   - `postgis-spatial-queries` — chuẩn PostgreSQL/PostGIS (`EPSG:4326`, `GiST`, parameterized query, transaction).
   - `react-maplibre-expert` — chuẩn `react-map-gl/maplibre`, Zustand, `gl=VN&hl=vi`, tối ưu `<Source>`/`<Layer>`.
   - `github-pr-reviewer` — quy chuẩn Conventional Commits, rà soát secret và kiểm chứng trước khi commit/PR.

### Lệnh chép sang cấu hình Antigravity trên máy Windows mới

Chạy 2 lệnh PowerShell sau tại thư mục gốc repo `DATN`:

```powershell
Copy-Item -Recurse -Force ".\skills\plugins\critical-thinking-partner" "$env:USERPROFILE\.gemini\config\plugins\"
Copy-Item -Recurse -Force ".\skills\custom\*" "$env:USERPROFILE\.gemini\config\skills\"
```

*(Lưu ý: không đặt bản sao vào `.agents/` nếu đã chép vào `%USERPROFILE%\.gemini\config\` để tránh nạp trùng rule.)*

---

## 2. Danh sách Plugin / Skill mã nguồn mở đang sử dụng

| Plugin | Nguồn / Link | Kỹ năng chính |
| :--- | :--- | :--- |
| `anthropic-skills` (`v1.0.0`) | https://github.com/anthropics/skills | `docx`, `xlsx`, `pptx`, `pdf`, `frontend-design`, `mcp-builder`, `webapp-testing`, `skill-creator` |
| `superpowers` (`v7.0.2`) | https://github.com/obra/superpowers | `brainstorming`, `writing-plans`, `executing-plans`, `systematic-debugging`, `test-driven-development`, `verification-before-completion` |
| `ponytail` (`v5.3.3`) | https://github.com/DietrichGebert/ponytail | `ponytail`, `ponytail-review`, `ponytail-audit`, `ponytail-debt` |
| `archify` | https://github.com/tt-a1i/archify | `archify`, `archify-review`, `archify-tuning`, `simplify-codebase`, `test-value` |
| `codegraph` (`v1.6.4`) | https://github.com/colbymchenry/codegraph | MCP `codegraph_explore`, `add-lang`, `agent-eval` |
| `humanizer` | https://github.com/blader/humanizer | `humanizer` |
| `cloudflare` (`v1.0.4`) | https://github.com/cloudflare/skills | `cloudflare`, `cf-cli`, `wrangler`, `workers-best-practices`, `cloudflare-one` |
| `context7` (`v1.0.1`) | https://github.com/upstash/context7 | MCP `resolve-library-id`, `query-docs`, skill `context7-mcp` |
| `tavily` (`v2.4.2`) | https://github.com/tavily-ai/skills | MCP `tavily_*`, `tavily-search`, `tavily-research`, `tavily-list`, `tavily-monitor` |
| `chrome-devtools-plugin` (`v1.14.0`) | https://github.com/ChromeDevTools/chrome-devtools-mcp | `chrome-devtools`, `a11y-debugging`, `debug-optimize-lcp`, `memory-leak-debugging` |
| `figma` (`v2.2.239`) | https://github.com/figma/mcp-server-guide | `figma-design-to-code`, `figma-use`, `figma-code-connect` |
| `data-agent-kit-plugin` (`v1.4.0`) | https://github.com/GoogleCloudPlatform/data-agent-kit-plugin | `ml-best-practices`, `managing-python-dependencies`, `notebook-guidance` |
| `demolab` | Antigravity Marketplace (`demolab`) | `deep-research`, `gemini-frontend-design`, `nano-banana-parallax` |

---

## 3. Ghi chú cài lại trên máy mới

- **Các plugin có trên Antigravity Plugins Manager** (`superpowers`, `cloudflare`, `context7`, `tavily`, `chrome-devtools-plugin`, `figma`, `data-agent-kit-plugin`, `demolab`): mở Plugins Manager trong Antigravity để cài/bật trực tiếp và đăng nhập lại tài khoản MCP (nếu dùng).
- **Các plugin cài từ GitHub** (`ponytail`, `archify`, `codegraph`, `humanizer`, `anthropic-skills`): clone trực tiếp từ link GitHub ở bảng trên vào `%USERPROFILE%\.gemini\config\plugins\` hoặc cài theo hướng dẫn trong từng repo (riêng `codegraph` cần build/cài binary nếu dùng MCP local).
