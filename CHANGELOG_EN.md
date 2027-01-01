# Changelog

> [简体中文](./CHANGELOG.md)

This file records significant dsh-qqbot updates from a product perspective, focusing on user-visible changes.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [0.52.0] - 2026-12-31

### Added: Email access + Smart Enhancements (hub module) + settings tab reorganisation

- **New "Email & Communication" tab** (25 top-level tabs): zero-dependency IMAP4rev1 / SMTP client supporting QQ Mail, NetEase 163, Outlook, Gmail and custom IMAP/SMTP; account line format `provider|email|secret|label|auth|imapHost:port|smtpHost:port` with `password` or `oauth2`; tools `email_status/test/folders/list/search/read/send/mark`; sending requires admin + `confirm=true`; reading redacts phone/ID/bank numbers; credentials are stored per bot and never echoed.
- **New "Smart Enhancements" tab**: external-content guard (prompt-injection / role hijack / system-prompt extraction detection, applied to web and mail content), smart inbox (to knowledge base / to-do), group style learning (sample analysis → confirmed apply to persona), cross-group broadcast, multi-bot task handoff (only explicitly handed-off messages are shared; inbox isolated per appId), group mini-games (sign-in / points / guess / lucky draw / leaderboard), image-to-table/formula/text, one-click plugin upgrade & rollback (ZIP backup, tar.gz parsing, sha512 verification, admin + `confirm=true`).
- **Dependency panel**: built-in `mail-builtin` and service `svc-email` entries.
- **Multi-bot isolation**: hub state and mail cache live under per-appId bot data dirs; new `test-v0520.mjs` covers mock IMAP/SMTP round trips and multi-bot isolation; all 42 tests pass.
- **Basic-to-upgraded**: handoff anti-loop (max 4 hops, 20 msgs/min per pair); inbox batch rename; broadcast pin/schedule/read receipts/recall; idiom chain, song guessing and daily tasks; external-content guard on PDF/file/web knowledge ingestion and retrieval context; automation `member_join` / `cold_topic` triggers and `automation_trigger`; per-group quiet rules and morning backlog digest; budget degrade warning ratio, cheap model hint and alert; `image_extract` local paths restricted to the bot's own directories.
- Added open-source docs (CONTRIBUTING / SECURITY / SUPPORT / ARCHITECTURE / DEVELOPMENT), theme/layout configuration guide and an AI form-change prompt + template plugin.

## [0.51.0] - 2026-12-31

### Added: Runtime dependency panel and unified hover glow

- **New "Runtime Environment & Dependencies" tab** (23 tabs in total): inventories 28 dependencies (4 bundled / 16 external / 8 services) with per-item status, purpose and impact, plus a persistent readiness banner across tabs. Current state: 22 ready, 3 missing (rclone / PyMuPDF / pytesseract), 3 unconfigured.
- **No silent installs**: `puppeteer-core` and `silk-wasm` are bundled; external pip/npm dependencies require a confirmation dialog explaining what will be installed, why it is needed and its impact; system packages only show a copyable command; repair-engine pip installs also require explicit confirmation.
- **Cross-platform Chromium detection** for code-animation video (CHROME_PATH, common install paths and PATH instead of a hard-coded macOS path).
- **Unified hover glow**: all clickable tabs, buttons, role pills and theme swatches reuse the same three-layer halo as the main card on hover (including the classic theme); toggle switches keep their original ring. Fixed the modal being clipped/offset while hovering the main card by removing the hover transform containing block.
- Added `test-v0510.mjs`, updated historical test assertions; all 41 test files pass; version bumped to `0.51.0`.

## [0.35.0] - 2026-12-30

### Cleanup: duplicate options consolidated into unified entries

- **All feature-level model choices now live only in 模型与提示词 → 统一模型库**:
  - Under 图片模型: vision-understanding toggle, vision model, sticker management model.
  - Under 大语言模型: repair model (optional), scheduled AI job default model, translation model.
  - Removed the duplicated model inputs from Stickers, Productivity, Translation/Usage and Diagnostics & Repair; the repair panel now reads the repair model from the registry.
- **Merged duplicate blacklist entries**: removed the “黑名单用户 OpenID” field from Permissions & Security; user blacklist is managed only at the top User Management → 黑名单 (legacy `extras.security.blacklist` still honored for compatibility, just no longer shown).
- **Clarified the two auto-voice-reply options**: renamed `voiceDialog.autoReply` to “语音消息触发的回复自动回语音” to distinguish it from the TTS “自动语音回复（短文字回复直接发成语音条）” switch.
- Removed any remaining duplicate “大语言模型” input; the LLM category in the unified registry remains, and the main chat model still inherits the DSH default.
- Added `test-v0350.mjs` (6 checks); all 23 suites / **174 checks** pass; version bumped to `0.35.0`.

## [0.34.0] - 2026-12-30

### Changed: Python path field hidden in office toolbox; auto-detect Python

- Removed the “Python 路径（留空用全局 pythonBin）” input and its hint from 图片与文件 → 办公文件工具箱.
- The backend now auto-detects Python: configured path or `QQBOT_PYTHON` first, then falls back to `python3`, `python` (and `py` on Windows); when none works it returns a readable Chinese error listing the missing Python packages.
- Legacy `extras.officeTools.pythonBin` / global `extras.pythonBin` config remains compatible, just no longer shown in the UI.
- Added `test-v0340.mjs` (4 checks); all 22 suites / **168 checks** pass; version bumped to `0.34.0`.

## [0.33.0] - 2026-12-30

### Changed: office toolbox toggle hidden, always on by default

- Removed the “启用办公文件工具箱” switch from 图片与文件 → 办公文件工具箱; the module is always on by default, and legacy `enabled: false` no longer disables it.
- Moved the feature description (`office_create` / `pdf_tool` / `image_convert` / exports) directly under the “办公文件工具箱” heading so it is visible at a glance.
- Kept the remaining `extras.officeTools` settings (Python path, batch image limit, default compression quality) and config validation compatibility.
- Added `test-v0330.mjs` (4 checks); all 21 suites / **164 checks** pass; version bumped to `0.33.0`.

## [0.32.0] - 2026-12-30

### Changed: vision-understanding toggle moved under the Image-model category

- Moved the “启用视觉理解” (Enable vision understanding) toggle from “图片与文件” to “模型与提示词 → 统一模型库 → 图片模型”, directly below the image-model list.
- Removed the old “视觉模型” input from “图片与文件”; both controls are gone from their old location. That tab now contains send directories, media cleanup notes and the office toolbox only.
- Vision config/runtime is unchanged (`vision.enabled` / `provider` / `model` kept); only the settings entry point moved. Global search now files “视觉理解 / 视觉模型” under the Models & prompts theme.
- Added `test-v0320.mjs` (5 checks); version bumped to `0.32.0`.

## [0.31.0] - 2026-12-29

### Fixed & changed: collapsible User Management + standalone Quark Cloud Drive module

- **User Management is now collapsible**: the header has a chevron button to fold/unfold the five role lists; it participates in "Collapse all / Expand all" and can be located from global settings search.
- **Quark Cloud Drive is now a standalone module**: a dedicated collapsible "夸克网盘" theme card in settings, no longer just a provider option inside cloud-drive import. It provides official authorization link / QR code, authorization-code submit, status check, save, test, browse, download and import into the AI knowledge base (30 files / 50MB per file / 100MB total per import).
- The generic cloud-drive import module now keeps WebDAV / local sync folder / rclone / China Mobile Cloud Drive only, avoiding duplication with the standalone Quark module; global search adds Quark and User Management entries.
- New `test-v0310.mjs` (5 checks); all 19 suites / **155 checks** pass; version bumped to `0.31.0`.

## [0.30.0] - 2026-12-29

### Removed: the "Models & prompts → LLM" setting

- Removed the main chat model setting end-to-end (not just hidden in the UI): settings input, form defaults, draft validation, `EDITABLE_KEYS`, model-registry auto-seeding of "current main model", and the global search index entry.
- Config schema (`lib/config.js` / `lib/config.d.ts`) and the write whitelist no longer accept top-level `provider` / `model`; `config.set` / `bots.configSet` reject them with "unsupported field".
- Legacy `provider` / `model` left in old configs or backups is stripped from `config.get`, excluded from backup export, ignored on backup import, and filtered out of multi-bot snapshots/registry entries.
- Runtime no longer reads plugin-level `provider` / `model`: the main chat model follows the DSH default chain (settings.yaml → host agentDefaultModel → built-in fallback); scheduled AI jobs, translation, usage stats and extras only use their own configured model or inherit the DSH default.
- Independent model settings (vision, sticker management, repair, scheduled AI jobs, translation) are unchanged and still pick from the unified model registry.
- New `test-v0300.mjs` (5 checks); all 18 suites / **150 checks** pass; version bumped to `0.30.0`.

## [0.29.0] - 2026-12-29

### Reworked: Quark Cloud Drive now uses the official Skill OAuth and official APIs

- Removed the previous cookie-based web API implementation and bundled the official Quark Cloud Drive Skill (`quarkclouddrive` 1.0.20) CLI runtime under `lib/extras/knowledge/quarkcloud/`.
- The Quark Cloud Drive entry in Settings → Drive Connections no longer asks for a cookie: clicking "Get authorization link / QR code" calls the official CLI to produce the Quark Open Platform OAuth page URL and QR code. After approving in the Quark app or via the link, paste the authorization code shown by the official page and click "Submit authorization code", or click "Check authorization status".
- Directory browsing and file download both go through the official Skill `browse` / `download` commands; the `drive-pc.quark.cn` web endpoints and plaintext cookie storage are gone.
- Credentials use the official CLI's local config and are isolated per bot under `<knowledge dir>/quarkcloud-home/`. Removing a drive config never touches files in Quark Drive.
- Knowledge-base import keeps the existing limits (30 files per run, 50MB per file, 100MB total) and auto-parse / AI classification behavior.
- Added RPC `drives.quarkAuth` (start / status / token) and rewrote `test-v0260.mjs` for the official Skill flow; all regression tests pass.

## [0.28.0] - 2026-12-29

### Fixed: deleting an auto-seeded "currently in use" model in the model registry did nothing

- Symptom: entries auto-seeded from active config (Current vision model / Current sticker model / Current main model) reappeared right after clicking Delete.
- Cause: `seedModelRegistry` re-added them from active config on every render, so deleting only changed the list for one frame.
- Fix: the model registry now supports a per-bot `hidden` list (`category|provider/model`). Deleting an item records it in `hidden` so it is not auto-seeded again; manually re-adding the same model clears the hidden key and restores it.
- Deleting only hides the model from the library and pickers; it does **not** change active config fields.
- Frontend/backend registry normalization and validation accept `hidden`; old configs stay compatible. Added `test-v0280.mjs` (5 tests); 17 suites / **144 tests** pass.

## [0.27.0] - 2026-12-29

### Changed: Drive Connections is now a standalone feature

