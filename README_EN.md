<div align="center">

<img width="120" src="https://img.shields.io/badge/🤖-QQBot_Ultra-2b6cff?style=for-the-badge" alt="QQBot Ultra" />

# QQBot Ultra

**A multi-bot QQ plugin for DeepSeek Harness (DSH), deeply enhanced from [@tencent-connect/dsh-qqbot](https://github.com/tencent-connect/dsh-qqbot) 0.5.6.**

**Current version: v0.57.0** · Unified model registry · Strict multi-bot isolation · 22 granular permissions · Multi-engine TTS · Semantic sticker library · Reminders & subscriptions · Diagnostics & auto-repair · Knowledge-base RAG & file manager panel / cloud-drive import / top user management with five roles / slash-command drag-and-drop grants / daily briefing / scheduled AI jobs / voice dialog mode / office toolbox

[![npm version](https://img.shields.io/npm/v/dsh-qqbot-ultra)](https://www.npmjs.com/package/dsh-qqbot-ultra)
[![License](https://img.shields.io/badge/license-MIT-green)](./LICENSE)
[![GitHub](https://img.shields.io/badge/GitHub-xbydx%2Fdsh-qqbot--ultra-181717)](https://github.com/xbydx/dsh-qqbot-ultra)

[简体中文](./README.md) | English

</div>

---

## What is QQBot Ultra?

QQBot Ultra connects **DeepSeek Harness (DSH)** to QQ private chats and group chats. It is a community-enhanced fork of Tencent's official `@tencent-connect/dsh-qqbot` 0.5.6, not an official Tencent release; upstream copyright and MIT license remain with the original project and contributors.

Beyond chatting, QQBot Ultra provides:

- **Multiple QQ bots online at once**, each isolated in connection, configuration, permissions, credentials, data and memory.
- **A complete permission model**: 22 permission points × Normal / Trusted / Admin tiers × Chat / Work / Developer / Custom presets.
- **Rich extension tools**: web search, hot lists, Bilibili, QQ Music, open-access papers, image generation/editing, code-animation videos, multi-engine TTS with 18 tones, ASR transcription, QQ system emoji, semantic custom sticker library, long-term memory, reminders, scheduled subscriptions, interactive polls/menus and idle heartbeat.
- **Natural group behavior**: per-message quote + mention, long-reply pagination, split sending with human-like delays, multi-bot floor control, group summaries, per-group/user persona, rate limits, blocked words, high-risk confirmations, audit log and persistent retry queue.
- **Operations tooling**: runtime diagnostics, a diagnostics-and-repair panel with automatic fixes, detailed report export, full backup/restore and per-purpose model routing.

---

## Feature Overview

| Area | Capabilities |
|------|--------------|
| Multi-bot | Concurrent bots; top-bar switcher; independent settings, permissions, credentials and data directories; extra-bot tools get an `_<appId>` suffix; full backup/import |
| Chat & replies | Private/group chat, streaming, queue/interrupt handling, quoting, group @mention, per-message `qqbot_reply`, long-reply pagination, split sending + human-like pacing, `/stop` |
| Quark Cloud Drive | Standalone module: official Skill authorization (QR / link / code), browse, download and import into the AI knowledge base |
| Models & prompts | Agent preset & working directory, group/direct extra prompts (main chat model inherits the DSH default); per-bot independent |
| Group enhancements | Group speaking policy (normal / mention-only / chance / primary / muted groups), group summary, persona, auto-compact, retry queue |
| Security & permissions | Four robot-permission capsule presets, 22-point permission matrix, three tiers, private/group/command access control (open / allowlist / closed), pairing codes, blacklist, rate limits, blocked words, high-risk confirmation, audit log |
| Search & news | `bing_search`, `rebang_hot` |
| Bilibili & music | `bili_read`, `bili_frames`, `bili_search`, `bili_hot`; `qqmusic_read` |
| Video | `video_styles`, `bgm_list`, `video_plan`, `video_preview`, `make_video`, `video_agent` |
| Images & vision | Vision model, `qqbot_describe_image`, `image_gen`, `image_edit`, `image_add_text`, `image_to_gif`, `qqbot_send_file` with path allowlist, automatic attachment delivery |
| Stickers | Custom sticker library (semantic search, tag-folder file tree, similarity dedupe, static-to-GIF, auto crop/resize, dedicated sticker labeling model); 546 built-in QQ QFace system emoji (image mode) |
| Voice | 6 TTS engines (Edge / Doubao / MiMo / Bailian / GPT-SoVITS / OpenAI-compatible), 18 tones, speed 0.5–2, voice listing/audition, automatic fallback, result cache, long-text splitting, per-chat voice profile, auto voice replies; `voice_transcribe` ASR |
| Memory | Save / search / profile / list / forget; per-group/per-user isolation by default; visual editor on settings page |
| Reminders & subscriptions | `reminder_add/list/remove` (repeatable); `subscribe_add/list/remove` for weather / RSS / GitHub Release / news; task panel to pause, resume, delete |
| Interaction | `qqbot_poll` button polls, `qqbot_menu` button menus, `qqbot_persona`, idle heartbeat |
| Papers | `paper_search`, `paper_read` |
| Operations | Runtime diagnostics; Diagnostics & Repair (5 groups / 33 checks, progress & ordered status, diagnose-then-fix, repair model, detailed report export); diagnostic bundle; audit log; `token_usage` |
| Knowledge & web | Per-bot local RAG knowledge base (txt/md/csv/json/html/docx/pptx/xlsx/pdf/web URL ingestion, chunked retrieval with sources); AI knowledge file manager panel (path/file list/upload/delete/auto-parse/AI classification); standalone Drive Connections feature (WebDAV / sync folders / rclone / China Mobile Cloud Drive / Quark Cloud Drive via official Skill OAuth, import into a chosen knowledge folder); readable web extraction & summaries; read-later list |
| Productivity | Todo board (due date / assignee / priority / report); daily briefing (weather + todos + today's reminders + keyword news, optional LLM polish); custom Cron AI jobs; structured group minutes with Markdown export |
| Creation & office | Sticker workshop (image generation + caption + GIF + library save in one call); audio/video transcription & summaries (chapter timestamps + Markdown/txt); office toolbox (Word/Excel/PPT/Markdown/CSV/HTML/TXT generation, PDF merge/split/extract/compress/OCR, batch image conversion/compression) |
| Voice dialog & translation | Voice dialog mode (QQ voice → auto ASR → short spoken-style model reply → auto TTS voice message); translation tool and per-chat auto-translate / bilingual group replies |
| Usage & cost | Per-day/per-model token and estimated cost statistics, settings usage chart, daily/monthly budget alerts |

---

## Installation & First Use

### Requirements

- DeepSeek Harness **0.2.0-rc.2+** (verified on DSH Desktop 0.3.0-rc.4).
- Node.js ≥ 20.3.0 (DSH's bundled runtime works).
- Optional local dependencies, only when using related features: Python 3 + Pillow (sticker dedupe/GIF/optimization), ffmpeg (video/TTS conversion), PyMuPDF (paper PDFs), Chrome/Edge (video preview/render), `silk-wasm` (QQ silk voice output).

### Install

1. **DSH Desktop (recommended):** open **Plugins** in the DSH sidebar, add from npm by package name `dsh-qqbot-ultra`. A **QQBot Ultra** entry appears in the sidebar. Disable any older `@tencent-connect/dsh-qqbot` or `qqbot-ultra` plugin first so both do not claim the same `im-qqbot` identifier.
2. **CLI:**

```bash
npx @deepseek-ai/dsh plugin --profile <profile> add dsh-qqbot-ultra
npx @deepseek-ai/dsh --profile <profile>
```

3. **From GitHub:** install from `https://github.com/xbydx/dsh-qqbot-ultra.git` in DSH plugin management.

### First bind

1. Open **QQBot Ultra** in the DSH sidebar.
2. Bind the primary bot by scanning the QR code, or click **Change credentials / 更换凭据** and fill AppID/AppSecret; environment variables `QQBOT_APPID` and `QQBOT_SECRET` are also supported.
3. After changing any setting, click **Save**. After first install or upgrade, **fully quit DSH (tray icon → Quit) and reopen** so the host loads the new plugin code. If a yellow banner says the settings page and host plugin versions differ, fully restart DSH.

---

## Multi-bot Management

Click **Switch bot / 切换机器人** at the top of the page:

| Action | Description |
|--------|-------------|
| Add bot | Enter name, AppID and AppSecret, click Add and connect. Each additional bot needs its own application on the QQ Open Platform; the same AppID cannot be added twice. |
| Select | Switches the 16 settings themes below to that bot. Other bots stay online. |
| Rename | Rename primary or additional bots. |
| Delete | Additional bots can be removed and disconnected. The primary bot cannot be deleted (change credentials or unbind instead). |
| Export backup | Downloads `qqbot-ultra-backup-*.json` containing all bot credentials, active selection, and full settings. |
| Import backup | Validates and overwrites all bots, credentials and settings; invalid files are rejected. |

**Isolation rules**

- Every bot keeps independent settings; a new additional bot copies the primary bot's current settings as its initial template, then diverges independently.
- Runtime data lives under `~/.dsh-qqbot/bots/<appId>/` (`stickers/`, `memory/`, `reminders/`, `subscriptions/`, `tts/`, `heartbeat/`, `retry/`, `audit/`, `repair/`, `persona/`, ...).
- Extra-bot tools are registered with an `_<appId>` suffix (e.g. `sticker_pick_1024abcd`), and runtime guards reject cross-bot tool calls.
- Extra-bot credentials live in `<profileDir>/qqbot-bots.json` (mode `0600`).
- Preview, voice listing, sticker test-labeling, diagnostics and repair RPCs are routed by the selected `appId`.

> **Backup files contain plaintext AppSecrets. Keep them on a trusted local device only; never commit, upload, or share them.**

---

## Using the Bot in QQ

### Private & group chats

- Private chats reply directly in Markdown.
- Groups require @mention by default. Turning off **群聊仅回复 @机器人的消息** is not enough alone: on QQ, a group owner must also set the bot's allowed group-message scope to all messages in the group robot settings (menu wording varies by QQ version).
- Each private user/group has its own session.
- Replies quote the triggering message and @mention the sender in groups by default. For multiple people/messages, the model calls `qqbot_reply` to answer each person separately with their own quote and mention.

### Slash commands

| Command | Aliases | Purpose |
|---------|---------|---------|
| `/new` | `/reset`, `/clear` | Start a new session |
| `/compact` | — | Compact current session history in place |
| `/unarchive` | `/restore` | Unarchive current session |
| `/find <keyword>` | `/search` | Search current session history |
| `/model [name]` | — | Show or switch the current session model |
| `/preset [id]` | — | Show or switch Agent preset (`/preset reset` restores default) |
| `/stop` | — | Stop the current generation |
| `/bot-ping` | — | Measure DSH–QQ latency |
| `/bot-version` | — | Show plugin/runtime versions |
| `/bot-status` | — | Show current session status (model, preset, etc.) |
| `/bot-me` | — | Show your QQ OpenID (for permission lists) |
| `/bot-help` | — | Grouped command help |

Commands are subject to access control and permission tiers.

### Natural-language triggers

| Say something like | Capability used |
|--------------------|-----------------|
| "Search today's news" | `bing_search` |
| "Show today's hot list" | `rebang_hot` |
| "Summarize this Bilibili video" + link | `bili_read` / `bili_frames` |
| "Find this paper" | `paper_search` / `paper_read` |
| "Draw a cat / add text to this image / make a GIF" | `image_gen` / `image_edit` / `image_add_text` / `image_to_gif` |
| "Save this as a sticker" + image | `sticker_save_image` / `sticker_add` |
| "Send a suitable sticker" | `sticker_suggest` / `sticker_pick` |
| "Read this in a gentle tone" | `tts_speak` / `tts_tone` |
| "Use this voice in this group from now on" | `tts_profile` |
| "Remember I don't eat cilantro" | `memory_save` |
| "Remind me in 10 minutes" / "Every morning at 8" | `reminder_add` (`delay_seconds` / `at`; `repeat`: `none`/`daily`/`weekly`) |
| "Send Lianyungang weather every morning at 8" | `subscribe_add` (`weather`) |
| "Notify me when this RSS updates" | `subscribe_add` (`rss`) |
| "Watch new releases of owner/repo" | `subscribe_add` (`github`) |
| "Send tech news every morning" | `subscribe_add` (`news`) |
| "Start a poll: weekend plans, A / B / C" | `qqbot_poll` |
| "Send a menu for me to choose" | `qqbot_menu` |
| "Call me boss and be lively in this group" | `qqbot_persona` |
| "Send me this file" | `qqbot_send_file` |
| "What is in this image?" | `qqbot_describe_image` |

---

## Settings Page: 14 Themes

A fixed User Management panel sits at the very top (Super Admin / Admin / Whitelist / Guest / Blacklist). Each bot stores its own settings in 14 themes below (top to bottom, named in the "X & Y" pattern):

1. **接入与绑定** (Access & binding) — credentials, binding status, QR bind / change credentials / unbind.
2. **聊天与回复** (Chat & replies) — mention requirement, streaming, tool results, quote/mention, split sending + pacing, queue/interrupt, idle heartbeat.
3. **模型与提示词** (Models & prompts) — unified model registry (LLM / video / image / moderation / voice / video generation; category title left, "＋" right, model list below with add/remove), Agent preset, working directory, group/direct extra prompts, and a read-only "Plugin prompts" panel at the bottom (shows embedded prompts, refreshes on every setting change, not editable); all feature-level model choices live only under the matching registry category: vision toggle/vision model/sticker model under 图片模型, and repair model / scheduled AI job default model / translation model under 大语言模型.
4. **图片与文件** (Images & files) — extra send directories, media cleanup, office toolbox (Word/Excel/PPT/PDF/image conversion; always on by default, no enable switch and no Python path field — auto-detects python3/python, with its description shown right under the 办公文件工具箱 heading). The vision-understanding toggle now lives under 模型与提示词 → 图片模型; the old vision-model input was removed.
5. **提问与审批** (Q&A & approvals) — standalone theme: answer questions and confirm sensitive actions in QQ.
6. **语音与对话** (Voice & dialog) — multi-engine TTS (engine/keys/voice/speed/tone/format/fallback/auto reply), voice dialog mode, audio/video transcription & summary, TTS cache.
7. **表情包与创作** (Stickers & creation) — library switch, auto GIF, tag folders, auto-label, upload/grid/search/bulk tools, sticker workshop, auto-optimize (sticker model is chosen under 模型与提示词 → 图片模型).
8. **群聊与增强** (Groups & enhancements) — group speaking policy, group context summary, group/user persona, group minutes & export, auto-compact, send retry.
9. **搜索与阅读** (Search & reading) — Bing search & market `mkt`, hot lists, open-access paper search & PDF extraction, knowledge base Q&A/file manager/cloud drives, web reading & read-later.
10. **视频与音乐** (Video & music) — Bilibili, QQ Music, code-animation video.
11. **待办与定时** (Todos & schedules) — todo board, daily briefing, scheduled AI jobs (Cron), subscriptions (weather/RSS/GitHub/news) & jobs panel.
12. **翻译与用量** (Translation & usage) — translation & bilingual chat, Token usage switch, usage cost panel & budget alerts.
13. **权限与安全** (Permissions & security) — isolation switch (top), bot permission capsule, 3-tier matrix & restore defaults, slash-command drag-and-drop grants, private/group/command access, pairing-code allowlists, anti-spam & content safety (user blacklist lives only in the top User Management → 黑名单).
14. **记忆与诊断** (Memory & diagnostics) — long-term memory manager, runtime diagnostics, diagnostics & repair (5 groups / 33 checks, progress order, diagnose-then-fix, report export; repair model is chosen under 模型与提示词 → 大语言模型).

---

## Permission System

### Four robot-permission capsule presets

The first row in Security & Permissions switches the whole 3-tier matrix; editing any matrix cell automatically changes the mode to Custom.

| Capsule | Color | Normal | Trusted | Admin |
|---------|-------|--------|---------|-------|
| Chat | Green | 15 chat basics | 15 chat basics | 15 basics + sticker management + session commands (17) |
| Work (default) | Blue | 15 chat basics | basics + image gen/edit, video, papers, session commands (19) | all 22 |
| Developer | Orange | all 22 | all 22 | all 22 |
| Custom | Gray-white | matrix checkboxes | matrix checkboxes | matrix checkboxes |

### Tiers & resolution

- Lists use QQ **OpenID**; send `/bot-me` to see yours.
- `adminUsers` → Admin; `trustedUsers` → Trusted; everyone else → Normal.
- Paired command whitelist owners automatically count as Admin.
- `permissions.enabled` defaults on; when off, all tiers allow everything.
- Denied calls reply "权限不足" and never execute.
- Non-QQ turns (desktop continuation, proactive delivery, heartbeat) bypass checks. DSH host built-in tools are outside these 22 points.
- Legacy `permissions.defaultTier` has been removed.

### The 22 permission points

Search (`bing_search`), hot lists (`rebang_hot`), Bilibili (`bili_*`), QQ Music (`qqmusic_read`), papers (`paper_*`), Token usage (`token_usage`), TTS & tone (`tts_speak`/`tts_voices`/`tts_tone`), ASR (`voice_transcribe`), vision (`qqbot_describe_image`), image generation/editing (`image_*`), video (`video_*`/`make_video`), QQ system emoji (`qqface_*`), use stickers (`sticker_tree`/`search`/`pick`/`list`), manage stickers (`sticker_add`/`update`/`remove`), long-term memory (`memory_*`), send files (`qqbot_send_file`), reply with quote/mention (`qqbot_reply`), reminders (`reminder_*`), `/stop`, session commands (`/new`, `/compact`, `/unarchive`), `/model`, `/preset`.

### Access control (separate from tiers)

Private chat, group chat and slash commands each support **Open / Allowlist / Closed**. A 10-minute pairing code joins the sender/group to the corresponding allowlist; the command whitelist (owner) also grants Admin. Empty allowlist denies access.

---

## Feature Details & How to Use

### Chat, replies and sessions

- Streaming applies to private chats; groups do not stream.
- Incoming messages during a running task can be **queued** (default) or **interrupt** (inject immediately); changing requires save + reload and interrupts the active task.
- Quote/mention toggles apply to normal group replies; `qqbot_reply` accepts `{ to, text }` (nickname/OpenID) or `{ message_id, text }`; per-turn ledger prevents duplicates.
- Long replies paginate with headers like `(1/3)`; split sending breaks long text (>60 chars) into 1–5 messages (default max 3) with ~600 ms ±30% randomized delay; code blocks, short messages, approval/question button flows and single `qqbot_reply` messages are not split.
- `showToolResults` is off by default.
- `extras.autoCompact.enabled` is off by default; threshold `messageCount` default 80 (20–2000), sharing `/compact` logic.

### Group enhancements (v0.16.0)

- **Group policy `extras.groupPolicy`**: off by default. Modes: `normal`, `mention-only`, `random` (chance 0–1; requires mention-only disabled), `primary` (primary bot normal, extra bots only when mentioned). Muted groups (`mutedGroups` OpenIDs) are completely silent; mentioned messages always reply except in muted groups; `cooldownSeconds` throttles unmentioned replies.
- **Group summary `extras.groupSummary`**: off by default; `maxMessages` 20–500 default 120; extractive, cleared on restart.
- **Persona `extras.persona`**: off by default; `groups` format `groupOpenID=name|tone; ...`, `users` format `userOpenID=name|tone; ...`; user overrides group; `qqbot_persona` stores overrides for the current chat.
- **Idle heartbeat `extras.heartbeat`**: off by default; wakes a quiet group with probability, sends 1–2 sentences, `SILENT` means skip; configurable `groupId` (empty = most recent active group), quiet min/max, cooldown, silent cooldown, daily cap, active hours, chance, require-human-reply.
- **Security `extras.security`**: `maxPerMinute`, `strangerCooldownSec` (effective up to 30s), `blacklist`, `blockedWords`, `blockedReply`, `highRiskConfirm` + `confirmTools` (defaults include send file, remove sticker, one-click save sticker; admins exempt), `auditLog` writing `audit/audit.jsonl` and included in diagnostic bundles.
- **Retry `extras.retry`**: failed plain text enters a disk-backed queue retried at 2s, 4s, 8s… max 5 attempts across restarts; interactive button messages are not retried.
- **Poll/menu**: `qqbot_poll` 2–10 options, live counts/percentages, one vote per person but clicking again changes it; `qqbot_menu` 1–10 items, clicking sends the preset text.
- **Jobs panel**: manage current bot's reminders, subscriptions and pending retries.

### Search, Bilibili, music, video, papers

- `bing_search` (RSS first, HTML fallback), `rebang_hot`.
- `bili_read` (info/subtitles/danmaku/hot comments), `bili_frames` (frame collage for vision), `bili_search`, `bili_hot`.
- `qqmusic_read` parses QQ Music links/cards, song/artist/album/lyrics.
- `video_styles`, `bgm_list`, `video_plan`, `video_preview`, `make_video`, `video_agent`; needs local Chrome/Edge + ffmpeg.
- `paper_search` (OpenAlex + arXiv), `paper_read` (abstract + open-access PDF extraction); needs Python 3 + PyMuPDF; does not bypass paywalls; cached locally.

### Images, files, vision

- Vision enable + model in Images & Files; `qqbot_describe_image` for local or http(s) images.
- `image_gen`, `image_edit`, `image_add_text`, `image_to_gif`.
- `qqbot_send_file` sends images/videos/audio/documents to current or specified QQ chat; default allowed roots are the media directory and Agent working directory, extendable with extra directories; symlink real paths are validated.
- `present` artifacts auto-deliver after the turn (on by default, max 4 per turn). Media TTL cleanup defaults to 24h, 200 MB per file.

### Custom stickers & QQ system emoji

- Upload via settings page (button or drag-drop, multiple files) or tell the bot in QQ to save an image as a sticker.
- Settings grid supports tag-folder filtering, search, bulk delete, bulk relabel, label unlabeled items, zip export/import, test labeling.
- **Dedicated sticker labeling model** (`extras.sticker.labelProvider/labelModel`) is independent of vision; supports image input; save then "Test labeling"; empty disables auto-labeling.
- Auto naming/labeling generates description + emotion + scene + keywords and writes the semantic name into the index/filename.
- **Tag folders** (default on): organizes into `library/<tag>/<image>` (emotion → scene → keyword → uncategorized); AI starts with `sticker_tree` then uses `folder` in search/pick.
- **Similarity dedupe**: exact match 100%, otherwise dHash + aHash; >80% asks whether to keep, requiring `force: true`; needs Python + Pillow (without it, exact hash dedupe only).
- `convertToGif` optional (default off), `autoOptimize` default on (crop solid borders, resize >512px, compress; GIF untouched).
- Tools: `sticker_tree`, `sticker_search`, `sticker_pick`, `sticker_suggest`, `sticker_list`, `sticker_add`, `sticker_save_image`, `sticker_update`, `sticker_remove`.
- **QFace**: 546 entries, 404 with PNG, all emotion/scene/tag annotated; `qqface_list`, `qqface_send`; image mode by default (`allowNative=false`, native `<emoji:id>` is disabled because QQ private/group chats do not render it).

### TTS & ASR

- Six engines: `edge`, `doubao`, `mimo`, `bailian`, `gptsovits`, `openai`-compatible.
- Voices: default voice, "Query voices" from engine, "Audition" preview.
- 18 tones (neutral, happy, excited, gentle, sweet, angry, sad, serious, calm, whisper, shy, surprised, playful, comforting, cold, tired, crying, bored); speed 0.5–2; pitch adjustable.
- Tools: `tts_speak`, `tts_voices`, `tts_tone` (temporary tone/speed), `tts_profile` (per-chat preference).
- Output mp3/wav or `format=silk` (needs ffmpeg + `silk-wasm`; failures fall back to original format with a note); send via `qqbot_send_file`.
- `split: true` splits long text into short voice segments returning `paths`.
- Automatic fallback order Edge → Doubao → MiMo → Bailian → GPT-SoVITS → OpenAI (max 3 others), declarable engine in result.
- Cache keyed by text + provider + voice + speed + tone + pitch + format under the TTS output `cache/`.
- Auto voice replies: separate master switch, character cap 10–300 (default 60), group-chat toggle (off = private only).
- `voice_transcribe` transcribes QQ voice messages or a local audio path.

### Memory, reminders, subscriptions, interactions, diagnostics

- **Memory**: `memory_save`, `memory_search`, `memory_profile`, `memory_list`, `memory_forget`; isolated per bot, per group/user by default; visual manager in settings.
- **Reminders**: `reminder_add({ text, delay_seconds? | at?, repeat?: "none"|"daily"|"weekly" })`, `reminder_list`, `reminder_remove({ id })`; delivered to the creating chat; persisted per bot; retried; manageable in Jobs panel.
- **Subscriptions**: `subscribe_add({ kind: "weather"|"rss"|"github"|"news", query, schedule?: "daily"|"weekly"|"hourly", time?: "HH:MM", weekday?: 0-6, minute?: 0-59 })`, `subscribe_list`, `subscribe_remove({ id })`; pushed to the creating chat; failure retried after 10 minutes; tick default 60000ms.
- **Questions/approvals**: inline single/multi-select or reply with option number/text; first answer wins; stale buttons ignored; default timeout 5 minutes. Approval buttons are allow/deny, whitelist-only when configured; forwarded private cards cannot be clicked by others.
- **Diagnostics & Repair (v0.17.0)**: 5 groups / 33 selectable checks; progress bar, counts, percentages and ①②③ ordered status; "Start repair" runs diagnosis first then automatically fixes config normalization, missing dirs, corrupt JSON backup/reset, sticker index cleanup/backfill/dedupe, zombie retry cleanup, subscription re-scheduling, invalid reminders, temp files, optional Pillow/edge-tts installation; optional independent `extras.repair` model restricted to allowlisted actions; exports Markdown + JSON reports to `<PLUGIN_HOME>/exports/`; logs per appId to `bots/<appId>/repair/journal.jsonl`.

### v0.18.0 additions (12 features)

- **Knowledge-base RAG**: `knowledge_add` accepts text, local files (txt/md/csv/json/html/docx/pptx/xlsx/pdf) or a web URL; `knowledge_search` returns relevant chunks with source titles; `knowledge_list` / `knowledge_remove` / `knowledge_stats` manage documents; stored per bot at `bots/<appId>/knowledge/knowledge.json`.
- **v0.19.0 knowledge file manager**: inside the Knowledge & web reading theme, the top shows the current local knowledge folder (breadcrumbs + absolute path) and below is a detailed file/folder list with upload (button/drag-and-drop), new folder, delete, parse and "AI classify". With "Auto-parse files" and "AI auto-organize after parsing" checked, uploaded/imported files are extracted into the index, classified by the model into a category folder under `knowledge/files/` (moving the file and updating source/tags), with an extension-based fallback when the model is unavailable. The panel also connects WebDAV (Jianguoyun / Nextcloud / AList etc.), local/sync folders (Baidu Netdisk sync space / OneDrive sync folders etc.) rclone remotes (OneDrive / Google Drive / Dropbox etc.) China Mobile Cloud Drive (official Skill QR authorization; browse Personal Cloud and import, credentials isolated per bot under `cmcloud-home`) and Quark Cloud Drive (official Skill OAuth; browse, download & import), with test, browse and single-file/folder import (max 30 files, 50MB per file, 100MB total). The AI can also manage files with `knowledge_file_list` / `knowledge_mkdir` / `knowledge_file_parse` / `knowledge_organize` / `knowledge_file_delete`.
- **v0.20.0 permission isolation visual tweak**: turning off "Enable permission isolation" fades the matrix checkboxes, descriptions, "Restore default preset" button and tier lists below to gray-white (opacity 0.42 + grayscale filter with transition) and disables their interaction until switched back on.
- **v0.20.1 isolation switch on top**: "Enable permission isolation" now sits at the very top of the Security & permissions theme; the bot permission capsule (Chat / Work / Developer / Custom) follows the toggle — when off, its colored dots and active backgrounds fade to gray-white and cannot be clicked; turning it back on restores colors and interaction.
- **Web reading & read-later**: `web_read` extracts title/text/summary/points (optionally `save:true` into the knowledge base or `later:true` into read-later); `read_later_add/list/read/remove` manage the list.
- **Scheduled AI jobs**: `ai_job_add` accepts a 5-field Cron or daily/weekly/hourly/interval schedule, calls the model when due and sends the result back to the originating chat; `ai_job_list` / `ai_job_pause` / `ai_job_remove` / `ai_job_run` manage jobs; failures are recorded and briefly notified.
- **Todo board**: `todo_add` supports due date, assignee, priority (high/medium/low) and note; `todo_list` / `todo_done` / `todo_update` / `todo_remove` / `todo_report` manage per-chat tasks.
- **Daily briefing**: `briefing_add` configures a per-chat daily time (default 08:00) aggregating wttr.in weather, todos, today's reminders and Google News RSS keyword headlines, with optional LLM polish; `briefing_list` / `briefing_pause` / `briefing_remove` / `briefing_send_now` manage it.
- **Group minutes & export**: messages are persisted per group to `bots/<appId>/group-report/history/YYYY-MM-DD.jsonl` from this version onward (no backfill); `group_minutes` generates structured Markdown (topics/decisions/action items/@people/one-line summary) exported to the exports dir (optionally `send_file:true`); falls back to extractive minutes if the model is unavailable; `group_minutes_history` shows recorded counts.
- **Sticker workshop**: `sticker_make` chains image generation / caption / GIF conversion / tagging into the sticker library using the existing image generation and sticker library settings.
- **Voice dialog mode**: when enabled, incoming QQ voice is auto-transcribed via ASR, the model is asked for a short spoken-style reply, and the reply is optionally synthesized via TTS and sent as a voice message. Requires a TTS engine and `extras.asr.baseUrl/apiKey`; see FAQ.
- **Audio/video insight**: `media_transcribe` transcribes local audio/video via ffmpeg + ASR; `media_summarize` produces summary, points and approximate chapter timestamps and exports Markdown + transcript txt (`maxMB` default 500, optional `send_file:true`).
- **Office toolbox** (on by default, no switch): `office_create` generates Word/Excel/PPT/Markdown/CSV/HTML/TXT; `pdf_tool` supports merge/split/extract/compress/ocr (PDF via `pypdf`; OCR also needs `fitz` + `pytesseract` + `tesseract`); `image_convert` batch-compresses/resizes/converts images (Pillow).
- **Translation & bilingual groups**: `translate_text` translates text; `translate_mode` toggles per-chat auto-translation/bilingual replies; `translate_status` shows settings. Foreign-language inbound messages get a target-language translation appended; bilingual mode asks the model to reply in both languages.
- **Usage & cost panel**: records token usage from session events per day/model in `bots/<appId>/usage/usage.json`; the settings theme shows today/week/month/all stats, a daily bar chart and estimated cost; `usage_summary` / `usage_reset_today` tools; alerts `usage.alertTarget` (`c2c:OpenID` or `group:OpenID`) when daily/monthly budgets are exceeded. Prices are estimates, not provider bills.

---

## All Tools

> Extra bots append `_<appId>` to every tool name.

Search/news: `bing_search`, `rebang_hot`. Bilibili: `bili_read`, `bili_frames`, `bili_search`, `bili_hot`. Music: `qqmusic_read`. Video: `video_styles`, `bgm_list`, `video_plan`, `video_preview`, `make_video`, `video_agent`. Papers: `paper_search`, `paper_read`. Usage: `token_usage`. Vision: `qqbot_describe_image`. Images: `image_gen`, `image_edit`, `image_add_text`, `image_to_gif`. Voice: `tts_speak`, `tts_voices`, `tts_tone`, `tts_profile`, `voice_transcribe`. Stickers: `sticker_tree`, `sticker_search`, `sticker_pick`, `sticker_suggest`, `sticker_list`, `sticker_add`, `sticker_save_image`, `sticker_update`, `sticker_remove`. QQ emoji: `qqface_list`, `qqface_send`. Memory: `memory_save`, `memory_search`, `memory_profile`, `memory_list`, `memory_forget`. Reminders: `reminder_add`, `reminder_list`, `reminder_remove`. Subscriptions: `subscribe_add`, `subscribe_list`, `subscribe_remove`. Interaction: `qqbot_poll`, `qqbot_menu`, `qqbot_persona`. Reply: `qqbot_reply`. File: `qqbot_send_file`. Knowledge: `knowledge_add`, `knowledge_search`, `knowledge_list`, `knowledge_remove`, `knowledge_stats`. Knowledge files: `knowledge_file_list`, `knowledge_mkdir`, `knowledge_file_parse`, `knowledge_organize`, `knowledge_file_delete`. Web: `web_read`, `read_later_add`, `read_later_list`, `read_later_read`, `read_later_remove`. AI jobs: `ai_job_add`, `ai_job_list`, `ai_job_remove`, `ai_job_pause`, `ai_job_run`. Todos: `todo_add`, `todo_list`, `todo_done`, `todo_update`, `todo_remove`, `todo_report`. Briefings: `briefing_add`, `briefing_list`, `briefing_remove`, `briefing_pause`, `briefing_send_now`. Group minutes: `group_minutes`, `group_minutes_history`. Sticker workshop: `sticker_make`. Voice dialog: `voice_dialog_status`. Media: `media_transcribe`, `media_summarize`. Office: `office_create`, `pdf_tool`, `image_convert`. Translation: `translate_text`, `translate_mode`, `translate_status`. Usage: `usage_summary`, `usage_reset_today`.

---

## Configuration & Data

- Main config: `<DSH profile>/cordis.patch.yml` (contains plaintext credentials; never share).
- Extra bots: `<DSH profile>/qqbot-bots.json` (mode `0600`).
- Per-bot data: `~/.dsh-qqbot/bots/<appId>/` with `stickers/`, `memory/`, `reminders/`, `subscriptions/`, `tts/` (+`cache/`), `heartbeat/`, `persona/`, `retry/`, `audit/`, `repair/`, plus v0.18.0 dirs: `knowledge/` (`knowledge.json`, `manager.json`, `drives.json`, `files/`), `webread/` (`readlater.json`), `ai-jobs/` (`ai-jobs.json`), `todo/` (`todos.json`), `briefing/` (`briefings.json`), `group-report/` (`history/YYYY-MM-DD.jsonl`), `translate/` (`translate-settings.json`), `usage/` (`usage.json`), `exports/` (minutes, media summaries, office toolbox output).
- Shared media cache: `~/.dsh-qqbot/media/`.
- Legacy single-bot data under `~/.dsh-qqbot/` is migrated to the primary bot directory; diagnostics repair can re-run index/directory repairs if needed.
- Advanced settings can be edited under the plugin's `extras` section in `cordis.patch.yml`; each bot's settings are independent. Save and fully restart DSH.

---

## FAQ

**Settings page looks old / new features don't work after upgrade.**  
Check for the yellow version-mismatch banner, fully quit DSH from the tray, and reopen.

**Group messages without @mention still get no reply after disabling the mention gate.**  
QQ only pushes @mention messages by default. A group admin must set the bot's allowed group message scope to all messages.

**Multiple bots fight over replies in one group.**  
Set other bots to mention-only or primary-priority in Group & Enhancements, adjust random chance/cooldown, or add the group to muted groups.

**A user cannot use a tool/command.**  
Check the user's tier, the permission matrix, blacklist/rate limits/blocked words, and remember extra-bot tools carry the `_<appId>` suffix (permission matching is prefix-based).

**What is voice dialog mode?**
When enabled, an incoming QQ voice message is automatically transcribed by ASR, passed to the model with a request for a short spoken-style answer, and the reply is synthesized by TTS and sent back as a voice message. Configure a TTS engine under Voice synthesis and set `extras.asr.baseUrl/apiKey`; the mode is off by default, with a reply length cap (default 120 chars; overly long replies or code/links fall back to text). This differs from the existing TTS auto-voice switch, which only applies to text messages.

**How do I get someone's OpenID?**  
Have them send `/bot-me` in the group or private chat.

**Voice synthesis voice query fails or no sound.**  
Verify the engine is enabled and credentials are correct; save and fully restart DSH; `silk` requires ffmpeg + `silk-wasm` and falls back to mp3 otherwise; clearing the TTS cache can rule out stale cache.

**Sticker auto-labeling or GIF conversion doesn't work.**  
Enable the sticker library, select a vision-capable sticker labeling model, save and click Test labeling. Without Python + Pillow, dedupe is exact-hash only, GIF conversion falls back to the original, and auto-optimize is skipped.

**How do I fully remove a bot and its data?**  
Delete the extra bot in the manager dialog, then manually remove `~/.dsh-qqbot/bots/<appId>/`. Export a backup first if needed.

**Do existing data, stickers and memories survive an upgrade?**  
Yes. Primary bot keeps migrated data; extra bot directories are separate and never overwritten.

---

## Testing, Development & Version

- Current version: `0.52.0` (consistent in `package.json`, `lib/shared/plugin-version.js`, `lib/client.js`).
- This repository is a compiled runtime distribution (`lib/` contains plain JavaScript, declarations, client UI, assets and locales); it does not include the upstream TypeScript `src/` or build pipeline. Install from npm/GitHub; no local build needed.
- Regression tests (run in the repository root):

```bash
node test-v0191.mjs
node test-v0190.mjs
node test-v0180.mjs
node test-v0171.mjs
node test-v0170.mjs
node test-v0160.mjs
node test-multibot-v0152.mjs
```

- Changelog: [CHANGELOG.md](./CHANGELOG.md) / [CHANGELOG_EN.md](./CHANGELOG_EN.md).
- Issues: <https://github.com/xbydx/dsh-qqbot-ultra/issues>.
- Documentation updated 2026-12-30 for code version v0.35.0.

---

## License

MIT. Community-enhanced fork; copyright and license of the original `@tencent-connect/dsh-qqbot` project and contributors are retained.
