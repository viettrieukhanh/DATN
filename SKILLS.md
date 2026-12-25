# SKILLS.md — Bộ Plugin & Skill AI Agent cho Dự án DATN

Tài liệu này tổng hợp đầy đủ **30 plugin** (14 plugin bên ngoài đang bật + 1 plugin đóng gói sẵn + 15 plugin cài sẵn/đang tắt) và **3 skill cục bộ** trên máy hiện tại để chuyển sang máy mới nhanh và không sót công cụ nào.

---

## 1. Plugin & Skill đóng gói sẵn trong repo (`skills/`)

Được lưu trong `skills/` (tách khỏi `.agents/` để tránh nạp trùng rule trên máy hiện tại):

1. **Plugin `critical-thinking-partner` (`critical` v1.2.0)** — [skills/plugins/critical-thinking-partner/](skills/plugins/critical-thinking-partner/plugin.json)
   - **Rule toàn cục:** `rules/GEMINI.md` (v5.1 — phản biện, rào chắn an toàn, Answer-first, YAGNI).
   - **7 skills:** `excel-data-workflow`, `harness-check`, `lean-review`, `probe-fix`, `python-packaging-safety`, `skill-evolve`, `viet-bao-cao`.
2. **3 skill cục bộ dự án WebGIS** — [skills/custom/](skills/custom/)
   - `postgis-spatial-queries` — chuẩn PostgreSQL/PostGIS (`EPSG:4326`, `GiST`, parameterized query, transaction).
   - `react-maplibre-expert` — chuẩn `react-map-gl/maplibre`, Zustand, `gl=VN&hl=vi`, tối ưu `<Source>`/`<Layer>`.
   - `github-pr-reviewer` — quy chuẩn Conventional Commits, rà soát secret và kiểm chứng trước khi commit/PR.

### Lệnh chép sang cấu hình Antigravity trên máy Windows mới

```powershell
Copy-Item -Recurse -Force ".\skills\plugins\critical-thinking-partner" "$env:USERPROFILE\.gemini\config\plugins\"
Copy-Item -Recurse -Force ".\skills\custom\*" "$env:USERPROFILE\.gemini\config\skills\"
```

---

## 2. 6 Plugin cài trực tiếp từ GitHub (`git clone`) — đang hoạt động

| Plugin | Repository GitHub | Skills / Thành phần chính |
| :--- | :--- | :--- |
| `anthropic-skills` (`v1.0.0`, 20 skills) | https://github.com/anthropics/skills.git | `docx`, `xlsx`, `pptx`, `pdf`, `frontend-design`, `mcp-builder`, `webapp-testing`, `skill-creator`, `canvas-design`, `algorithmic-art` |
| `archify` (6 skills) | https://github.com/tt-a1i/archify.git | `archify`, `archify-review`, `archify-tuning`, `simplify-codebase`, `test-value` |
| `codegraph` (2 skills + MCP) | https://github.com/colbymchenry/codegraph.git | MCP `codegraph_explore`, `add-lang`, `agent-eval` |
| `diagram-design` (1 skill, `v2.6`) | https://github.com/cathrynlavery/diagram-design.git | `diagram-design` (xuất HTML/SVG/PNG sơ đồ kiến trúc, ERD, Use Case, Data Flow) |
| `humanizer` (1 skill) | https://github.com/blader/humanizer.git | `humanizer` |
| `ponytail` (6 skills) | https://github.com/dietrichgebert/ponytail.git | `ponytail`, `ponytail-review`, `ponytail-audit`, `ponytail-debt`, `ponytail-gain`, `ponytail-help` |

### Lệnh clone nhanh cả 6 plugin trên máy Windows mới (PowerShell)

```powershell
$p = "$env:USERPROFILE\.gemini\config\plugins"
New-Item -ItemType Directory -Force -Path $p | Out-Null
git clone https://github.com/anthropics/skills.git "$p\anthropic-skills"
git clone https://github.com/tt-a1i/archify.git "$p\archify"
git clone https://github.com/colbymchenry/codegraph.git "$p\codegraph"
git clone https://github.com/cathrynlavery/diagram-design.git "$p\diagram-design"
git clone https://github.com/blader/humanizer.git "$p\humanizer"
git clone https://github.com/dietrichgebert/ponytail.git "$p\ponytail"
```

*(Lưu ý: với `codegraph`, nếu dùng MCP local cần chạy thêm bước build/install trong repo; với plugin khác cần kiểm tra `plugin.json` nếu Antigravity yêu cầu.)*

---

## 3. 8 Plugin từ Antigravity Marketplace — đang hoạt động

Mở **Plugins Manager** trong Antigravity để cài/bật lại (kèm đăng nhập MCP nếu dùng):

| Plugin | Nguồn / Link repo | Kỹ năng chính |
| :--- | :--- | :--- |
| `cloudflare` (`v1.0.4`) | https://github.com/cloudflare/skills | `cloudflare`, `cf-cli`, `wrangler`, `workers-best-practices`, `cloudflare-one`, `turnstile-spin` |
| `context7` (`v1.0.1`) | https://github.com/upstash/context7 | MCP `resolve-library-id`, `query-docs`, skill `context7-mcp` |
| `chrome-devtools-plugin` (`v1.14.0`) | https://github.com/ChromeDevTools/chrome-devtools-mcp | `chrome-devtools`, `a11y-debugging`, `debug-optimize-lcp`, `memory-leak-debugging`, `cookie-debugging` |
| `data-agent-kit-plugin` (`v1.4.0`) | https://github.com/GoogleCloudPlatform/data-agent-kit-plugin | `ml-best-practices`, `managing-python-dependencies`, `notebook-guidance`, `schema-mapping` |
| `figma` (`v2.2.239`) | https://github.com/figma/mcp-server-guide | `figma-design-to-code`, `figma-use`, `figma-code-connect`, `figma-implement-motion` |
| `superpowers` (`v7.0.2`) | https://github.com/obra/superpowers | `brainstorming`, `writing-plans`, `executing-plans`, `systematic-debugging`, `test-driven-development`, `verification-before-completion` |
| `tavily` (`v2.4.2`) | https://github.com/tavily-ai/skills | MCP `tavily_*`, `tavily-search`, `tavily-research`, `tavily-list`, `tavily-monitor` |
| `demolab` | Antigravity Marketplace (`demolab`) | `deep-research`, `gemini-frontend-design`, `nano-banana-parallax` |

---

## 4. 15 Plugin khác đã cài trên máy (chưa nạp / đang tắt trong phiên)

Ghi nhận đầy đủ từ `%USERPROFILE%\.gemini\config\plugins\` để tiện bật lại nếu cần:

**Có repo GitHub (6):**
- `firebase` (`v1.0.3`, 13 skills) — https://github.com/firebase/agent-skills
- `gemini-api` (`v2.16.0`, 6 skills) — https://github.com/google-gemini/gemini-skills
- `google-cloud-developer` (`v1.1.30`, 5 skills) — https://github.com/google/skills
- `mobbin` (`v1.5.0`, 4 skills) — https://github.com/mobbin/skills
- `postman` (`v0.2.0`, 20 skills) — https://github.com/postmanlabs/postman-plugin
- `vercel-plugin` (`v0.57.0`, 41 skills) — https://github.com/vercel/vercel-plugin

**Tích hợp Google / Antigravity (9):**
- `android-cli-plugin` (`v1.0.16625370`), `gdocs`, `gdrive`, `gmail`, `gsheets`, `gslides`, `google-antigravity-sdk`, `google-developer-knowledge` (https://developers.google.com/knowledge), `google_maps_platform`.