- Under Settings → Search & Reading, "Drive Connections" has been split out of the AI Knowledge File Manager panel into its own feature block: "Drive Connections (WebDAV / local folder / rclone / China Mobile Cloud Drive / Quark Cloud Drive)".
- The standalone panel adds an "Import to knowledge folder" dropdown (defaults to knowledge root; existing category folders selectable) and the import notice shows the target folder; imported files still honor the auto-parse / AI classify preferences.
- The AI Knowledge File Manager now only handles local files (path/list/upload/delete/parse/AI classify); its empty-folder hint points to the Drive Connections feature above.
- Global settings search has a separate Drive Connections entry (matches 网盘 / 夸克 / 移动云盘 / WebDAV / rclone) and the knowledge index no longer mixes in drive keywords.
- Added `test-v0270.mjs` (5 tests, including RPC import into a specific knowledge subfolder); 16 suites / **139 tests** pass.

## [0.26.0] - 2026-12-29

### Added: Quark Cloud Drive support for knowledge-base drive ingestion

- New drive provider "Quark Cloud Drive (Cookie auth, read-only browse & import)" implemented in pure Node (no Python or extra deps): lists files via the Quark web API with pagination and downloads files via `file/download` for ingestion.
- Usage: log in at pan.quark.cn in a browser → F12 Network → pick any `drive-pc.quark.cn` request → copy the whole `Cookie` request header → paste it under Settings → AI Knowledge Base → Drive Connections → Quark Cloud Drive. The cookie is stored only in the current bot's config and never returned to the UI; invalid/expired cookies show a readable prompt.
- Supports root/folder browsing (enter, go up, path title, refresh) and importing a file or whole folder (same 30 files / 50MB per file / 100MB total limits, auto-parse & AI organize).
- Note: the supplied third-party Python module only covers listing/search/upload/share/transfer and has no download-from-own-drive method; we reimplemented only read-only browse + download in Node and did not enable upload/share/transfer.
- Version bumped to `0.26.0`; added `test-v0260.mjs` (6 tests); 15 suites / **134 tests** pass.

## [0.25.0] - 2026-12-29

### Added: China Mobile Cloud Drive support for knowledge-base drive ingestion

- New drive provider "China Mobile Cloud Drive (official Skill, no speed limit)" bundling the official `cm-cloud-manage` Skill v2.0.4 CLI scripts and dependencies (Python deps are bootstrapped automatically on first run).
- In Settings → AI Knowledge Base → Drive Connections, pick China Mobile Cloud Drive, click "Get auth link / QR code", scan with the China Mobile Cloud app or open the link, then click "I've completed authorization". Existing Cloud Drive entries get an "Authorize / QR code" button too.
- After authorization you can browse Personal Cloud folders (enter / go up / path title), import a file or whole folder into the current knowledge folder (same 30 files / 50MB per file / 100MB total limits, with auto parse & AI organize), and test the connection.
- Strict multi-bot isolation: credentials live under each bot's knowledge dir in `cmcloud-home/.cmcloud`; unauthorized browse/test returns a readable Chinese guide instead of raw errors.
- New RPC `drives.cmcloudAuth` on `dsh-qqbot/knowledge`; version bumped to `0.25.0`; added `test-v0250.mjs` (6 tests, including a live call to the official auth CLI).

## [0.24.0] - 2026-12-29

### Added: 10 enhancement features

1. **Auto memory extraction** — buffers chat messages per conversation, extracts preferences/facts/events via the model every N messages (default 20) into long-term memory with `auto` tag (daily cap default 30); `memory_auto_extract` runs immediately.
2. **Web page change monitor** — `web_monitor_add/list/remove/check` or `name|url` lines in settings; periodic fetch + text diff, pushes a change summary to the last active conversation or a chosen target.
3. **Group signup chain & simple ledger** — `group_board` with `signup_create/join/list/close` and `ledger_add/list/reset` (split & balance hints), isolated per conversation; polls still use `qqbot_poll`.
4. **Chat weekly / monthly report** — message count, active members, speaker ranking, active hours, hot keywords; `chat_report` on demand plus scheduled auto delivery.
5. **AI automation rules** — keyword / schedule (HH:MM, weekday, day) / knowledge file change / web update triggers; reply, AI-generated reply, or notify actions; JSON rules in settings + `automation_add/list/remove`.
6. **Knowledge folder incremental sync** — scans local folders, adds/updates changed text files into the knowledge base and removes deleted ones; `knowledge_sync_now/status`.
7. **Multi-role voice presets** — configure `name=provider|voice|speed|tone`; `voice_preset_list/use` applies a preset per conversation (TTS conversation prefs now include `tone`).
8. **Global settings search** — search box at the top of the settings page across all 14 themes/sub-blocks; expands and scroll-highlights the matched section.
9. **Daily toolbox** — `toolbox` locally converts timestamps/units, formats JSON, generates passwords/UUIDs, Base64/URL encode/decode, hashes, QR links, and shortens URLs without spending tokens.
10. **Find sticker by image** — `sticker_find_by_image` labels the image with the sticker management model, then returns the closest 1~5 stickers with file paths.

### Fixed: unified model library mismatch

- **Model reference dropdown in the model library**: replaced the native `datalist` popup with a custom DSH-style picker panel (rounded corners matching the input, "搜索模型..." search box on top, grouped by provider, light-gray hover/selected rows, ✓ on the selected item; keyboard ↑/↓/Enter/Esc supported).


- Models already in use (main chat, vision, sticker management, repair, scheduled AI jobs, translation) are now automatically shown in their matching categories and selectable, fixing "all 6 categories show 0 but the main LLM below has a value". Adding/removing models writes these existing entries back.
- Version bumped to `0.24.0`; added `test-v0240.mjs` (6 tests); all 13 suites / **121 tests** pass. Not pushed to GitHub / published to npm yet.

## [0.23.0] - 2026-12-29

### Added: read-only "Plugin prompts" panel at the bottom of Models & prompts

1. **Read-only view of embedded prompts**: the bottom of the Models & prompts theme now shows every prompt the plugin embeds into model context (fixed system rule, per-turn scene info, recent group background, group/private extra prompts, persona, group digest, translation/bilingual, voice dialog mode, plus task prompts for enabled features: group minutes, knowledge classification, media summary, scheduled AI jobs, daily briefing, sticker labeling, repair, idle heartbeat).
2. **Strictly read-only**: no inputs, buttons or editable controls — only text with source/condition notes and live counts of active sections and characters.
3. **Live update on every setting**: the preview is computed from the current settings draft and recalculates automatically whenever any setting item changes, without saving first; prompts for disabled features are hidden.
4. **Version & tests**: bumped to `0.23.0`; new `test-v0230.mjs` (5 cases); 12 active suites now total **115 passing cases**. Not pushed to GitHub or published to npm yet (awaiting confirmation).

## [0.22.0] - 2026-12-29

### Added & Changed: Q&A/approvals split out + unified model registry

1. **Q&A/approvals independent**: split out of Chat & replies into its own theme card "提问与审批" (Q&A & approvals: answer questions and confirm sensitive actions in QQ), placed between Images & files and Voice & dialog; theme count 13 → 14 and `QQ_THEME_IDS` now includes `interact`.
2. **Unified model registry in Models & prompts**: at the top of the theme, manage models in 6 categories — LLM, video, image, moderation, voice, video generation. Each category header has the title left and a "＋" add button right, with the model list underneath (name + provider/model + remove); up to 100 per category and no duplicates inside a category.
3. **All model selectors use the registry**: main LLM, vision model, sticker management model, diagnostics repair model, scheduled AI jobs model and translation model now take candidates from the matching category (with an empty-list hint to add models above first).
4. **Config & storage**: new `modelRegistry` config key and `lib/shared/model-registry.js` (strict validation / lenient normalization / ref extraction), added to the save whitelist with whole-array replacement (so models can be deleted), stored per bot.
5. **Version & tests**: bumped to `0.22.0`; new `test-v0220.mjs` (5 cases); 11 active suites now total **110 passing cases**. Not pushed to GitHub or published to npm yet (awaiting confirmation).

## [0.21.0] - 2026-12-28

### Changed: settings reorganized into 13 "X & Y" themes (similar merged, duplicates consolidated)

1. **20 themes reduced to 13**, all named in the "X & Y" pattern: Chat & replies (chat + Q&A/approvals), Models & prompts, Images & files (+ office toolbox), Voice & dialog (TTS + voice dialog + media transcription + TTS cache), Stickers & creation (sticker library + workshop + auto-optimize), Groups & enhancements (group policy + summary + persona + group minutes + auto-compact + retry), Search & reading (search + papers + knowledge base/web reading), Video & music, Todos & schedules (todo board + briefing + AI jobs + subscription jobs panel), Translation & usage (translation + Token usage + cost panel), Permissions & security (isolation switch + capsule + matrix + slash command grants + access control + anti-spam/content safety), Memory & diagnostics (memory + runtime diagnostics + repair), plus Access & binding at the top.
2. **Duplicate cards removed** (interact / commands / paper / knowledge / creative / languageUsage / diagnostics / repair), all settings moved into the matching themes; no option was removed.
3. **Collapse fix**: `QQ_THEME_IDS` now matches the new 13-theme list, fixing the missing v0.18 themes in collapse-all.
4. **Version & tests**: bumped to `0.21.0`; new `test-v0210.mjs` (4 cases); ten active suites now total **105 passing cases**. Not pushed to GitHub or published to npm yet (awaiting confirmation).

## [0.20.1] - 2026-12-28

### Changed: "Enable permission isolation" moved to the top; permission capsule follows the toggle

1. **Switch on top**: the "Enable permission isolation" switch is moved out of the "Permission tiers" sub-block to the very top of the "Security & permissions" theme, as its first setting; the switch itself always stays clickable so it can be turned back on.
2. **Capsule linked**: the bot permission capsule (Chat / Work / Developer / Custom) now sits in the `.imqb-perm-dependent` fade container together with the matrix, hints and "Restore default preset" button; when isolation is off the whole area becomes gray-white (`opacity 0.42 + grayscale(1)`), capsule buttons are `disabled: busy || !permissions.enabled`, and everything restores when switched back on.
3. **Version & tests**: bumped to `0.20.1`; new `test-v0201.mjs` (3 cases); nine active suites now total **101 passing cases**. Pushed to GitHub (`fcd8616`) and published to npm as `0.20.1`.

## [0.20.0] - 2026-12-28

### Added: top-of-settings "User Management" five roles + slash-command drag-and-drop permission board

1. **Top "User Management" panel**: placed at the very top of the entire settings page (before every theme card), managing five mutually exclusive QQ OpenID lists: **Super Admin / Admin / Whitelist / Guest / Blacklist**. Adding an ID to a role removes it from the other roles automatically (one role per user); each role shows its member count; anyone not listed defaults to Guest; pairing-claimed owners are automatically Super Admin. The old tier lists in Security & Permissions moved here and are no longer duplicated.
2. **Runtime enforcement**: `PermissionService` adds `roleOf` (priority: Super Admin > Blacklist > Admin > Whitelist > Guest) with `tierOf` kept compatible with the three-tier matrix; **blacklisted users** are dropped by the gateway right after admission and denied all tools/slash commands (even when permission isolation is off; Super Admin is exempt); config schema, save validation and backup/restore all support the new fields.
3. **Slash-command permission board**: inside the Slash Commands theme, all slash commands are shown in a **two-column grid** (`/name`, aliases, description, granted-role badges). Drag on empty space to **marquee-select** multiple commands, Ctrl/⌘-click to multi-select, select all/clear; drag one or many cards onto the **four rounded-rectangle role blocks** below (Super Admin / Admin / Whitelist / Guest) to grant; click any block to inspect the commands available to that role, remove one by one or clear the whole block.
4. **Per-command grants**: new `permissions.commandGrants = { superadmin, admin, trusted, guest }` evaluated strictly by command name and alias groups (granting any alias grants the group, e.g. `/new`=`/reset`=`/clear`); removing a command from every block denies even admins; when `commandGrants` is absent the old three-tier command points are still derived for backward compatibility. Toggling command points in the matrix or switching the bot permission preset resets to derived defaults.
5. **Dimmed when isolation is off**: turning off "Enable permission isolation" fades and disables the command board together with the permission matrix (opacity 0.42 + grayscale(1)).
6. **Version & tests**: bumped to `0.20.0`; new `test-v0200.mjs` (8 cases); eight active suites now total **98 passing cases**.

