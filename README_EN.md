<div align="center">

<img width="120" src="https://img.shields.io/badge/🤖-QQBot_Ultra-2b6cff?style=for-the-badge" alt="QQBot Ultra" />

# QQBot Ultra

**A multi-bot enhanced QQ plugin for DeepSeek Harness (DSH), based on [@tencent-connect/dsh-qqbot](https://github.com/tencent-connect/dsh-qqbot) 0.5.6. Run several QQ bots online at once and chat with DeepSeek Harness from QQ private and group chats.**

[![npm version](https://img.shields.io/npm/v/dsh-qqbot-ultra)](https://www.npmjs.com/package/dsh-qqbot-ultra)
[![License](https://img.shields.io/badge/license-MIT-green)](./LICENSE)
[![GitHub](https://img.shields.io/badge/GitHub-xbydx%2Fdsh-qqbot--ultra-181717)](https://github.com/xbydx/dsh-qqbot-ultra)

[简体中文](./README.md) | English

</div>

---

## What is QQBot Ultra?

QQBot Ultra is a community-enhanced distribution of Tencent's official `@tencent-connect/dsh-qqbot` 0.5.6. It connects DeepSeek Harness to QQ and adds a **multi-bot manager**: several independent QQ bots can stay online at the same time, each with its own AppID and AppSecret.

Highlights:

- **Multiple bots online simultaneously** — connect several QQ bots; they all keep sending and receiving messages.
- **One panel to manage them** — add, rename, select, and delete bots and see their online status.
- **Per-bot settings** — selecting a bot switches which bot the settings panel below edits (service access, model, prompts, message handling, and more).
- **One-click backup and restore** — export every bot's settings and credentials to a backup file and restore the whole setup on another machine or after reinstalling.
- **All upstream chat features** — private and group chats, streaming, per-conversation sessions, vision, file replies, approval/question buttons, proactive delivery, and access control.

> QQBot Ultra is a community fork, not an official Tencent release. The upstream project and its contributors retain copyright under the MIT license.

## Highlights

### Multi-bot management

Open **QQBot Ultra** in the DSH sidebar. The top bar shows the selected bot's logo and name together with a **Switch bot / 切换机器人** button.

The **Manage QQ Bots** dialog provides:

| Action | Description |
|--------|-------------|
| Add a bot | Enter a name, AppID, and AppSecret, then click **Add and connect / 添加并连接**. The bot connects and appears in the list. |
| Online status | Each row shows the bot name, AppID, and online state. |
| Select a bot | Click **Select / 选择**; the settings below now apply to that bot. Other bots stay online. |
| Rename | Change the display name of the primary or any additional bot. |
| Delete | Stop and remove an additional bot. The primary bot cannot be deleted; use Change credentials or Unbind instead. |

Each additional bot must first be created as a separate application on the QQ Open Platform so that it has its own AppID and AppSecret. The same AppID cannot be added twice.

### Backup and import

At the bottom of the manager dialog you'll find **Export backup** and **Import backup**:

| Action | Description |
|--------|-------------|
| Export backup | Downloads `qqbot-ultra-backup-*.json` with the name, AppID, AppSecret, complete settings, and active selection of the primary and every additional bot. |
| Import backup | Pick a previously exported `.json` file and confirm. It **overwrites** all current bots, credentials and settings; additional bots reconnect immediately and the primary bot reconnects after the plugin reloads. |

> **The backup contains plaintext AppSecrets. Keep it only on a trusted local device; never upload or share it.** Imports are rebuilt through an allowlisted schema. A file that is not a QQBot Ultra backup, has an unsupported version, or contains invalid fields is rejected without changing the running configuration.

### Upstream capabilities

- Private chats and group chats; each peer or group keeps its own agent session.
- Group mention gate (**only reply when mentioned**) can be toggled in settings.
- Streaming replies, queued vs. interrupting message handling.
- Slash commands: `/new`, `/compact`, `/unarchive`, `/model`, `/preset`, `/stop`, `/bot-ping`, `/bot-version`, `/bot-status`, `/bot-help`.
- Vision analysis for images sent in QQ, file sending with a path allowlist, inline questions and approval buttons.
- Access control for private chats, groups, and commands (open / allowlist / disabled).
- Proactive delivery for turns started outside QQ, such as scheduled tasks.
- QR-code / credential binding; credentials are stored in the DSH profile.

### Changes compared with upstream 0.5.6

- New multi-bot manager and top-bar bot switcher; several bots run at the same time.
- Additional bots and their per-bot config overrides are persisted in `<profileDir>/qqbot-bots.json` (file mode 0600).
- Each bot has its own connection status and session routing.
- Fixed the "invalid request envelope" error when renaming a bot.
- Fixed additional bots checking the primary bot's AppID, which could send an `AccessConfigConflict` internal error into a QQ group.
- Improved add-bot feedback: immediate notice and list refresh; the new bot connects and comes online.
- Fixed alignment and width of the add-bot form inputs.
- Added full **backup and import** for multi-bot settings, with validation before an import can touch the running configuration.
- Fixed `install.sh` to install `dsh-qqbot-ultra` by default instead of the upstream `@tencent-connect/dsh-qqbot`.
- Package and UI title renamed to **QQBot Ultra** (npm package `dsh-qqbot-ultra`).

## Installation

### DSH Desktop (recommended)

1. Open DSH and go to **Plugins** in the sidebar.
2. Add a plugin by package name:

   ```text
   dsh-qqbot-ultra
   ```

3. **QQBot Ultra** will appear in the sidebar.
4. If an older QQ bot plugin is installed (`@tencent-connect/dsh-qqbot` or the earlier `qqbot-ultra` name), disable it first so both do not claim the `im-qqbot` row.

### Command line

```bash
npx @deepseek-ai/dsh plugin --profile <profile> add dsh-qqbot-ultra
npx @deepseek-ai/dsh --profile <profile>
```

### From GitHub

Install from the Git repository / GitHub URL:

```text
https://github.com/xbydx/dsh-qqbot-ultra.git
```

Requirements: DeepSeek Harness 0.2.0-rc.2 or newer. This release was verified on DSH Desktop 0.3.0-rc.4.

## Quick start

1. Open **QQBot Ultra** in the DSH sidebar.
2. Bind the primary bot: scan the QR code shown on first use, or click **Change credentials / 更换凭据** and enter its AppID and AppSecret. You can also provide `QQBOT_APPID` and `QQBOT_SECRET` through the environment.
3. To add another bot, click **Switch bot / 切换机器人**, fill in **Name**, **AppID**, and **AppSecret**, then click **添加并连接** (Add and connect).
4. Click **Select / 选择** next to a bot and close the dialog with **完成**. The top bar changes to that bot, and settings saved below apply to the selected bot only. All bots remain online.
5. Use **Rename / 重命名** to change names; additional bots can be deleted. The primary bot cannot be deleted.

### Backup and migration

- Open **Switch bot / 切换机器人** and click **Export backup** at the bottom of the dialog to save a `qqbot-ultra-backup-*.json` file.
- After reinstalling or moving to another DSH installation, click **Import backup** in the same place and choose that file. Confirm to restore all bots and settings.
- The exported file contains credentials. Treat it like a password: do not commit it to git or share it in chat.

### Replying to group messages without @mention

Two conditions are required:

1. In DSH, turn off **群聊仅回复 @机器人的消息** (`requireMention`).
2. In the QQ group, allow the bot to receive all group messages: group → bot → settings → "group message scope the bot can obtain" → **all messages in the group**. The exact menu wording varies by QQ version; some capabilities require making the bot a group administrator.

The plugin's switch alone is not enough: by default QQ only pushes group messages that mention the bot, so other messages never reach the plugin.

## Common settings

| Setting | Default | Description |
|---------|---------|-------------|
| Mention required in groups (`requireMention`) | on | When off, answer every group message pushed by QQ (also change the QQ group permission above). |
| Streaming (`streaming`) | on | Stream replies in private chats. |
| Show tool results (`showToolResults`) | off | Send tool results (success or failure) to QQ; when off, none are sent. |
| Message handling (`messageHandlingMode`) | `queue` | Queue after the current task, or `interrupt` to add the message to the current task immediately. |
| Access (`access`) | everyone | Private, group, and slash-command access can each be open, allowlist, or disabled. |
| Permission isolation (`permissions`) | on (users not listed fall back to Normal) | Three tiers (Normal / Trusted / Admin) decide which tools and slash commands each QQ sender may use, resolved by OpenID; edit presets and lists in the "安全与权限" (Security & Permissions) tab. |
| Working directory (`cwd`) | `~/.dsh-qqbot/workspace` | Agent working directory for this bot; absolute paths or `~` are supported. |
| Provider / model / preset | from profile | LLM and agent preset used by the selected bot. |
| Group / direct prompt | empty | Extra role or instruction prompt for this bot. |
| Vision (`vision`) | off | Enable a vision model to analyze images in QQ messages. |
| File sending (`sendFile`) | path allowlist | Add extra directories from which files may be sent. |

See `lib/config.js` and the settings page for all options (history buffer, timeouts, proactive delivery, media limits, and more).

**Permission isolation (v0.12.0):** the former "访问控制与安全" (Access Control & Security) tab is now **「安全与权限」** and also contains the slash-command access mode/whitelist moved from the "斜杠指令" tab. It adds three editable tiers — Normal (default fallback), Trusted (adds image generation, video, paper search, session commands), Admin (all 20 permission points, including sticker management, `/model`, `/preset`) — a 3×20 permission matrix, trusted/admin OpenID lists, and a restore-defaults button. Paired owners are automatically Admin. Denied tool/command calls fail with a readable "⛔ 权限不足…" message; non-QQ turns and `permissions.enabled: false` bypass the checks. Since v0.12.1 the first row of this tab is a rounded **robot-permission capsule**: Chat (green) / Work (blue, default) / Developer (orange) / Custom (gray-white); clicking one replaces all three tiers at once, any manual matrix toggle switches to Custom (`permissions.mode`). See `CHANGELOG_EN.md` for the full list.
﻿
## Optional extension features (new in v0.7.0)

Optional features, **always auto-loaded by default** (there is no master switch / "enable optional tools" toggle on the settings page); each module is isolated so a failure never affects the gateway or other tools. Since v0.7.8 the bot settings page no longer has a separate "Extensions" section: every feature sits under a feature-theme card (see the "Settings page location" column below), and each theme header can be collapsed / expanded, all expanded by default. You can still set `extras.<module>.enabled: false` by hand in `cordis.patch.yml` to disable one module.

| Tool | Purpose | Settings page location | Requirement |
| --- | --- | --- | --- |
| `bing_search` | Bing web search (RSS first, HTML fallback, query cleanup + relevance fallback) | 搜索与资讯 (Search & news) | none |
| `bili_read` / `bili_frames` / `bili_search` / `bili_hot` | Bilibili video info/subtitles/danmaku/hot comments, frame collage (needs vision), search, hot list | 视频与音乐 (Video & music) | none (`bili_frames` needs `vision`) |
| `video_styles` / `bgm_list` / `video_plan` / `video_preview` / `make_video` / `video_agent` | Render a script + style pack into an MP4 with optional TTS/BGM | 视频与音乐 (Video & music) | optional: `puppeteer-core`, Chrome/Edge, `ffmpeg`, `edge-tts`, `styleRoot`/`bgmRoot` |
| `tts_speak` / `tts_voices` / `tts_tone` | Multi-engine TTS (v0.11.0): `edge` (free, default) / `doubao` / `mimo` / `bailian` / `gptsovits` / `openai`-compatible, with unified `speed` multiplier, 18 speaking tones/emotions via `tts_tone({ tone, speed })` (persists for later `tts_speak`; `reset:true` restores; `tts_speak` accepts per-call `tone`/`speed`), and voice listing (`tts_voices`: live Microsoft query for edge, Volcengine OpenAPI for Doubao when AK/SK are set, official tables or settings presets otherwise); send with `qqbot_send_file` | `edge-tts` (edge only); API keys / local servers for other engines; `ffmpeg` for Bailian speed-up & silk (`silk-wasm` for silk) |
| `paper_search` / `paper_read` | Search open-access papers and extract PDF text | 论文检索 (Paper search) | Python 3 + PyMuPDF (`QQBOT_PYTHON` or `extras.pythonBin`) |
| `qqmusic_read` | QQ Music song info / lyrics / hot comments | 视频与音乐 (Video & music) | none |
| `rebang_hot` | Today's hot list / Bilibili hot list | 搜索与资讯 (Search & news) | none |
| `token_usage` | Token usage counters for the current session | 聊天与会话 (Chat & sessions) | none |

**Heartbeat** is off by default: set `extras.heartbeat.enabled: true` and `groupId` (the group's OpenID). When the group has been quiet for a while, the plugin wakes that group's session; 1–2 sentences of plain output are delivered to the group, and `SILENT` means "say nothing". The message buffer is in-process (cleared on restart); state lives in `~/.dsh-qqbot/heartbeat.json`.

Common parameters and per-module switches (`tts` engine/voice/speed/format and per-engine credentials, `bing` market, all `heartbeat` parameters, per-module switches) can be edited and saved directly on the settings page, under the matching feature theme: `bing` / `rebang` under 搜索与资讯 (search & news), `bilibili` / `qqmusic` / `video` under 视频与音乐 (video & music), `paper` under 论文检索 (paper search), `tts` under 语音合成 (voice synthesis), and `token` / `heartbeat` under 聊天与会话 (chat & sessions). The settings page has 11 collapsible themes (接入与绑定, 聊天与会话, 模型与提示词, 图片与文件, 提问与审批, 斜杠指令, 访问控制与安全, 搜索与资讯, 视频与音乐, 论文检索, 语音合成), all expanded by default. Other hand-written keys (`outDir`, `pythonBin`, `cacheDir`, …) still live under `im-qqbot.config.extras` in `cordis.patch.yml` and are preserved when saving settings:

```yaml
- id: im-qqbot
  config:
    extras:
      heartbeat:
        enabled: false
        groupId: ''
        chance: 0.35
```

Notes:

- The third-party binaries/packages (`edge-tts`, `ffmpeg`, `puppeteer-core`, PyMuPDF) are **not bundled**. Missing ones produce a readable error for that tool only; `CHROME_PATH`, `FFMPEG_BIN`, `QQBOT_PYTHON` and `EDGE_TTS_BIN` env vars are honored.

## Security and data

- Additional bot credentials are stored in `qqbot-bots.json` inside the active DSH profile, with mode `0600`. **It contains plaintext AppSecrets; never share or commit it.**
- Primary bot credentials live in the DSH profile configuration.
- This GitHub repository is a distribution and contains **no real AppID/AppSecret, `qqbot-bots.json`, or chat records**.
- The repository's `cordis.patch.yml` is only a bundle template with environment placeholders.
- For backup or migration, use **Export backup / Import backup** in the manager dialog. The exported file contains the primary and additional bots' AppSecrets, so store it privately and never upload or share it.
- `install.sh` now installs `dsh-qqbot-ultra` by default. You can also install it from the DSH plugin list or with `dsh plugin add dsh-qqbot-ultra`.

## Repository notes

- This is a compiled distribution: `lib/` contains the runtime JavaScript, type declarations, client UI code, assets, and locale files. The upstream TypeScript `src/` project and build scripts are not included.
- Current release: `0.7.8` (based on upstream `0.5.6`). `CHANGELOG.md` records this distribution's changes and retains the upstream history.
- DSH 0.4 note: at `apply` time the `tools` / `llm` / `attachments` services are not active yet; extras must register inside `ctx.inject([...], scopedCtx => …)`. Fixed in v0.7.1 — if `qqbot_send_file`, `qqbot_describe_image` or any extras tool is missing from the tool list, make sure you are on 0.7.1 or newer.
- Upstream project: <https://github.com/tencent-connect/dsh-qqbot>

### FAQ

**The page still shows the old bot after I added a new one.**  
After adding, click **完成**, then click **选择** next to the new bot. Selecting changes the settings target; it does not disconnect other bots.

**I turned off the mention requirement, but ordinary group messages still get no reply.**  
Ask a group admin to set the bot's allowed group-message scope to all messages. QQ only pushes @mention messages by default.

**Do previous chats and sessions survive?**  
Sessions are keyed by `qqbot:<AppID>:<scope>:<peerId>` and saved separately. Upgrading with the same AppID keeps existing sessions; each additional bot has its own sessions.

## License

[MIT](./LICENSE)

Based on [tencent-connect/dsh-qqbot](https://github.com/tencent-connect/dsh-qqbot). Copyright and license of the original project and its contributors are retained.