## [0.19.1] - 2026-12-28

### Improved: dim subordinate options when "Enable permission isolation" is off

- In the Security & Permissions theme, turning off "Enable permission isolation" fades everything below the switch to gray-white: the permission matrix checkboxes, item descriptions, "Restore default preset" button and "Tier lists (QQ OpenID)" section (`opacity: 0.42` + `grayscale(1)` with a 0.18s transition).
- Interaction below is disabled while isolation is off (matrix checkboxes, reset button and OpenID fields are disabled with `not-allowed` cursor) and restores when switched back on.
- Version bumped to `0.19.1`; new `test-v0191.mjs` (3 cases); seven active regression suites now total 90 passing cases.

## [0.19.0] - 2026-12-28

### Added: AI knowledge-base file manager panel and cloud-drive import (per-bot folders)

1. **New settings panel**: a new "AI knowledge-base file management (v0.19.0 · local panel + cloud drives)" sub-panel inside the Knowledge & web reading theme. It shows the current folder location (breadcrumbs + local absolute path) at the top and a detailed file list below (name / type & size / parsed status / category & tags / actions), with new folder, upload (button or drag-and-drop, multiple files), delete, re-parse and "AI classify".
2. **Checkboxes**: "Auto-parse files" and "Let AI auto-organize after parsing" are stored per bot in `bots/<appId>/knowledge/manager.json` and applied to uploads and cloud imports.
3. **Auto-parse and AI classification**: parsing reuses knowledge-base extraction (txt/md/csv/json/html/docx/pptx/xlsx/pdf) and writes the index to `knowledge.json`; after parsing the model returns `{folder, tags}`, creates a category folder under `knowledge/files/` (up to 2–3 levels) and moves the file there while updating the index `source` and tags. If the model is unavailable, a fallback classifies by extension (文档/表格/演示/PDF/网页/数据/其他).
4. **AI-managed file tools**: adds `knowledge_file_list`, `knowledge_mkdir`, `knowledge_file_parse`, `knowledge_organize`, `knowledge_file_delete` so the AI can inspect, create folders, parse, organize/move and delete knowledge files from QQ chat.
5. **Cloud drives**: new `lib/extras/knowledge/cloud.js` supports WebDAV (Jianguoyun / Nextcloud / AList etc., pure Node fetch PROPFIND/GET), local/sync folders (Baidu Netdisk sync space, OneDrive sync folders, etc.) and rclone remotes (OneDrive / Google Drive / Dropbox etc., depending on the local rclone backends). Config is stored in `knowledge/drives.json`; passwords are never returned by the list API. The panel can add/test/browse drives and import a single file or a whole folder (max 30 files, 50MB per file, 100MB total), then auto-parse and AI-organize imported files according to the checkboxes.
6. **RPC & protocol**: adds the `dsh-qqbot/knowledge` endpoint (`knowledge.list/prefs/mkdir/upload/delete/parse/organize` and `drives.list/save/remove/test/browse/import`) routed by appId; `core.js` adds `knowledge` to `llmModules` so AI classification works once the LLM service is ready.
7. **Version & tests**: bumped to `0.19.0`; new `test-v0190.mjs` (12 cases); the six active regression suites now total 87 passing cases.

## [0.18.0] - 2026-12-28

### Added: 12 features, 4 settings themes and a usage/cost panel (per-bot config and data)

1. **Knowledge-base RAG**: `knowledge_add/search/list/remove/stats`; ingest text, local files (txt/md/csv/json/html/docx/pptx/xlsx/pdf) or web URLs, chunked (default 600 chars, 200–2000) retrieval with source titles; docx/pptx/xlsx parsed with Python stdlib, PDF tries fitz/pypdf/PyPDF2; stored at `bots/<appId>/knowledge/knowledge.json`.
2. **Web reading & read-later**: `web_read` extracts readable text, title, summary and points (optionally save to knowledge base / read-later); `read_later_add/list/read/remove` manage the list.
3. **Scheduled AI jobs**: `ai_job_add/list/remove/pause/run`; 5-field Cron or daily/weekly/hourly/interval schedules, calls the model when due and sends the result to the originating chat; failures recorded and briefly notified.
4. **Todo board**: `todo_add/list/done/update/remove/report`; due date, assignee, priority, notes, per-chat isolation and overdue/today/other report grouping.
5. **Daily briefing**: `briefing_add/list/remove/pause/send_now`; per-chat daily time (default 08:00), aggregates wttr.in weather, todos, today's reminders and Google News RSS keyword headlines, optional LLM polish with fallback.
6. **Group minutes & export**: persists messages per group to `history/YYYY-MM-DD.jsonl`; `group_minutes` generates structured Markdown minutes (topics/decisions/action items/@people/one-line summary) exported to exports and optionally sent to the group; extractive fallback when the model is unavailable; `group_minutes_history` shows counts (recorded from this version onward only).
7. **Sticker workshop**: `sticker_make` chains image generation / caption / GIF conversion / library tagging into one workflow using existing image generation and sticker settings.
8. **Voice dialog mode**: incoming QQ voice is auto-transcribed via ASR and the model is prompted for short spoken-style replies; voice-triggered replies attempt TTS even when the global TTS auto-voice switch is off (falls back to text when too long, containing code/links, or synthesis fails). Adds `voice_dialog_status`.
9. **Audio/video insight**: `media_transcribe` validates duration with ffprobe and calls ASR; `media_summarize` produces summary, points and approximate chapter timestamps and exports Markdown + transcript txt; optionally sends files back to QQ.
10. **Office toolbox**: `office_create` generates Word/Excel/PPT/Markdown/CSV/HTML/TXT; `pdf_tool` merge/split/extract/compress/OCR; `image_convert` batch compress/resize/convert; outputs to `bots/<appId>/exports/`, optional `send:true`.
11. **Translation & bilingual groups**: `translate_text`, `translate_mode`, `translate_status`; per-chat switch, auto-translates foreign inbound messages into the model context or asks for bilingual replies; supports glossary and dedicated translation model.
12. **Usage/cost panel & budget alerts**: listens to `session/event` `assistant/message.usage` with dedupe, aggregates per day/model in `bots/<appId>/usage/usage.json`; adds `usage_summary` / `usage_reset_today` tools and `dsh-qqbot/usage` RPC; new settings panel (today/week/month/all, stat cards, daily bar chart, estimated cost); notifies `usage.alertTarget` when daily/monthly budgets are exceeded.
13. **Four new settings themes (20 total)**: Knowledge & web reading, Todos/briefings/scheduled AI jobs, Sticker workshop & media/office, Voice dialog/translation/usage budget; jobs panel lists AI jobs and briefings with pause/delete; config whitelist, numeric ranges and client draft validation cover all 12 new groups.
14. **Version & tests**: version bumped to `0.18.0`; new `test-v0180.mjs` (18 cases); current five active regression suites total 75 passing cases (`test-extras.mjs` and `test-extras-v080.mjs` carry legacy assertions that no longer apply since v0.12).

## [0.17.3] - 2026-12-28

### Docs: complete rewrite of Chinese and English READMEs (docs and version bump only)

1. **Chinese README rewritten**: installation and first run, multi-bot management, QQ usage, 16 settings themes, 22 permission points and four permission presets, full tool reference, detailed feature guides (TTS, stickers, memory, reminders/subscriptions, diagnostics/auto-repair), config and data directories, FAQ, and testing/development notes.
2. **English README rewritten in sync**: `README_EN.md` now covers the same feature scope as the Chinese edition.
3. **Version and metadata**: `package.json`, `lib/shared/plugin-version.js`, and `lib/client.js` are aligned at `0.17.3`; `package.json` description updated. Runtime behavior is unchanged from v0.17.2.
4. **Release purpose**: refresh the README shown on the npm package page.

## [0.17.2] - 2026-12-28

### Fixed: two leftover inline-validation issues in real browser interaction

1. **Undo no longer leaves stale red border/text**: when the form was dirty due to other fields and a number field held an invalid value (e.g. group policy chance = 9), clicking "撤销修改" did not restore the input or clear its error because the field's `value` prop was unchanged. Added an external reset signal (`NumberFieldResetContext` + `fieldResetNonce`): on undo, config reload and save confirmation, number inputs resync to the current valid value and clear errors even when the value itself did not change.
2. **No leftover red class on the inner input after correcting**: submit validation used to add `imqb-input-invalid`/`aria-invalid` manually to the custom number input, but the host input component puts `className` on its outer wrapper span, so React never cleaned the manually added class on the inner `<input>`. Custom number field error styling is now fully driven by React state (`data-field-error` + state class); native field cleanup stays unchanged.
3. **Native field cleanup on external reset**: added `clearNativeFieldErrors()` to remove manually applied `data-field-error`, invalid classes and `aria-invalid` from native constrained fields on undo/reload while skipping React-managed custom number fields.
4. **Verification**: expanded `test-v0171.mjs` to 13 cases; rendered the settings page with real React 19 + react-dom + jsdom and ran 15 DOM interaction tests (including heartbeat 8 numeric fields with no defaults false-positive, out-of-range errors and clearing, all 15 themes plus diagnostics/security entries), all passing; all 5 Node suites (87 cases) pass.

## [0.16.0] - 2026-12-26

### Added (16 enhancements, per-bot isolated config and data)

1. **Group speaking policy**: multi-bot anti-collision — normal / mention-only / random / primary-preferred modes, non-mention cooldown and muted groups.
2. **Group context digest**: per-group recent-message extractive summary injected when replying.
3. **Scheduled subscriptions**: weather (wttr.in), RSS/Atom, GitHub latest release, news keywords (Google News RSS); daily/weekly/hourly push with 10-minute retry on failure.
4. **TTS cache + per-conversation voice preference**: cache hits by text/engine/voice/speed/tone; new `tts_profile` tool remembers engine/voice/speed per group or user, also honored by auto voice replies.
5. **Long-text segmented voice**: `tts_speak` accepts `split: true` and returns all segment files in `paths`.
6. **Contextual sticker suggestion**: new `sticker_suggest` tool recommends 1-3 stickers by mood/context.
7. **Rate limit & anti-spam**: per-user messages per minute, first-message delay for new strangers, blacklist silent drop, blocked-word filter with optional notice.
8. **Admin confirmation for high-risk tools + audit log**: configurable tools ask admins to click Allow once/Reject via QQ buttons; config changes, denied tool calls, confirmations and blocked inbound are written to per-bot `audit/audit.jsonl`.
9. **Failed-send retry queue**: text send failures are persisted (`bots/<appId>/retry/queue.json`) and retried with exponential backoff (max 5 attempts).
10. **One-click diagnostics zip export** with redacted config, diagnostics, audit log and job states.
11. **Long-reply pagination** with (1/3) page labels (configurable).
12. **Auto session compaction** by message threshold + `/find keyword` history search.
13. **Per-group/per-user persona & addressing** with `qqbot_persona` runtime overrides.
14. **Poll & menu buttons**: `qqbot_poll` and `qqbot_menu` tools with interaction handlers.
15. **Sticker auto-organize**: auto crop solid border, resize to <=512px and compress on add (skips animated GIFs, needs Pillow); new `sticker_save_image` one-step import.
16. **Settings "群聊与增强 (v0.16.0)" section + jobs panel**: configure all above, view/pause/resume/remove reminders and subscriptions per bot, inspect retry queue.

## [0.15.2] - 2026-12-26

### Fixed (multi-bot isolation: several QQ bots can run at once without mixing data or permissions)

- **Extra bots get the full toolset**: starting an extra bot used to pass `registerTools:false`, leaving it with plain chat only; removed, so every bot registers sticker/TTS/reply/reminder/memory tools.
- **Tool-name collision and cross-bot call guard**: extra bots' tools are suffixed with `_<appId>`; a tool guard backed by agent ownership rejects a bot-A session calling bot-B tools while desktop sessions stay allowed. `qqbot_reply` hints follow each bot's suffix.
- **All per-bot settings RPCs route by appId**: sticker, TTS, memory, diagnostics, and account/pairing panels read and write the bot currently being edited instead of the primary bot.
- **Per-bot data directories**: stickers, memory, reminders, TTS output and heartbeat state default to `<plugin-data>/bots/<appId>/<module>`; legacy shared directories are migrated once to the primary bot only; fixed Windows `EIO` directory copy via recursive file copy.
- **Extra-bot access list persists**: whitelist/admin/pairing changes on extra bots write back to their own config.
- **New/migrated bots no longer inherit the primary bot's custom data directories** (sticker/memory/reminder/TTS/heartbeat), preventing two bots from sharing one store.

## [0.15.1] - 2026-12-26

### Changed (auto voice reply settings reworked)

- Auto voice reply in the TTS settings is now a **single master switch + character limit**: master switch off = never send voice; when on, a "send voice for replies up to N characters" number input appears (10–300, default 60); replies longer than that stay text; plus a "group chats too" switch (off = private chat only).
- Replaces the two parallel switches (private auto voice / group auto voice). The limit is saved per bot and shown in the diagnostics panel.

## [0.15.0] - 2026-12-26

### Added (all-in-one enhancement pack: sticker batch management / voice enhancements / reminders / memory isolation / diagnostics)

- **Sticker library batch management & export/import**: settings page gains a search box (name / emotion / scene / tag / folder), multi-select mode (select all visible / delete selected / re-label selected), one-click re-label of unlabeled stickers, export library to zip, and import from a zip or exported folder (id conflicts get new ids). New RPCs: `sticker.removeMany / relabel / export / import`.
- **TTS automatic fallback**: new switch "fall back on primary engine failure" (default on) — runtime failures (timeout, quota, expired key, etc.) retry up to 3 configured engines in order Edge → Doubao → MiMo → Bailian → GPT-SoVITS → OpenAI, and the result notes which engine actually spoke; misconfiguration or invalid voice errors are not masked.
- **Auto voice replies**: switches for private-chat and group auto voice (`extras.tts.autoVoice = off | c2c | all`, default off); short plain-text replies (≤ `autoVoiceMaxChars`, default 60 chars, no links/code) are synthesized and sent as a voice message, falling back to text on failure.
- **Split replies with human-like pacing**: long replies are split into 1-3 messages by paragraph/sentence with a ±30% jittered delay (default 600 ms) between parts; configurable via `reply.split / splitMax / splitDelayMs` or the "分条发送 + 拟人节奏" switch.
- **Scheduled reminders**: new tools `reminder_add` (`delay_seconds` or `at`, `repeat` none/daily/weekly), `reminder_list`, `reminder_remove` (session-scoped); a background service checks due reminders every 15 s, sends them back to the originating chat, retries failures after 1 minute with failCount/lastError, and persists to `~/.dsh-qqbot/reminders/`.
- **Per-chat memory isolation + memory manager UI**: memories are tagged with `group:<id>` / `c2c:<id>` scope (`extras.memory.isolation`, default on) and only recalled in the same chat (legacy unscoped memories still visible); new "记忆管理" settings theme to search / edit / delete memories via RPC (`dsh-qqbot/memory`: `memory.list/update/remove`).
- **Runtime diagnostics panel**: new "运行诊断" settings theme checking version/Node, Python + Pillow, ffmpeg, sticker library count and folders, sticker label model, vision model, TTS engines/fallback/autoVoice, memory count, reminder count, permissions and reply options, each with status and fix hint (`dsh-qqbot/diag`: `diag.check`).
- **Permissions**: added `reminder` permission (`reminder_add/list/remove`), total 21 → 22, included in the chat tier presets.
- **Config & backup**: `reply` gains `split / splitMax / splitDelayMs` (validated in backups); new extras whitelist keys `memory.isolation`, `reminder.*`, `tts.fallback`, `tts.autoVoice`, `tts.autoVoiceMaxChars`.

## [0.14.0] - 2026-12-26

### Added (replying to specific messages: quote + @mention + one-by-one replies)

- **Auto quote + @mention**: every outgoing reply in a group now starts with `<@!senderOpenId>` and carries `message_reference: { message_id, ignore_get_message_error: true }` pointing at the triggering message; if the quote is rejected/expired it automatically retries without the reference. C2C replies quote only.
- **New `qqbot_reply` tool**: when several people/messages need separate answers, call `qqbot_reply({ to: "nickname or openid", text })` once per person — each call sends its own message, @-mentions that sender and quotes their latest message; `message_id` (exact or prefix) quotes a specific earlier message; `quote` / `mention` booleans override per call. Helpful errors list who spoke recently.
- **Recent-message registry**: inbound messages plus group history buffer entries (including chatter that never triggered the bot, 1 h TTL) are recorded per conversation for `to` / `message_id` resolution and mention decoration; isolated per bot.
- **Per-turn reply ledger**: texts already sent through `qqbot_reply` are recorded; an assistant answer identical to them (or their concatenation) is skipped by the outbound router to avoid double sending; cleared at turn end.
- **Prompt guidance**: the per-turn QQ scene note now includes a "回复方式" line instructing the model to reply one-by-one via `qqbot_reply` when multiple people/messages need answers.
- **Config `reply`**: `reply.quote` (default true) and `reply.mention` (default true), with two new switches in the settings "引用与 @（逐条回复）" block; whitelisted in config-routes, validated in backup export/import, client draft validation and saved independently per bot.
- **Permission**: new "回复消息（引用/@）" permission for `qqbot_reply` (incl. suffixed multi-bot aliases), granted by default to normal/trusted/admin across all three presets; total permissions 20 → 21.

## [0.13.1] - 2026-12-26

### Added (sticker library · tag-folder file tree + labels shown right after recognition)

- **Tag folders (file tree)**: `extras.sticker.groupFolders` (default on). New stickers are stored under `<library>/<tag>/<file>`, where the tag is chosen as emotion → scene → first keyword → `未分类` (sanitized). Flat legacy files are migrated idempotently on startup / when the settings page opens; files follow moves when renamed or retagged, and empty folders are cleaned up after deletion.
- **Settings-page file tree filter**: a tag-folder bar (All / 📁 tag (count)) above the sticker grid; each card shows `📁 tag/` plus the recognized labels; upload and keep-confirmation notices now list `标签：emotion / scene / keywords…` and the folder directly.
- **New `sticker_tree` tool (instruction-style tool for the AI)**: with no arguments it returns the tag-folder tree and hints, and explicitly tells the model to first locate the tag folder, then call `sticker_tree({ folder })` / `sticker_search({ folder })` / `sticker_pick({ folder })` to choose inside that folder and send with `qqbot_send_file`. `sticker_search` / `sticker_pick` / `sticker_list` accept an optional `folder` filter. Tool belongs to the `sticker_use` permission.
- **Toggle & wiring**: new "按标签自动整理文件夹（文件树）" switch in the sticker theme; when off, files stay flat while `sticker_tree` still groups by label. `config-routes` allows `sticker.groupFolders`, saved independently per bot.

## [0.13.0] - 2026-12-26

### Added / Fixed (sticker library · dedicated sticker label model + more reliable recognition)

- **Dedicated sticker label model**: the "表情包与自定义表情" tab now has its own **表情包管理模型** selector (`extras.sticker.labelProvider` / `labelModel`), fully decoupled from the vision model in "图片与文件" (`config.vision`). Auto-naming/auto-tagging on first upload only calls this model; leaving it empty skips auto-labelling with a readable hint.
- **Test button**: the sticker library toolbar now has a "测试识别" button (RPC `sticker.test`) that runs the label model on the first sticker in the library and shows the returned name / emotion / scene / tags or the full error, without storing or modifying anything.
- **Fixes for incorrect sticker recognition**:
  - GIF / BMP stickers are converted to a PNG first frame (≤1024px, alpha kept) via Pillow before calling the model — most vision models reject `image/gif` or `image/bmp`.
  - `maxTokens` 400 → 1200 (configurable via `extras.sticker.labelMaxTokens`, capped at 4000) so reasoning models don't exhaust the budget before emitting JSON; tolerant parsing handles code fences, surrounding text, trailing commas, curly quotes and field-style plain text; plain subject names are completed to "主体（场合 / 心情时用）".
  - Reasoning/text block fallback and explicit errors for truncated / empty / non-JSON output.
  - Automatically declares image input modality in DSH `settings.yaml` for the sticker label model when missing.
- QQ-side `sticker_add` uses the same dedicated model config; `config-routes` whitelist allows the two new fields per bot.

## [0.12.5] - 2026-12-26

### Removed completely (Security & Permissions · "Default tier" option)

- **The "Default tier" option is now fully removed, not merely hidden**: the `permissions.defaultTier` config field, schema entry, settings-page defaults / validation, backup import/export validation, and runtime lookup are all gone. Users not listed in `trustedUsers` / `adminUsers` (and not a paired owner) are **always treated as Normal**, with no configurable default tier.
- Legacy configs / backups that still contain `defaultTier` are ignored on load, and the key is stripped from `config.get` / `bots.configGet` responses and backup exports; `config.set` rejects it (`permissions 不支持修改字段: defaultTier`).

## [0.12.4] - 2026-12-26

### UI tweak (Security & Permissions · bot permission capsule)

- **Corner radius matches the host segmented control**: the `.imqb-perm-capsule` outer frame now uses `var(--dsw-radius-md)` instead of a full `999px` pill, and option buttons use `var(--dsw-radius-sm)` — the same radius tokens as the host `SegmentedControl`.
- **Removed the "Default tier" option row**: the 普通 / 信任 / 管理员 segmented control above the permission matrix is gone (hidden in the UI in this version; the `defaultTier` config field was removed entirely in v0.12.5).

## [0.12.3] - 2026-12-26

### Fixed ("Query voices" HTTP 404 / "plugin not enabled or version does not support in-app config")

- **Root cause**: upgrading only replaced files on disk in the profile (`node_modules/dsh-qqbot-ultra`), while the DSH host process kept running the previously loaded plugin (e.g. v0.9.5). The settings page showed the new UI, but the old host had no `/api/dsh-qqbot/tts` route (added in v0.10.0), so "Query voices" got HTTP 404 and the client mapped it to the misleading "plugin not enabled or version does not support in-app config" message.
- **Version handshake**: the host now reports `pluginVersion` from `config.get` and `bots.configGet` (single source: `lib/shared/plugin-version.js`). When the settings page version differs from the host (or an old host reports nothing), a yellow banner appears at the top: fully quit DeepSeek Harness (tray icon → Quit), reopen it, and new features such as voice listing will work.
- **Clearer TTS voice errors**: `transport/404` now explains that the host is still running an old plugin lacking the TTS endpoint and asks for a full restart; `plugin/reloading` asks to wait a few seconds and retry.
- Plugin version badge in the settings status card now shows the real version (was stuck at `0.7.8`).

## [0.12.2] - 2026-12-26

### Fixed / Changed (every bot's full settings are independent)

- **Extra bots can now save all settings independently**: `bots.configSet` previously omitted `extras` from its whitelist (TTS engine / voice / speed / tone / vendor API keys, sticker directory & GIF conversion / auto-label, heartbeat parameters, Bilibili / hot lists / music / video / paper / token switches, search market), so saving them was silently dropped; extra bots now share the same whitelist (`EDITABLE_CONFIG_KEYS` exported from `config-routes`) and the same per-key schema validation (`validateEditableConfigPatch`).
- **Fully independent** (no more "unspecified fields follow the primary bot"): new bots get a deep-copied snapshot of all settings-page fields from the primary; on startup / import, legacy partial patches are completed into full snapshots and persisted. Changing anything on the primary (including permissions, voice, stickers, heartbeat) no longer affects other bots.
- Nested keys (`extras` / `vision` / `sendFile` / `permissions` / `access`) are merged onto the effective value and stored whole, preserving hand-written extras entries (`outDir`, `cacheDir`, `edgeTts`, …).
- Backup export: extra bots now export their own full effective config; importing old backups fills missing keys from the imported primary config.
- Settings page "安全与权限" hint now states that every bot keeps its own independent copy of all settings and permissions.

## [0.12.1] - 2026-12-26

### Added (first row of "Security & Permissions": Robot permission capsule)

- **Four-option "Robot permission" capsule**: new config key `permissions.mode` (`chat` / `work` / `developer` / `custom`, default `work`). The first row of the theme shows the label on the left and a rounded segmented capsule on the right, color-coded per mode:
  - **Chat (green)**: chat-only capability (search, hot lists, Bilibili, QQ Music, TTS, ASR, vision, QQ face, stickers, memory, token, send file, `/stop`); normal and trusted share the same set, admin additionally keeps sticker management and session commands; no image generation, video, papers, `/model` or `/preset`.
  - **Work (blue, default)**: identical to the v0.12.0 default tiers — normal = chat basics; trusted adds image generation, video, papers and session commands; admin = all 20 permissions.
  - **Developer (orange)**: all three tiers get all 20 permissions.
  - **Custom (gray-white)**: whatever you tick in the matrix below; any manual toggle automatically switches the mode to Custom.
- "Restore default preset" also resets the mode to Work; configs without `mode` infer the mode from the tier matrix.
- Config validation, backup and `config.set` now accept `permissions.mode` (invalid values rejected).

## [0.12.0] - 2026-12-26

### Added (permission isolation with three tiers: Normal / Trusted / Admin)

- **Three permission tiers** via a new `permissions` config: Normal ⊂ Trusted ⊂ Admin, each tier editable per permission point in settings (plus "restore default preset"). Defaults: Normal = search, hot lists, Bilibili, QQ Music, TTS/tone, ASR, vision, QQ faces, sticker use, memory, token usage, file sending, `/stop`; Trusted adds image generation/editing, video production, paper search, session commands (`/new`, `/compact`, `/unarchive`); Admin = all 20 permissions (adding sticker management, `/model`, `/preset`).
- **20 isolatable permission points** (`lib/security/permissions.js`) covering 35 tools and slash commands. Unlisted host tools are not restricted by the plugin.
- **Tier resolution by sender OpenID**: `permissions.adminUsers` → admin; paired owners (slash-command allowlist) are treated as admin automatically; `permissions.trustedUsers` → trusted; everyone else falls back to `permissions.defaultTier` (default normal).
- **Enforced at tool level** (`lib/security/tool-guard.js`): wraps `ctx.get('tools').register` and `inject` callbacks so `qqbot_send_file`, `qqbot_describe_image` and all extras tools check the current turn's sender before executing, throwing a readable "⛔ 权限不足…" error when denied. Works with multi-bot tool suffixes.
- **Enforced for slash commands** too (`/model`, `/preset`, `/new`, `/compact`, `/unarchive`, `/stop`; basic `/bot-*` commands always allowed).
- **Non-QQ turns allowed**: desktop follow-ups, proactive pushes and heartbeat turns have no QQ sender and bypass the check; `permissions.enabled=false` disables all restrictions.
- **Settings UI**: the "访问控制与安全" tab was renamed to **「安全与权限」** and expanded with the tier switch, default tier selector, a 3-column × 20-row permission matrix, trusted/admin OpenID lists, and a restore-defaults button. The previous access controls (C2C/group modes, whitelists, pairing panels) plus the slash-command mode and command whitelist moved here from the "斜杠指令" tab, which now only lists commands.
- **Validation & backup**: `config.set` validates `permissions` strictly; the key is included in the multi-bot patch whitelist and backup/restore validation.
- **Tests**: 5 new permission-isolation tests; 24 tests all pass.

## [0.11.0] - 2026-12-26

### Added (agent tool `tts_tone` for speaking tone + speed, on top of v0.10.0 multi-engine TTS)

- **New tool `tts_tone`**: lets the agent change **how it sounds** whenever the mood calls for it — tone/emotion and speaking speed:
  - `tts_tone({ tone: "温柔", speed: 0.9 })` → all following `tts_speak` calls use that tone and speed automatically (persists until changed); pass only `tone` or only `speed` to change one; `tts_tone({})` shows the current style; `tone:"list"` lists every tone; `tts_tone({ reset: true })` restores neutral + settings default. Not written to config (resets on restart).
  - Unknown tone / out-of-range speed produce readable errors listing valid values.
- **18 built-in tones** (`lib/extras/tts/tone.js`, each with description + suitable scenes, Chinese aliases accepted): neutral, happy, excited, gentle, sweet, angry, sad, serious, calm, whisper, shy, surprised, playful, comforting, cold, tired, crying, bored. Aliases: 高兴→happy, 卖萌/可爱→sweet, 悄悄话/轻声→whisper, 委屈/哽咽→crying, 冷静→calm, 犯困→tired, 默认/自然→neutral…
- **`tts_speak` accepts a per-call `tone`** (overrides the current tone for that message only; `tone:"neutral"` forces neutral); result now includes `tone` / `toneLabel`.
- **Per-engine mapping** (the `note` says how the tone was applied):
  - `edge`: native `--pitch` (base pitch + tone offset, clamped ±50Hz) + `--rate` (tone pace multiplier) + `--volume` (e.g. whisper -45%);
  - `doubao`: `voice_settings.instructions` (e.g. `["用开心愉悦、轻快上扬的语气说"]`) + `pitch` (semitones -12~12) + `volume` (0.5~2.0) + `speed`;
  - `mimo`: natural-language instruction ("语气要求：…");
  - `bailian`: `qwen-audio-*` / `cosyvoice-*` → `input.instruction`; qwen3 models whose name contains `instruct` → `input.instructions`; plain `qwen3-tts-flash` has no official tone instruction → nothing added, speed only, and the note honestly says it did not natively apply; if the API rejects the instruction (e.g. cosyvoice system voices), it retries once without the field and notes the fallback;
  - `gptsovits`: no tone parameter — speed only, tone comes from the reference audio (noted);
  - `openai`-compatible: sends `instructions`; on HTTP 400/422 (local servers that don't support it) retries once without `instructions` and notes "未生效（HTTP 400）".
- **Settings → 语音合成**: new "默认语气（情绪）" dropdown (18 options, default neutral); `extras.tts.tone` added to the config whitelist and defaults.
- **Tests**: new group [12] "tts tone & speed" (3 tests) — 19 passed total; live `edge-tts` check on the same sentence: neutral 20880B, happy (1.06×) 19728B, whisper (0.9×) 23184B.

## [0.10.0] - 2026-12-25

### Added (multi-engine TTS: six voice backends + voice listing / switching / speed / preview)

- `tts_speak` / `tts_voices` now route to six engines, selectable in Settings → 语音合成 or per call via `provider`:
  - `edge` (default, free Microsoft Edge neural voices via `edge-tts`): native speed (`--rate`) and pitch (`--pitch`); voice list is **queried live from Microsoft** (`edge-tts --list-voices`, falling back to the Bing voices endpoint / built-in Chinese list; currently 309 voices, 14 Chinese).
  - `doubao` (Volcengine Doubao Seed-TTS 3.0): HTTP unidirectional streaming `POST /api/v3/text-to-speech/{voice}/streaming` with `X-Api-Key`, default model `doubao-seed-tts-3.0`, JSONL base64 audio chunks; native `voice_settings.speed`. With Volcengine AccessKey/SecretKey it calls OpenAPI `ListSpeakers` (V4 signing) to **list account voices from the server**; otherwise a built-in 3.0 voice table is shown and any voice id can be typed.
  - `mimo` (Xiaomi MiMo-V2.5-TTS): OpenAI-compatible `POST /v1/chat/completions` with `api-key`, default `mimo-v2.5-tts`; 9 preset voices; speed/style via natural-language instruction (approximate).
  - `bailian` (Aliyun Bailian / DashScope): default `qwen3-tts-flash` via `multimodal-generation` with 48 official system voices; `cosyvoice-*` / `qwen-audio-*` models switch to the `SpeechSynthesizer` endpoint (needs the WorkspaceId base URL). No server-side speed param → speed is applied with local ffmpeg `atempo` (falls back to original speed with a note when ffmpeg is missing).
  - `gptsovits` (local GPT-SoVITS `api_v2`, `POST /tts`, default `http://127.0.0.1:9880`): reference audio + prompt text/lang + native `speed_factor`; supports multi-voice presets (`name|refAudio|promptText|lang` lines or a JSON array) and passing a reference audio path as `voice`.
  - `openai` (any OpenAI-compatible `/v1/audio/speech`): sends `model/voice/speed/response_format`; voice list = custom comma-separated voices + 10 generic names.
- **Unified `speed` multiplier (0.5–2.0, 1 = normal)**: mapped to native parameters where available (edge `--rate`, doubao `voice_settings.speed`, GPT-SoVITS `speed_factor`, OpenAI-compatible `speed`), MiMo instruction, Bailian ffmpeg `atempo`. `tts_speak` gains `provider` / `speed` (legacy `rate` strings like `"+10%"` still work) and returns `provider` / `speed` / `note`.
- **`tts_voices` upgrade**: `provider` (default current; `"list"` lists all engines with readiness), `query` (matches id/name/gender/language/style/scene), `refresh` (bypass 6h cache); output states the source (live server / settings presets / built-in table).
- **Settings theme 语音合成 rebuilt**: engine dropdown (switches to that engine's default voice), voice input + voice dropdown with auto-load / 查询音色 / 试听当前音色 playback, speed, output format (mp3/silk), max chars, and per-engine fields (API keys as password inputs; Doubao AK/SK; GPT-SoVITS presets textarea; OpenAI-compatible URL/model/voices).
- **New settings RPC endpoint `/api/dsh-qqbot/tts`** (`lib/host/tts-rpc.js`, registered in `lib/index.js` regardless of binding): `tts.providers`, `tts.voices` (uses unsaved draft credentials), `tts.preview` (synthesizes a sample and returns a dataUrl).
- **Fixed**: `lib/runtime/config-routes.js` extras whitelist now includes the `sticker` group (missed in v0.9.5, which caused extras saves to be rejected / fields dropped on echo) and all new `tts` keys; `tts.speed` range 0.5–2, `tts.gptVoices` up to 8000 chars.
- Tests: new groups [10] TTS multi-provider (mocked Doubao JSONL / MiMo / Bailian qwen3-tts-flash + cosyvoice / GPT-SoVITS / OpenAI-compatible / Volcengine signing) and [11] tts RPC — 16 passed; live `edge-tts` synthesis at 1.0x and 1.4x, live voice list (309 voices, 14 Chinese), `tts.preview` and silk fallback verified on the dev machine.

## [0.9.5] - 2026-12-25

### Added (settings entry: upload custom stickers directly + grid with tags)

- The "表情包与自定义表情" settings theme now includes a custom sticker manager: an "上传表情包" button (multi-select) plus a dashed drag-and-drop area; accepts png/jpg/gif/webp/bmp and sniffs the real format from magic bytes when the extension is missing/wrong.
- Uploads run through the same pipeline as chat `sticker_add`: AI auto-labelling via `config.vision` (graceful, readable hint when no vision model is configured), optional static→GIF, and similarity dedupe — when similarity is above 80% the panel lists the similar stickers with percentages and asks the user to pick "仍然保留新图" or "不保留，放弃上传".
- Grid view: each card shows the picture, its name directly underneath and tag chips (emotion, scene, keywords; up to 5 chips + `+N`), plus GIF / AI badges. Responsive columns: 4 by default, 5 at container width ≥660px, 6 at ≥860px (CSS container queries on the panel width).
- New settings RPC endpoint `/api/dsh-qqbot/sticker` (`lib/host/sticker-rpc.js`, registered in `lib/index.js`): `sticker.list` (inline dataUrl previews for images ≤3MB, ≤24MB total, newest first, max 200) and `sticker.add` (base64 upload → temp file → `addSticker`).
- Tests: new group [9] sticker RPC + wiring assertions; 13 passed.

## [0.9.4] - 2026-12-25

### Added (custom sticker upload + AI auto-labelling + similarity dedupe + tags for all 546 QQ faces)

- **Custom stickers**: send a picture to the bot and say "save as sticker" — `sticker_add` stores it in the local sticker library. New settings theme "表情包与自定义表情" with switches for the library, "convert static images to GIF on upload" (`extras.sticker.convertToGif`) and "AI names/tags the sticker on first upload" (`extras.sticker.autoLabel`). When name/emotion/scene are missing, the plugin asks the configured `config.vision` model to look at the picture and generate a semantic name "画面内容（适用场合 / 表达心情）" + emotion + scene + tags; degrades gracefully without a vision model.
- **Semantic names in the stored file name**: `s<id>_<slug>.<ext>` (e.g. `s1a2b3c4_猫猫无语-被怼到没话说.gif`); renaming via `sticker_update` renames the file too.
- **Similarity dedupe (ask before keeping)**: new `img_hash.py` computes dHash + aHash perceptual hashes with Pillow. Before storing, the new picture is compared with every existing custom sticker: identical content hash = 100%, otherwise weighted dHash/aHash similarity. **Above 80% nothing is stored and nothing is auto-labelled** — `sticker_add` returns the similar stickers with percentages and tells the model to ask the user whether to keep the new one; only a follow-up call with `force:true` stores it (otherwise skip or merge labels with `sticker_update`). Without Pillow it falls back to exact content-hash dedupe with a note.
- **All 546 QFace QQ system faces tagged**: the 404 faces with pictures were reviewed image by image (`audit: vision`), the 142 without bundled images by official name/semantics (`audit: meta`). Every face has `emotion`, `scene` and `tags` (avg 7.3 keywords including name, mood, scene and colloquial phrases like 上班摸鱼 / 求安慰 / 被夸 / 端午 / 过年). `qqface_list` scoring now uses these fields and prints "情绪:…｜场景:…｜标签:…" so the model can pick the right face from chat context quickly.
- Smoke tests updated to 12 passing (tags coverage, similarity thresholds, semantic file names, similar→ask→force flow). Real-image check: resized/re-encoded copy 1.000 (>0.8 → asks), different picture 0.738 (stored directly).

## [0.9.3] - 2026-12-25

### Fixed (real-chat test: native `<emoji:id>` shows as plain text → native mode disabled by default)

- **Verified in a real QQ group/private chat**: the v0.9.2 `mode:"native"` message arrived as a plain text message containing the literal tag (`<emoji:4>` etc.), not as a QQ face. This matches the official note that emoji inline tags are channel-only; official bots cannot send native QQ system faces in private/group chats.
- **Native mode disabled by default** (`extras.qqface.allowNative` defaults to false): `qqface_send` never sends literal tags anymore — a `mode:"native"` request automatically falls back to image mode and tells the model why, so the face picture is sent via `qqbot_send_file` as before. Only an explicit `allowNative: true` (channel debugging) keeps the raw native send; `preferNative` is deprecated.
- Tool descriptions no longer steer the model toward native tags; smoke tests updated (default fallback sends nothing via the text channel; allowNative:true keeps the v0.9.2 assertions), 11 passed.

## [0.9.2] - 2026-12-25

### Added (trying genuine QQ native faces via `<emoji:id>`)

- **`qqface_send` gains `mode: "native"`**: instead of returning a picture, it sends a plain-text QQ message (`msg_type=0`, `content` field) containing the official inline tag, e.g. `qqface_send({ name: "得意", mode: "native", text: "哈哈哈{face}" })` sends `哈哈哈<emoji:4>`. `text` is optional; without a `{face}` placeholder the face is appended.
- **Official Emoji list mapping (116 system emoji)** in `lib/extras/qqface/data/bot-emoji.json`. Official IDs (得意=4, 微笑=14, 笑哭=182) are a different numbering from the QFace QQ face codes (得意=104, 微笑=100); they are matched by name. Faces absent from the official list (白眼, 裂开, 心碎 …) fall back to a close Unicode emoji; official-only names (加油, 骚扰, 加油抱抱) can be requested directly.
- **New plain-text send path**: `transport/reply-target.js` adds `sendResolvedText()` using `bot.send({ msgType: MsgType.TEXT, content })` (the SDK's `sendText` would auto-switch to markdown when markdown support is on, and `<emoji:id>` only works in `content`); `gateway/bootstrap.js` exposes `sender.sendText`; `extras/core.js` injects `sendText` and the current-session target resolver into the qqface module. Default remains image mode; set `extras.qqface.preferNative: true` to default to native mode.
- ⚠️ **Platform caveat**: the official inline-format page says `<emoji:id>` only works in `content`, and the text-interaction page marks faces as "channel only". Whether QQ parses it in group/private chat is unverified here; if users see literal `<emoji:…>` text, use `mode: "image"` instead. Smoke tests cover the native path (11 passed).

## [0.7.8] - 2026-12-25

### Changed

- **The settings page is now organized by feature theme; every theme is collapsible and expanded by default**: the old flat sections became theme cards. Each header shows the theme name and a one-line summary, and clicking the header collapses / expands it; a button at the top toggles "collapse all / expand all". Order: Access & binding (QR / manual credentials, connection status, change credentials, unbind, plus a pointer to multi-bot & backup in the switcher) → Chat & sessions → Model & prompts → Images & files → Questions & approvals → Slash commands → Access control & security → Search & news → Video & music → Paper search → Voice synthesis.
- **The "Extensions / extension modules" concept is gone; the 9 optional modules' features and switches now live in the themes they belong to**: Bing search and hot lists → "Search & news" (with search market); Bilibili, QQ Music cards, video production → "Video & music"; paper search (with PDF extraction) → "Paper search"; TTS (voice, rate, pitch, max characters) → "Voice synthesis"; token usage and heartbeat (all parameters) → "Chat & sessions"; the extras master switch "Enable optional tools" → "Access control & security". Tool names, config keys, validation, saving, and hand-written config preservation are unchanged; existing `extras.*` values are still read and written as before.
- The "Model & prompts" theme directly shows the LLM, agent preset, working directory, and a "Extra prompts (group, direct)" sub-block with both prompt textareas; the "Images & files" theme directly shows enable-vision, vision model, and extra allowed directories. Neither needs a second-level menu any more.
- Themes such as Questions & approvals, Slash commands, and Access control & security gained short feature notes; the "Show tool results" note now says clearly that with it off, neither successful nor failed tool results are sent.
- The plugin version shown at the bottom-left of the settings page is now `0.7.8`.

## [0.7.7] - 2026-12-25

### Fixed

- **Tool failure messages were still sent when "Show tool results" was off**: previously only successful results were controlled by the switch, while failures (such as `AutoReviewFailedError: AUTO_REVIEW_FAILED`) were always sent. With the switch off, neither successful nor failed tool results are sent to QQ; with it on, both are shown as before. Full tool records remain visible in DSH.

## [0.7.6] - 2026-12-25

### Changed

- **Settings page model options are grouped under a "Models" secondary menu**: the LLM selector and vision understanding (switch + vision model) now live under a collapsible "Models (LLM, vision model)" row that starts collapsed; the "Model" field is renamed to "LLM", while Agent preset stays visible on its own.
- **Group / private supplementary prompts moved into a "Supplementary prompts (group, private)" secondary menu**, collapsed by default, keeping the settings page compact; fields, validation and saving are unchanged.

## [0.7.5] - 2026-12-25

### Changed

- **Settings page "Extensions" section is grouped into a secondary menu**: the switches and parameters for the 9 extension modules (Bing search, hot lists, Bilibili, paper search, QQ Music, video production, TTS, token usage and heartbeat) moved into a collapsible "Extension modules (N/9 enabled)" secondary menu that starts collapsed; click the row to expand or collapse. Only the master switch "Enable extensions" stays at the top level. Existing fields, validation, saving and hand-edited config preservation are unchanged.

## [0.7.4] - 2026-12-24

### Changed

- **All optional extension modules were reimplemented as independent code**: Bing search, hot lists, QQ Music, token usage, TTS, paper search, Bilibili, video production and heartbeat. Tool names, parameters, output shapes and the behaviour contract are unchanged; existing config keys, settings toggles and validation are preserved.
- LICENSE is kept intact, including the original project's MIT license and the third-party notice; README release version is now `0.7.4`.

## [0.7.3] - 2026-12-24

### Changed

- Renamed the settings section from "Extras tools" to "Extensions" and removed the source note under the master switch.
- Replaced "extras tool pack" wording with "extension features" in docs and config descriptions, and removed third-party origin notes.

## [0.7.2] - 2026-12-24

### Added

- **Extension features can now be configured from the settings page**: a new "Extensions" section in the settings page toggles the master switch and each of the 8 modules (Bing search, hot lists, Bilibili, papers, QQ Music, token usage, video, TTS), plus all heartbeat parameters. TTS lets you change the default voice/rate/pitch/max characters and Bing lets you change the market. Saving uses the existing validation and controlled-save flow; out-of-range numbers or wrong types are rejected. Hand-written keys not exposed in the page (outDir, pythonBin, cacheDir, …) are deep-merged and preserved on save.
- **Individual extras modules can be disabled**: extras.<name>.enabled: false stops that module's tools from registering (e.g. extras.video.enabled: false) while the rest keep working.

### Fixed

- Fixed the extras numeric range check key mismatch (keys carried an extras. prefix, so range validation never fired).

## [0.7.1] - 2026-12-24

### Fixed

- **Extension features and built-in send/vision tools were not registered under DSH 0.4**: the `tools`, `llm` and `attachments` service fibers activate later than the plugin's `apply`, so a direct `ctx.get()` returned `undefined` at startup and `qqbot_send_file`, `qqbot_describe_image` plus all 8 extras modules (`bing_search`, `bili_*`, `video_*`, `tts_speak`, `paper_*`, `qqmusic_read`, `rebang_hot`, `token_usage`) were silently missing. They are now registered inside `ctx.inject(['tools', ...], scoped => …)` callbacks once the services are ready; child fibers unregister with the plugin, and a missing dependency or registration error only logs a warning without affecting the gateway or other modules.
- Version bumped to `0.7.1`.

## [0.7.0] - 2026-12-24

### Added

- **Optional extension features**: tools enabled by default and registered per-module in isolation: `bing_search`, `bili_read` / `bili_frames` / `bili_search` / `bili_hot`, `video_styles` / `bgm_list` / `video_plan` / `video_preview` / `make_video` / `video_agent`, `tts_speak`, `paper_search` / `paper_read`, `qqmusic_read`, `rebang_hot`, `token_usage`.
- **Heartbeat**: optional; when a group has been quiet for a while the bot's group session is woken up, 1–2 sentences of output are delivered to the group, and `SILENT` means "say nothing". Off by default; configure `groupId` under `extras.heartbeat`.
- `extras` configuration (master switch plus tts/paper/video/bing/heartbeat sub-keys) can be set under `im-qqbot.config.extras` in `cordis.patch.yml`; not exposed in the settings page yet.

### Compatibility (DeepSeek Harness 0.4.0-alpha.1)

- Host adapter: `agentPresets.serviceFor(agent, name)` is resolved dynamically on every call instead of caching the instance at plugin start (0.4's AgentPresetRegistry instance method, and the service may become ready later).
- Host adapter: `buildForkSeed` is imported from the `@deepseek-ai/dsh-session` package root first, with the old `./fork` subpath as fallback; fixes losing context on model switch / fork under 0.4.
- Extras tools register against the 0.4 `tools.register` contract (standard JSON Schema parameters + output.render).

### Improved

- `tts_speak` description now tells the model to send the generated voice with `qqbot_send_file` instead of the nonexistent `send_media`.
- Video tool scripts are resolved from the module's own directory (`lib/extras/video/`) instead of the old `scripts/` layout.
- Third-party requirements (`edge-tts`, `ffmpeg`, `puppeteer-core`, PyMuPDF) are not bundled; missing ones produce a readable error for that tool only; `CHROME_PATH`, `FFMPEG_BIN`, `QQBOT_PYTHON`, `EDGE_TTS_BIN` are honored.
- Version bumped to `0.7.0`.

## [0.6.1] - 2026-12-23

### Fixed

- **Chat scene detection**: private and group chats are no longer misled by a hard-coded "scene" line in old history or in the persona. On every inbound message the plugin regenerates the scene facts from that message's real source (private or group chat, whether the peer/group name is known, sender and time) and injects them into the current turn as required runtime context, unaffected by the "disable optional runtime context" setting. The section declares itself the current source of truth and tells the model to ignore stale scene labels in older messages or prompts.
- When QQ does not provide a group name or peer nickname, the context now explicitly says it is unknown instead of inventing or reusing an old scene.

### Improvements

- Release version bumped to `0.6.1`.

## [0.6.0] - 2026-12-22

### New Features

- **Full backup and restore**: in the **Manage QQ Bots** dialog, export a `.json` backup containing the primary bot, every additional bot, their settings and credentials (including AppSecrets), and the active selection. Import a backup file to validate it, overwrite all bots and settings, and reconnect them automatically. The file contains secrets; the UI warns you to keep it on a trusted device.
- Added the `backup.export` and `backup.import` manager RPC methods. Imported data is rebuilt through a strict per-field allowlist; an invalid or unsupported backup never changes the running configuration.

### Improvements

- `install.sh` now installs `dsh-qqbot-ultra` by default instead of the upstream `@tencent-connect/dsh-qqbot`, and its help/output text was updated accordingly.
- Release version bumped to `0.6.0` (based on upstream `@tencent-connect/dsh-qqbot` 0.5.6).

## [0.5.6] - 2026-12-07

### New Features

- **Bot connection status in settings**: the status dot comes from the SDK's connection state and distinguishes online, connecting, reconnecting and offline. While something is wrong it shows which reconnect attempt this is and why; online it shows the heartbeat latency; a local network outage is reported at once, and wrong credentials lead to unbinding and binding again by QR code.
- **Upgraded the QQ Bot SDK to 1.1.0**: connection state (startup, session resume, reconnect backoff) is owned by the SDK together with the disconnect reason; the plugin only reads it instead of stitching events together.
- **Configurable vision in settings**: a new "Vision" switch and "Vision model" dropdown pick a model as `provider/model`; candidates are grouped by provider like the model dropdown, with an image-support label on each model. Models outside the catalog can still be typed by hand.
- **Configurable extra send directories in settings**: "Extra allowed directories" is a list you add to one entry at a time (press Enter to append, with inline format errors); directories are absolute or start with `~`, the bot can send files from them, and the remaining `sendFile` settings are left untouched.
- **Editable working directory in settings**: "Agent working directory" can now be edited directly in settings, accepting an absolute path or one starting with `~`; leave it blank to use the default directory.
- **Switchable message handling mode**: a new message handling mode dropdown in settings defaults to **queue** (new messages are handled after the current task finishes); switch to **interrupt** to have new messages injected into the running task immediately instead of queuing.
- **One shared state across surfaces**: the settings section, main panel, and sidebar bind page share a single status poller — multiple open pages no longer issue duplicate requests, phases stay consistent across surfaces during hot-reload windows, and polling pauses while the page is hidden.
- **Pairing codes for allowlists**: generate a 10-minute code in account settings and have users send it to the bot in the matching chat to join the DM/group/command roster; one code admits multiple people, with manual OpenID bulk-adding and copy/export as well. After an identity is removed, codes issued before the removal can no longer re-add it.
- **Independent slash-command access**: new `access.commandMode` (open / allowlist / disabled) checks commands by sender identity, managed separately from the chat admission allowlists.
- **Scope-aware extra prompts**: group/DM prompts load per session and survive session resume; config changes apply on the next message.
- **Turns that did not start in QQ are pushed to QQ**: continuing a bound session from the desktop, or a turn the host starts itself (a schedule, injected context, and the like), delivers the reply to the matching DM or group. It no longer spends the passive-reply quota of the previous QQ message, and it does not attach to that old message. Messages that arrive in QQ stay passive replies, and streaming is unchanged. Proactive messages must be enabled on the QQ Open Platform, or the send fails.
- **Idle eviction can be disabled**: setting `sessionIdleTimeout` to `0` stops proactive eviction (the default stays 30 minutes).
- **Unarchive straight from QQ**: new `/unarchive` (alias `/restore`) restores an archived session without going back to the desktop; the archive notice now uses tappable command tags.

### ⚠️ Behavior Changes

- **In-app surfaces moved onto the host-authenticated channel**: the browser-writable endpoints (binding, config, pairing) no longer serve from self-registered bare routes — everything now mounts on the host `/api` shared channel, where source checks (DNS-rebinding / cross-site defense) and login authentication are enforced by the host and improve automatically with host upgrades. The settings and bind pages now expect a logged-in session (local deployments are unaffected).
- **The bind page no longer opens by itself**: pending binding no longer auto-opens the sidebar page; enter via the Start-page "QQ Bot binding" card or Settings → QQ Bot to scan or fill in credentials. The always-on pending-binding poller is gone with it — the status endpoint is no longer requested while those pages are closed.
- **Minimum host raised to 0.2.0-rc.2**: hosts from 0.1.x are no longer supported (their question-channel protocol is incompatible); installing on an older host is now rejected explicitly.
- **Questions surface on QQ and the desktop at once**: an `ask_user_question` is delivered to both QQ and the desktop/Web, first answer wins — whichever side replies first settles it, and the other side goes inert (a late QQ button press no longer advances; when QQ wins, the stale desktop card disappears).
- **Slash commands open by default**: `/preset`, `/model`, and other admin commands were previously limited to allowlisted users; with `access.commandMode` they are open to everyone by default — set it to `allowlist` and configure the command roster to keep them restricted.
- **Built-in prompt slimmed down**: only a one-line channel declaration is injected by default; scope rules and behavioral instructions are no longer built in — put group-specific guidance (e.g. mention discipline) into `groupPrompt`.

### Fixed

- **Fixed "session is already owned" failures**: while an idle session was being evicted or the plugin was reloading, there is a short window between unregistering the agent and releasing its write handle. A message arriving in that window hit `already owned by an active write handle` and got the generic "something went wrong" reply. New messages now wait for the previous session to finish releasing before resuming; a session genuinely held by the desktop is retried briefly and then reported as "session in use by another surface, please retry shortly" instead of a generic error, and the same session id is never recreated.
- **Archived sessions no longer go silent**: once a session is archived the host rejects the turn before it starts, so the plugin had nothing to deliver and messages sent in QQ received no reply at all. The plugin now checks the archive state before delivery and replies that the session is archived and the message was not processed, with tappable `/unarchive` and `/new` command tags; `/compact` reports the same condition explicitly. A turn blocked by the archive gate after delivery is reported too instead of staying silent.
- **Fixed the bind page 404 (boot failure)**: in some environments the previous release failed to register the panel routes, leaving the bind page a permanent 404; the root cause was an illegal host-service access and is fixed.
- **Fixed an in-flight request blocking remounts**: closing every bind-related page and reopening it no longer has the first status read wait on a stale request (up to 10 seconds when the server hangs).
- **Settings nav icon follows the theme**: the icon color now tracks the host theme instead of rendering near-black on dark backgrounds.
- **Question channel survives hot reloads**: plugin hot reloads (saving config, QR binding) used to silently disable the QQ question channel — afterwards `ask_user_question` reached no surface at all or failed outright. The channel now hooks in via events and its lifecycle follows the plugin automatically. The full question flow (multi-question stepping, buttons, timeouts, racing the desktop) is regression-tested.
- **Prompts no longer lost after idle eviction**: re-installed when a still-live agent is reused; installation failures only log a warning and never break session creation.

### Internal (developer-facing)

- Browser-side architecture rework: host service contracts are now typed (reading an undeclared service is a compile error), seat wiring and view composition are decoupled, and styles collapse into a single namespaced, reference-counted stylesheet.
- Added an end-to-end regression on the real host package (`@deepseek-ai/dsh-client-connection` 0.2.2-rc.3): envelope protocol, 404 semantics, owner gating, and fiber-unload deregistration.


## [0.5.5] - 2026-10-30

### Fixed

- **Fixed the broken QR code in the in-app binding flow**: qrcode is now loaded via `createRequire`, bypassing the missing-API issue caused by the host's ESM interop. When the QR cannot be produced, the page falls back to a notice offering to restart the app, open the link in a browser, or enter credentials manually.

## [0.5.4] - 2026-10-28

### New Features

- **New `/bot-me` command**: shows the sender's OpenIDs (user openid in DMs; group-member openid and group openid in groups) as a self-service entry for allowlist onboarding — users hand the IDs to an admin to be added to the lists.
- **Admin command authorization**: `/preset` and `/model` work in both DMs and groups, but only allowlisted users may switch the preset or model (a group switch affects that group's session); each command's DM/group availability is shown in `/bot-help`. (#5)

### ⚠️ Behavior Changes (secure defaults)

- **Access control tightened by default**: DMs default to allowlist with an empty list rejecting everyone (previously empty lists silently allowed everyone); groups default to open (guarded by group membership and the @-mention gate). On QR binding, DMs switch to allowlist with the list reset to the scanning user (rebinding swaps the owner) — binding grants access.
- **Isolated default workspace**: the agent working directory now defaults to `~/.dsh-qqbot/workspace` instead of following the DSH process directory; set `cwd` explicitly to override.
- **Approval buttons check permissions**: in allowlist mode, approval buttons only take effect for allowlisted users — clicks by non-authorized members and forwarded DM cards clicked by others are ignored.

### Fixed

- **Saving configuration no longer clobbers other plugins**: binding, saving settings, and unbinding only touch this plugin's own entry; other plugins' content and comments are preserved. (#53)
- **Long prompts can be saved**: the settings-save request body limit is raised from 4KB to 512KB. (#69)
- **Vision-path hazard fixed**: the `qqbot_describe_image` message source now uses the current session format, so future image injection into the main conversation will not fail. (#77)
- **Hardened session ids**: unified `session-` prefix (#81) — community plugins no longer misjudge QQ sessions, multi-process concurrency produces no duplicate ids, and existing sessions keep their original ids.
- **Fixed model switching**: both the `/model` crash and the "history failed to load" error after restarting post-switch are fixed, with conversation history fully preserved.
- **Fixed session-event reads**: `/tokens` showing 0, `/export` producing empty output, and approval buttons not echoing the gated command — all fixed.
- **Fixed compaction**: `/compact` wrongly reporting the service as unavailable or "no active session" — fixed; in the latter case the session is revived from disk before compacting.
- **Fixed config save failure with link installs**: saving from the settings UI kept reporting "profile directory not found" when installed via `dsh plugin add link:` — fixed. With multiple profiles sharing the same source, writes target the profile of the current process. Remaining failures point at manually editing `cordis.patch.yml`. (#78)
- **Fixed allowlist default bypass**: omitting `access` entirely still fell back to open DMs (the outer schema default was not updated with the field defaults) — now aligned to allowlist and pinned by tests. (#94)
- **Approval cards bound to their request and hardened**: buttons now carry the pending approval's unique nonce, so stale cards no longer settle; in allowlist mode a missing clicker identity is rejected too. (#94)
- **File-send path allowlist resolves symlinks**: paths are judged by their real locations; a symlink inside an allowed root pointing outside is rejected. (#94)
- **Image attachments named by their real format**: the QQ gateway labels all images `image/png` (most are actually GIF/JPEG), so saved files carried wrong extensions and extension-based image decoding failed; extensions are now corrected from the file header (magic bytes) — bytes unchanged, no transcoding, unknown formats keep the original behavior. (#76)
- **Unified workspace path resolution**: introduced a single source of truth for the plugin data directory (`~/.dsh-qqbot`), from which the workspace, media, and model-preference paths are uniformly derived; without an explicit `cwd` the host process directory is no longer wrongly used (previously causing workspace file sends to be denied). Missing files now report "file not found" instead of a misleading path denial.
- **Vision config auto-patch no longer clobbers settings.yaml**: the startup fix-up that declares `input` for the vision model now uses fidelity-preserving document editing (comments, anchors, and other settings kept as-is) with atomic writes and conflict-aware retry; the previous full re-serialization wiped all comments and formatting from the file.
- **Concurrent-safe preference file**: `model-prefs.json` (the session-id mapping shared by multi-bot and multi-profile setups) now writes atomically and merges other writers' entries before overwriting, so coexisting bots/profiles no longer clobber each other's mappings; deletions carry tombstones so concurrent writes cannot resurrect them; load/write failures surface as visible warnings (previously debug-only or silent — a lost mapping showed up as "lost context in QQ" with nothing to trace).
- **Fixed an unopenable session list**: when resuming a session fails, a new one is created only after confirming the session is genuinely absent on disk; corrupt logs and backend failures no longer recreate the same session id (which used to write one id into several directories, after which the host refused to load the whole session list). Such failures now fail loudly with a log entry, and the original history is still there once the fault clears.
- **Fixed concurrent messages landing on the wrong session**: the legacy session id derived from the user identity is now only used to migrate existing sessions, never to create new ones; concurrent requests for the same session (a slash command arriving alongside a normal message) are coalesced into one resume/create, so two mutually overwriting, never-reclaimed session instances are no longer produced.
- **Vision config patch keeps numeric precision**: integers are preserved verbatim when the `input` declaration is added, so large integers in the user's `settings.yaml` (install ids, timestamps) are no longer truncated.

### Internal

- Added a host-API adapter layer that uniformly supports both old and new host interface shapes.

## [0.5.3] - 2026-10-27

### Added

- **Streaming replies**: replies stream to QQ in segments while the model generates, and an automatic LLM retry rewrites the same streamed message instead of appending a duplicate. Streaming had never actually worked; it does now.
- **Delivered files reach the chat**: files the model declares as deliverables are automatically sent to the current QQ conversation right after the turn's reply, with a text notice when a file cannot be sent; can be disabled or capped in configuration.

### Fixed

- **Action confirmation restored**: confirmation requests never arrived — sensitive operations kept failing with "no approval channel is available". Fixed. (#51, thanks to [@IrisuM](https://github.com/IrisuM))
- **Settings panel input and copy**: allowlist textareas accept newlines, normalized on save; option labels such as open/disabled read more plainly.

### Metadata

- **Plugin metadata completed**: ships a plugin icon and a bilingual description; the plugin list shows “QQ 机器人 (dsh-qqbot)” / “QQ Bot (dsh-qqbot)” by interface language.
- **Entries and icon**: the sidebar and the plugin detail page gain management-panel entries; the settings panel icon becomes a vector logo.

### Documentation

- README: Desktop installation instructions — add from the Plugins page, connect by scanning in Settings, no command line involved.

## [0.5.2] - 2026-10-12

### Fixed

- **Fixed clean installs failing to activate**: 0.5.1 shipped with the old SDK range (`^1.0.4`), so clean installs resolved 1.0.4 and the disconnect logging feature crashed at startup (`TypeError`), failing plugin activation. The range is now `^1.0.5`.
- **Graceful degradation on stale SDKs**: environments that still carry an older SDK now skip the disconnect listener with an upgrade hint instead of failing activation.

## [0.5.1] - 2026-10-12

### Added

- **In-app QR binding**: bind your bot entirely from the DSH Desktop / Web settings page — scan with your phone's QQ or enter the AppID / AppSecret manually, with live binding status; the sidebar opens a guided page automatically while unbound. Credential rotation and unbinding are one click away.
- **In-app config panel**: no more hand-editing files — c2c/group access control (open, allowlist, disabled), mention-required in groups, streaming, tool-result display, model overrides and extra prompts, all applied automatically on save.

### Improved

- **Upgraded the QQ Bot SDK to 1.0.5**: disconnects are now logged with the reason and whether the bot will recover on its own, and a connection that can never be established fails fast with a clear reason instead of waiting forever.

## [0.5.0] - 2026-09-08

### Added

- **Image understanding**: send images to the bot and it will automatically understand their content (screenshots, photos, charts, etc.), and can analyze them together with text instructions.
- **File sending**: the bot can send local files (documents, images, etc.) directly to you, no longer limited to plain-text replies.
- **Proactive questions**: when the bot encounters uncertain information, it proactively asks you questions, letting you pick an answer with a single tap for smoother interaction.
- **Action confirmation**: before performing sensitive or critical operations, the bot requests confirmation, which you approve or block via "Allow/Deny" buttons.
- **Session compaction**: new `/compact` command to compress the current session history in one step, preserving context while freeing space — ideal for very long conversations.
- **Preset switching**: new `/preset` command to view or switch the bot's persona/behavior preset.
- **Network latency test**: upgraded `/bot-ping` to return network transport time and plugin processing time, making it easier to diagnose connection latency.

### Improved

- Long-task execution timeout extended to 30 minutes, so complex tasks are no longer interrupted mid-way.
- Direct and group chats now receive more context-appropriate system prompts.
- Failed proactive message pushes automatically fall back to passive replies, reducing "the bot didn't respond" situations.
- Media files such as images are automatically cleaned up after use, avoiding long-term disk usage.

### Fixed

- Fixed the `/stop` command not actually aborting in-progress generation (it was previously a no-op).
- Fixed the registration order of the approval channel, ensuring confirmation requests are captured and handled correctly.

### Documentation

- README updated with the new `/preset` and `/compact` commands, plus QR-code upgrade guidance.

## [0.4.0] - 2026-08-16

### Added

- **QR link**: when the QR code renders incorrectly, you can click the link printed in the terminal to complete scanning in a browser.

### Improved

- Supports auto-saving QR credentials on Windows (previously failed due to path issues).
- When auto-saving credentials fails, it now clearly guides manual configuration instead of silently dropping existing config.

### Documentation

- Added QR-code screenshots and upgrade guidance.

## [0.3.0] - 2026-08-15

### Added

- **File understanding**: send a file to the bot and it will automatically download and understand its contents, supporting extract, read, analyze, and more.
- **Streaming replies**: replies are displayed incrementally in real time, no need to wait for full generation — a smoother, more natural experience.
- **Visible progress**: when the bot runs tasks (running commands, reading/writing files), you can see what it is doing — no longer a "black box".
- **Error feedback**: when a task ends abnormally, the bot clearly explains the reason, no more "half replies" or "no response at all".

### Improved

- Correctly displays the speaker's nickname in group chats instead of an unreadable string.
- Automatically clears group chat history after replying to avoid cross-conversation interference.
- Voice messages are recognized and kept as text only, without extra invalid links.
- The bot now "actually gets things done": for requests like "download, extract, install", it executes real tool actions instead of just restating the steps.

### Fixed

- Fixed the bot being unable to read/write files (the working directory was misconfigured).
- Fixed duplicate content and too-few chunks in streaming replies.

## [0.1.0] - 2026-08-14

### Added

- **First release**: QQ bot integrated with an AI assistant, supporting direct and group chats.
- **Model switching**: supports switching between different AI models.
- **Common commands**: built-in help, status query, session management, and more.
- **QR binding**: bind the bot by scanning a QR code on first use, with simple setup.

### Fixed

- Fixed config parsing issues.
