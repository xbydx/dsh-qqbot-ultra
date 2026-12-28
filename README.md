<div align="center">

<img width="120" src="https://img.shields.io/badge/🤖-QQBot_Ultra-2b6cff?style=for-the-badge" alt="QQBot Ultra" />

# QQBot Ultra

**基于 [@tencent-connect/dsh-qqbot](https://github.com/tencent-connect/dsh-qqbot) 0.5.6 的多机器人增强版 DSH 插件。让多个 QQ 机器人同时在线，把 DeepSeek Harness 接入 QQ 私聊和群聊。**

[![npm version](https://img.shields.io/npm/v/dsh-qqbot-ultra)](https://www.npmjs.com/package/dsh-qqbot-ultra)
[![License](https://img.shields.io/badge/license-MIT-green)](./LICENSE)
[![GitHub](https://img.shields.io/badge/GitHub-xbydx%2Fdsh-qqbot--ultra-181717)](https://github.com/xbydx/dsh-qqbot-ultra)

[English](./README_EN.md) | 简体中文

</div>

---

## 这是什么？

**QQBot Ultra** 是 DeepSeek Harness（DSH）的 QQ 机器人插件，基于腾讯官方 `@tencent-connect/dsh-qqbot` 0.5.6 修改而来。

它在原版能力之上加入了**多机器人管理**：你可以在 DSH 侧边栏里同时连接多个 QQ 机器人，每个机器人使用自己的 AppID / AppSecret 接入 QQ；它们会同时在线，可以分别用于不同的群、频道或私聊场景。

- **多机器人同时在线**：同时连接多个 QQ 机器人，不是切换登录，而是全部保持在线、各自收发消息。
- **一个面板统一管理**：列表里可以添加、重命名、选择、删除机器人，并查看在线状态。
- **按机器人独立配置**：选中哪个机器人，下方设置面板就配置哪个；服务范围、模型、提示词、消息处理方式等都可以分别设置。
- **一键备份与恢复**：导出包含全部机器人配置和凭据的备份文件，换机或重装后一键导入完整恢复。
- **保留原版全部聊天能力**：私聊/群聊、流式回复、上下文会话、视觉理解、文件发送、审批与提问按钮、主动推送、访问控制等。

> QQBot Ultra 是社区增强版，不是腾讯官方发布的版本。上游版权与 MIT 许可归原项目所有。

---

## 功能亮点

### 多机器人管理

进入侧边栏 **QQBot Ultra**，页面顶部会显示当前选中机器人的 **Logo、名称和「切换机器人」按钮**。

点击「切换机器人」打开 **管理 QQ 机器人** 面板：

| 操作 | 说明 |
|------|------|
| 添加机器人 | 填写名称、AppID、AppSecret，点击「添加并连接」；保存后机器人立即上线并出现在列表。 |
| 查看状态 | 列表每项显示名称、AppID 和在线状态。 |
| 选择机器人 | 点击「选择」后，下方设置面板会切换到该机器人；其它机器人仍保持在线。 |
| 重命名 | 可修改主机器人和额外机器人的显示名称。 |
| 删除机器人 | 可删除额外机器人并断开连接；主机器人不能删除（可更换凭据或解绑）。 |

> 每个额外机器人都需要先在 QQ 开放平台创建一个独立的机器人应用，并拿到属于它自己的 **AppID** 和 **AppSecret**。同一个 AppID 不能重复添加。

### 备份与导入

管理弹窗底部有「导出备份」和「导入备份」：

| 操作 | 说明 |
|------|------|
| 导出备份 | 生成 `qqbot-ultra-backup-*.json` 并下载到本机，包含主机器人和全部额外机器人的名称、AppID、AppSecret、每台机器人的完整设置以及当前选中项。 |
| 导入备份 | 选择之前导出的 `.json` 文件，确认后用备份**覆盖**当前全部机器人、凭据和设置；额外的机器人会立即重建连接，主机器人会在插件重载后重连。 |

> **备份文件含明文 AppSecret，只应保存在可信的本机，不要上传到网盘、公开仓库或发给他人。** 导入采用白名单校验，不是 QQBot Ultra 的备份文件、版本不支持或字段非法时会被拒绝，不会修改运行中的配置。

### 继承原版能力

- **私聊与群聊**：QQ 群、私聊均可对话；每个私聊用户或群聊各自使用独立会话上下文。
- **群聊 @ 开关**：「群聊仅回复 @机器人的消息」可开启或关闭。
- **流式输出**：私聊可按设置流式发送回复。
- **消息处理方式**：支持「排队」（当前任务结束后处理新消息）与「插话」（立即补充到当前任务）。
- **斜杠命令**：会话管理、模型切换、状态查询等。
- **视觉理解**：配合视觉模型分析 QQ 消息中的图片。
- **文件发送**：通过 `qqbot_send_file` 将本地文件发送给 QQ 用户，默认启用路径白名单。
- **提问与审批**：支持内联按钮和审批请求，可在 QQ 里完成选择或确认。
- **访问控制**：私聊、群聊、命令分别支持「所有人 / 白名单 / 关闭」。
- **主动推送**：定时任务等非 QQ 入站回合可以主动把结果推送到 QQ。
- **二维码/凭据绑定**：首次使用可扫码绑定，凭据保存到 DSH profile。

### 相比上游 0.5.6 的改动

- 新增完整的**多机器人管理器**与顶部机器人切换栏，可同时运行多个机器人。
- 新增 `<profileDir>/qqbot-bots.json` 持久化额外机器人配置（文件权限 0600）。
- 每个机器人拥有独立的会话路由、连接状态与配置覆盖。
- 修复重命名机器人时的「无效的请求信封」错误。
- 修复额外机器人读取主机器人配置做 AppID 校验，导致 QQ 群收到 `AccessConfigConflict` 内部错误的问题。
- 优化添加机器人后的反馈：立即提示并刷新列表，同时让新机器人连接上线。
- 修正添加机器人表单的输入框对齐与宽度。
- 新增多机器人配置**备份与导入**，导入前可校验、导入后自动恢复主/额外机器人及设置。
- 修正 `install.sh`：默认安装 `dsh-qqbot-ultra`，不再误装上游 `@tencent-connect/dsh-qqbot`。
- 包名、插件标识与界面标题改为 **QQBot Ultra**（npm 包名 `dsh-qqbot-ultra`）。

---

## 安装

### 方式一：DSH 桌面端（推荐）

1. 打开 DSH，进入左侧栏 **插件**（或插件市场）。
2. 选择从 npm / 插件市场添加，输入包名并安装：

   ```text
   dsh-qqbot-ultra
   ```

3. 安装完成后，侧边栏会出现 **QQBot Ultra** 入口。
4. 如果之前装过旧版 QQ 机器人插件（`@tencent-connect/dsh-qqbot` 或旧名称 `qqbot-ultra`），**请先停用旧插件**，避免两个插件同时占用 `im-qqbot`。

### 方式二：命令行安装到 profile

```bash
npx @deepseek-ai/dsh plugin --profile <你的profile名> add dsh-qqbot-ultra
npx @deepseek-ai/dsh --profile <你的profile名>
```

### 方式三：从 GitHub 仓库安装

在 DSH 插件管理中选择从 GitHub / Git 地址安装：

```text
https://github.com/xbydx/dsh-qqbot-ultra.git
```

或在命令行指定仓库地址（具体参数以你使用的 DSH 版本为准）。

> 环境要求：DeepSeek Harness 0.2.0-rc.2 或更高版本；当前版本在 DSH Desktop 0.3.0-rc.4 上验证通过。

---

## 快速上手

### 1. 打开插件页面

安装完成后，点击左侧栏 **QQBot Ultra**，会看到顶部机器人栏和下方设置面板。

### 2. 绑定第一个机器人（主机器人）

- 首次没有凭据时，按页面提示用手机 QQ 扫码绑定；或者
- 在面板中点击「更换凭据」，填入主机器人的 **AppID / AppSecret**。
- 也可以通过环境变量 `QQBOT_APPID`、`QQBOT_SECRET` 提供凭据。

绑定成功后，页面会显示「已绑定 · 在线」，顶部显示该机器人的名称。

### 3. 添加更多机器人

1. 点击顶部 **切换机器人**。
2. 在弹窗中的「添加机器人」区域依次填写：
   - **名称**：给这个机器人起个好认的名字，例如「工作号」
   - **AppID**：QQ 开放平台里该机器人的 AppID
   - **AppSecret**：对应的 AppSecret
3. 点击 **添加并连接**。
4. 新机器人连接成功后，会出现在机器人列表里并显示在线状态。
5. 点击 **完成** 关闭弹窗。

重复以上步骤即可继续添加更多机器人，没有数量上限（受你的 QQ 开放平台应用数量和本机资源限制）。

### 4. 切换并配置某个机器人

- 点击 **切换机器人** → 在某个机器人旁边点 **选择** → 点 **完成**。
- 顶部机器人栏会变成所选机器人的 Logo 和名称。
- 下方的「服务范围」「基础设置」「模型」「提示词」等保存后，只作用于**当前选中的机器人**。
- 切换选择**不会让其它机器人掉线**，它们依然在后台同时在线。

### 5. 重命名或删除

- 在管理弹窗中点击对应机器人的 **重命名**，输入新名称。
- 额外机器人可以点击 **删除**，删除后会停止该机器人的连接并从列表中移除。
- 主机器人不可删除；如需换号，请使用「更换凭据」或「解绑」。

### 6. 备份与迁移

- 打开 **切换机器人** → 在管理弹窗底部点击 **导出备份**，保存生成的 `qqbot-ultra-backup-*.json`。
- 重装或换一台 DSH 后，在同样的位置点击 **导入备份** 并选择该文件，确认后即可恢复全部机器人和设置。
- 导出文件包含凭据，请像保管密码一样保管；不要把它提交到 git 或发到群聊里。

---

## 在 QQ 里怎么用

### 私聊

把机器人加为好友或通过 QQ 开放平台的测试入口进入私聊，直接发送消息即可。回复会以 Markdown 形式发送，长回复会按配置自动分段。

### 群聊

把机器人拉进 QQ 群后，**默认需要 @机器人** 才会触发回复。触发后它会读取当前消息，必要时结合群历史记录回答。

想让机器人回复群里**所有消息（不 @ 也回复）**时，需要同时满足两件事：

1. **在 DSH 设置里关闭**「群聊仅回复 @机器人的消息」（即 `requireMention` 关闭）。
2. **在 QQ 群权限里允许机器人获取全部群消息**。手机 QQ 的入口大致为：打开群 → 群机器人 → 选择该机器人 → 设置 → 找到「机器人可获取的群聊消息范围」→ 选择「获取群内全部消息」（不同 QQ 版本文字可能略有差异；部分能力需要把机器人设为群管理员）。

> 只关闭插件里的 @ 开关还不够：QQ 平台默认只向机器人推送 @ 它的群消息。平台不推送的消息，插件收不到。

### 内置指令

| 指令 | 作用 |
|------|------|
| `/new`（别名 `/reset`、`/clear`） | 开始新会话，清空当前上下文 |
| `/compact` | 压缩会话历史，用摘要替换旧记录 |
| `/unarchive`（别名 `/restore`） | 取消归档当前会话 |
| `/model` | 查看或切换模型 |
| `/preset` | 查看或切换 Agent preset（新会话生效） |
| `/stop` | 中止当前正在生成的回复 |
| `/bot-ping` | 检测延迟 |
| `/bot-version` | 查看版本信息 |
| `/bot-status` | 查看当前会话状态 |
| `/bot-help` | 查看全部指令 |

使用的模型、工具和权限取决于你当前 DSH profile 中的 Agent 与 preset 配置。

---

## 常用设置

在 **QQBot Ultra** 页面下方可以直接修改（保存后生效；部分设置会重载插件并中断进行中的任务）：

| 设置 | 默认值 | 说明 |
|------|--------|------|
| 群聊仅回复 @机器人的消息（`requireMention`） | 开 | 关闭后，平台推送的群消息都会交给机器人处理；另需 QQ 群权限允许获取全部消息 |
| 流式输出（`streaming`） | 开 | 私聊时逐段显示回复 |
| 显示工具调用结果（`showToolResults`） | 关 | 是否把工具执行结果（成功或失败）发到 QQ；关闭时都不发送 |
| 消息处理方式（`messageHandlingMode`） | 排队 `queue` | 「排队」等当前任务结束；「插话」立即补充到当前任务 |
| 服务范围（`access`） | 所有人 | 私聊、群聊、斜杠命令都可设为所有人 / 白名单 / 关闭 |
| 权限隔离（`permissions`） | 启用（名单外用户固定为「普通」） | 按发送者 OpenID 分普通 / 信任 / 管理员三级，按等级允许使用哪些工具与斜杠指令；三级预设与名单可在「安全与权限」主题修改 |
| Agent 工作目录（`cwd`） | `~/.dsh-qqbot/workspace` | 机器人的默认工作目录，支持绝对路径或 `~` 开头 |
| 提供方 / 模型 / Preset | 随 profile | 为当前机器人指定回答使用的 LLM 和 Agent preset |
| 群聊 / 私聊提示词 | 空 | 为当前机器人追加角色设定或额外指令 |
| 视觉理解（`vision`） | 关 | 开启后可选择视觉模型分析 QQ 图片消息 |
| 附件发送（`sendFile`） | 受路径白名单限制 | 可额外添加允许发送文件的目录 |

更多配置项（历史缓冲条数、超时、主动推送、媒体大小等）可参考 `lib/config.js` 与设置页说明。

---

## 权限隔离（v0.12.0）

设置页「安全与权限」主题（原「访问控制与安全」改名并扩展；斜杠命令准入也迁到这里）可以给机器人做**权限隔离**：决定每个发言的人能用哪些工具 / 斜杠指令。

- **三级权限等级（预设可自由修改）**：

| 等级 | 默认能用什么 |
|---|---|
| **普通**（未在名单中的用户） | 联网搜索、全网热榜、B站视频、QQ 音乐卡片、语音合成与语气（`tts_*`）、语音转写、图片识别、QQ 系统表情、使用表情包、长期记忆、Token 用量、发送文件到 QQ、回复消息（引用/@ `qqbot_reply`）、`/stop` |
| **信任** | 普通 + 图片生成/编辑（`image_*`）、视频制作（`video_*`/`make_video`）、论文检索、会话管理命令（`/new` `/compact` `/unarchive`） |
| **管理员** | 全部 21 项（再加表情库管理 `sticker_add/update/remove`、切换模型 `/model`、切换 Agent 预设 `/preset`） |

- **谁能用哪个等级**：`permissions.adminUsers` 里的 OpenID → 管理员；**配对认领的命令白名单（owner）自动视为管理员**；`permissions.trustedUsers` → 信任；其余人固定为普通（原「默认等级」选项自 v0.12.5 起已彻底删除）。群里发 `/bot-me` 可以看自己的 OpenID。
- **被禁止时**：工具/命令不会执行，机器人收到/回复 `⛔ 权限不足：当前等级「普通」不能使用「图片生成/编辑」（需要等级：信任 / 管理员）…`。
- **不受限的情况**：桌面续聊、主动推送、心跳冒泡等非 QQ 回合；`permissions.enabled: false` 时全部放行。DSH 宿主自带工具（文件读写、shell 等）不归本插件管，仍由 DSH preset 决定。
- 设置页还提供「恢复默认预设」按钮；`permissions` 已纳入配置保存校验与多机器人备份。

```yaml
permissions:
  enabled: true
  tiers:                         # 留空则用默认预设；列出后按列出项为准
    normal: [search, rebang, bilibili, music, tts, asr, vision, qqface, sticker_use, memory, token, send_file, cmd_stop]
    trusted: [search, rebang, bilibili, music, tts, asr, vision, qqface, sticker_use, memory, token, send_file, cmd_stop, imagegen, video, paper, cmd_session]
    admin: [search, rebang, bilibili, music, tts, asr, vision, imagegen, video, qqface, sticker_use, sticker_manage, memory, paper, token, send_file, cmd_stop, cmd_session, cmd_model, cmd_preset]
  trustedUsers: []               # 信任等级 QQ OpenID
  adminUsers: []                 # 管理员等级 QQ OpenID
```
﻿
## 可选扩展功能（v0.7.0 新增）

一批可选功能，**默认全部自动加载**（没有总开关，设置页也没有「启用可选工具」这一项），与原有工具并行注册；单个模块失败不影响网关与其它工具。从 v0.7.8 起，设置页不再有单独的「扩展功能 / 扩展模块」分区：所有功能按主题分组（见下表「设置页位置」），每个主题标题都可以折叠 / 展开且默认全部展开。也可以在 `cordis.patch.yml` 里手写 `extras.<模块>.enabled: false` 单独关闭某个模块。

| 工具 | 作用 | 依赖 |
| --- | --- | --- |
| `bing_search` | Bing 搜索：RSS 优先，HTML 回退，带查询词清洗与相关性回退 | 无 |
| `bili_read` / `bili_frames` / `bili_search` / `bili_hot` | 读 B 站视频简介/字幕/弹幕/热评、发送视频画面拼图、搜索与热榜（`bili_frames` 需视觉模型） | 无（画面理解需 `vision`） |
| `video_styles` / `bgm_list` / `video_plan` / `video_preview` / `make_video` / `video_agent` | 把脚本+风格渲染成 MP4，可选配音与 BGM | 可选：`puppeteer-core`、Chrome/Edge、`ffmpeg`、`edge-tts`、`styleRoot`/`bgmRoot` |
| `tts_speak` / `tts_voices` / `tts_tone` | 多引擎语音合成：`edge`（免费）/ `doubao` / `mimo` / `bailian` / `gptsovits` / `openai`，可切引擎/音色/语速/语气，输出 mp3 或 silk，再由 `qqbot_send_file` 发出；`tts_voices` 查音色（edge 实时向微软查询、豆包填 AK/SK 走 OpenAPI、其余官方音色表/本地预设）；`tts_tone` 让智能体随时改语气（18 种情绪）和语速 | `edge-tts`（仅 edge 引擎）；其余引擎按需配 API Key / 本地服务；（silk 时）`ffmpeg` + `silk-wasm` |
| `paper_search` / `paper_read` | 检索开放获取论文并抽取 PDF 正文 | Python 3 + PyMuPDF（`QQBOT_PYTHON` 或 `extras.pythonBin`） |
| `qqmusic_read` | 读 QQ 音乐歌曲信息/歌词/热评 | 无 |
| `rebang_hot` | 今日热榜 / B 站热榜 | 无 |
| `token_usage` | 统计当前会话的 Token 用量 | 无 |

**冷场主动冒泡（heartbeat）** 默认关闭：在 `extras.heartbeat` 写 `enabled: true` 和要冒泡的群 `groupId`（群 OpenID）；插件会按 `quietMinutes` / `cooldownMinutes` / `chance` 等参数在群里安静时唤醒该群会话，模型直接输出 1~2 句就发到群里；输出 `SILENT` 则本轮不说话。群聊记录来自进程内收到的群消息（重启清空），状态文件在 `~/.dsh-qqbot/heartbeat.json`。

常见参数与单个模块开关（各模块开关、`tts` 音色/语速/最大字数、`bing` 搜索市场、`heartbeat` 全部参数）可在设置页按功能主题直接修改并保存：`bing` / `rebang` 在「搜索与资讯」，`bilibili` / `qqmusic` / `video` 在「视频与音乐」，`paper` 在「论文检索」，`tts` 在「语音合成」，`token` 与 `heartbeat` 在「聊天与会话」。设置页主题（可折叠，默认全部展开）：聊天与会话、模型与提示词、图片与文件、提问与审批、斜杠指令、安全与权限、搜索与资讯、视频与音乐、论文检索、表情包与自定义表情、语音合成。v0.12.0 起「访问控制与安全」改名「安全与权限」，并迁入原「斜杠指令」的准入模式与命令白名单，新增三级等级预设矩阵与等级名单。v0.12.1 起「安全与权限」第一行是「机器人权限」圆角胶囊：聊天（绿）/ 工作（蓝，默认）/ 开发者（橙）/ 自定义（灰白），点一下整套切换三档矩阵，手动改矩阵自动切到自定义（对应配置 `permissions.mode`）。v0.12.2 起每台机器人（主机器人 + 额外机器人）的整套设置与权限各自独立保存：新增机器人时复制主机器人当前设置作为初始值，之后互不影响。其余手写项（`outDir`、`pythonBin`、`cacheDir` 等）仍写在 `cordis.patch.yml` 的 `im-qqbot.config.extras`，保存设置时会被保留：

```yaml
- id: im-qqbot
  config:
    extras:
      tts:
        provider: edge                  # edge | doubao | mimo | bailian | gptsovits | openai（v0.10.0 多引擎）
        voice: zh-CN-XiaoyiNeural       # 默认音色（各引擎默认值见设置页「语音合成」）
        speed: 1                        # 语速倍率 0.5–2.0（1 正常）；edge 映射 --rate，百炼用 ffmpeg atempo
        tone: neutral                   # 默认语气（v0.11.0）：neutral/happy/excited/gentle/sweet/angry/sad/serious/calm/whisper/shy/surprised/playful/comforting/cold/tired/crying/bored；智能体可用 tts_tone 临时改
        pitch: '+12Hz'                  # 仅 edge 引擎使用
        format: mp3                     # silk=尝试产出 QQ 语音条格式（需 ffmpeg + silk-wasm，失败自动回退 mp3）
        # 豆包语音（火山引擎）：API Key 必填；AccessKey/SecretKey 可选（仅用于向服务器查询音色列表）
        doubaoKey: ''                   # 也可用 yaml 手写；设置页里为密码框
        doubaoModel: doubao-seed-tts-3.0
        doubaoAccessKey: ''
        doubaoSecretKey: ''
        # 小米 MiMo（OpenAI 兼容 /v1/chat/completions）
        mimoKey: ''
        mimoModel: mimo-v2.5-tts
        # 阿里云百炼（DashScope）：默认 qwen3-tts-flash；用 cosyvoice-*/qwen-audio-* 时把 bailianBaseUrl 填成工作空间地址
        bailianKey: ''
        bailianModel: qwen3-tts-flash
        bailianBaseUrl: ''
        # 本地 GPT-SoVITS（api_v2，POST {gptUrl}/tts）
        gptUrl: 'http://127.0.0.1:9880'
        gptRefAudio: ''                 # 参考音频路径（默认音色）
        gptPromptText: ''               # 参考音频对应的文字
        gptPromptLang: zh
        gptTextLang: zh
        gptVoices: ''                   # 多音色预设：每行 音色名|参考音频路径|参考文本|语言
        # OpenAI 兼容 /v1/audio/speech（本地或自建）
        openaiUrl: 'http://127.0.0.1:8000/v1'
        openaiKey: ''
        openaiModel: tts-1
        openaiVoices: ''
      paper:
        pythonBin: python
      video:
        chromePath: 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
      heartbeat:
        enabled: false
        groupId: ''
        chance: 0.35
```

说明：

- 第三方脚本（`edge-tts`、`ffmpeg`、`puppeteer-core`、PyMuPDF）**未随包安装**；缺失时对应工具会返回可读错误，其它工具不受影响。`CHROME_PATH`、`FFMPEG_BIN`、`QQBOT_PYTHON`、`EDGE_TTS_BIN` 环境变量也可用。

---

## v0.8.0 新增扩展：表情包 / 图片生成 / 语音转写 / 长期记忆 / QQ 表情

5 个新模块与旧模块同样的注册方式（`extras.<模块>.enabled: false` 可单独关闭），默认开启。配置全部写在 `cordis.patch.yml` 的 `im-qqbot.config.extras` 下；绝大多数项都能在设置页对应主题里直接调，「表情包与自定义表情」主题里还可以直接上传自定义表情包并查看宫格+标签（v0.9.5）：

```yaml
- id: im-qqbot
  config:
    extras:
      qqface:
        enabled: true
        outDir: '~/.dsh-qqbot/workspace/downloads/qqface'   # 发送时懒拷贝到该目录（必须在 qqbot_send_file 白名单内；缺省 <agent cwd>/downloads/qqface）
        allowNative: false              # <emoji:id> 原生内嵌格式在群聊/私聊实测不解析（只显示普通文字），默认停用；仅频道调试可设 true
      sticker:
        enabled: true
        dir: '~/.dsh-qqbot/stickers'   # 表情包库目录（index.json + 图片本体，文件名为 s<id>_<语义名>.<ext>）
        convertToGif: false             # true=入库时静态图自动转 GIF（也可单个传 convert_to_gif:true）
        autoLabel: true                 # 首次上传缺名称/情绪/场景时自动看图命名打标签
        labelProvider: 'pi-ai'          # v0.13.0：表情包管理模型（独立于 vision 视觉理解模型）
        labelModel: 'qwen-vl-max'       # 需支持图片输入；留空则跳过自动命名
      imagegen:
        enabled: true
        provider: auto                  # auto | openai | pollinations（auto：配了 baseUrl+apiKey 用 openai，否则用免 Key 的 pollinations）
        baseUrl: 'https://api.siliconflow.cn/v1'   # 或火山方舟 https://ark.cn-beijing.volces.com/api/v3
        apiKey: ''                      # 也可用环境变量 QQ_IMAGE_API_KEY
        model: 'Kwai-Kolors/Kolors'     # 文生图模型
        editModel: ''                   # 图生图模型，缺省同 model
        size: '1024x1024'
        outDir: '~/.dsh-qqbot/workspace/downloads/images'
      asr:
        enabled: true
        baseUrl: 'https://api.siliconflow.cn/v1'   # OpenAI 兼容 /audio/transcriptions
        apiKey: ''                      # 也可用环境变量 QQ_ASR_API_KEY
        model: 'FunAudioLLM/SenseVoiceSmall'
        ffmpegPath: 'ffmpeg'            # 也可用 FFMPEG_BIN
      memory:
        enabled: true
        dir: '~/.dsh-qqbot/memory'
        maxItems: 2000
      tts:
        format: mp3                     # silk=尝试产出 QQ 语音条格式（需 ffmpeg + npm i silk-wasm，失败自动回退 mp3）
```

| 工具 | 作用 | 依赖 |
| --- | --- | --- |
| `reminder_add` / `reminder_list` / `reminder_remove`（v0.15.0） | **定时提醒**：`reminder_add({ text, delay_seconds? | at?, repeat?: "none" | "daily" | "weekly" })` 让机器人在指定时间（或 N 秒后）回到当前会话发一条提醒；`reminder_list` 查看本会话未到期提醒；`reminder_remove({ id })` 取消。失败自动 1 分钟后重试，持久化在 `~/.dsh-qqbot/reminders/`。需权限「定时提醒」`reminder`（普通/信任/管理员默认可用） | 有（`extras.reminder.enabled` 默认开；`dir`、`tickMs` 可调） |
| `qqbot_reply`（v0.14.0） | **逐条回复 + 引用指定消息 + @ 指定人**：群里多人/多条消息需要分别回复时，对每个人各调用一次 `qqbot_reply({ to: "对方昵称或openid", text: "回复内容" })`——每次单独发一条消息，正文开头自动 `@对方`（`<@!openid>`）并引用对方那条消息（`message_reference`）；也可以 `message_id` 精确引用某条历史消息；`quote/mention` 可单条关闭。普通回复（不调工具）在群聊里也会自动 @ 触发者 + 引用触发消息（`config.reply.quote/mention` 可关）。若同一轮已用工具发过相同文本，assistant 正文不会重复发送 | 无；需权限「回复消息（引用/@）」归在普通/信任/管理员默认 |
| `sticker_tree` / `sticker_add` / `sticker_search` / `sticker_pick` / `sticker_list` / `sticker_update` / `sticker_remove` | 自定义表情包库：QQ 里把图片/表情包发给机器人说「存成表情包」即可入库；首次上传缺名称/情绪/场景时由独立的「表情包管理模型」（`extras.sticker.labelProvider/labelModel`，不依赖 `vision`）看图自动生成「画面内容（适用场合 / 表达心情）」并写进入库文件名（`s<id>_<语义名>.<ext>`）；GIF/BMP 会先转 PNG 首帧再送模型；勾选或传 `convert_to_gif` 时静态图转 GIF；**相似度去重**：入库前与原图/入库文件哈希（100%）及 dHash+aHash 感知相似度比对，>80% 先不入库、由机器人询问是否保留，确认后带 `force:true` 才存；**v0.13.1 标签文件夹文件树**：`groupFolders` 默认开启，图片按「情绪→场合→首关键词→未分类」归入 `库目录/<标签>/<图片>`，AI 先用 `sticker_tree()` 看标签文件夹、再用 `sticker_tree({ folder })` / `sticker_search({ folder })` / `sticker_pick({ folder })` 进文件夹挑图；设置页顶部显示标签文件夹筛选条，卡片显示 `📁 标签/` 与识别标签 | 无（GIF 转换 / 感知相似度需 Python + Pillow，缺 Pillow 时仍做内容哈希精确去重） |
| `qqface_list` / `qqface_send` | QQ 系统表情库：随插件打包 QFace QQNT 离线档案 **546 个 QQ 原生表情**（经典小黄脸 293、Lottie 动画 155、Unicode 符号 68、活动限定 21、互动 9），其中 **404 个带静态 PNG 原图**（约 9 MB），并按名称映射官方机器人《Emoji 列表》116 个系统表情 ID。**v0.9.4：546 条全部打完标签**——404 条有图的逐张看图审核、142 条无图的按官方名称/语义审核，每条带 `emotion`（情绪）+ `scene`（适用场合）+ `tags`（平均 7.3 个关键词，含同义/口语说法），`qqface_list` 按名称 / QQ代码 / `/代码` / 情绪 / 场景 / 标签检索（如 无语、被夸、求安慰、上班摸鱼、端午、过年、晚安），返回里直接显示「情绪 / 场景 / 标签」；`qqface_send` 返回懒拷贝到 `downloads/qqface` 的图片绝对路径，再调 `qqbot_send_file` 发出表情图（`<emoji:id>` 原生内嵌在群聊/私聊实测只显示普通文字，原生模式默认停用，仅 `extras.qqface.allowNative=true` 时供频道调试）；资源暂缺的 142 个退回近似 Unicode emoji | 无（数据随包，无需联网） |
| `image_gen` / `image_edit` / `image_add_text` / `image_to_gif` | 文生图、图生图/改图、给图加字做表情包、静态图转 GIF | `image_gen` 无 Key 走 Pollinations；`image_edit` 需 OpenAI 兼容接口；后两个需 Python + Pillow |
| `voice_transcribe` | 语音转文字：`.silk` 用 `silk-wasm` 解码，`.amr/.mp3/.wav/...` 用 ffmpeg 转码，再调 `/audio/transcriptions` | `ffmpeg`、可选 `silk-wasm`、ASR `baseUrl/apiKey` |
| `memory_save` / `memory_search` / `memory_profile` / `memory_list` / `memory_forget` | 长期记忆：用户画像、偏好、事件、群梗，本地 JSON，关键词+重要度+时间衰减检索 | 无 |
| `tts_speak` / `tts_voices` / `tts_tone` | v0.11.0：多引擎语音合成 + 语气/语速工具。`tts_tone({ tone: "温柔", speed: 0.9 })` 改变语气（18 种：中性/开心/激动/温柔/撒娇/生气/悲伤/严肃/平静/耳语/害羞/惊讶/活泼/安慰/冷漠/疲惫/哭腔/无聊，认中文别名）与语速，对之后的 `tts_speak` 持续生效，`reset:true` 恢复，`tone:"list"` 查看说明；`tts_speak` 可单次传 `tone`/`speed` 覆盖。各引擎落地：Edge 音高+语速+音量近似；豆包 `voice_settings.instructions/pitch/volume`；MiMo 写入自然语言指令；百炼 `input.instruction(s)`（`qwen3-tts-flash` 不支持会如实注明）；GPT-SoVITS 语速近似；OpenAI 兼容 `instructions`（被拒自动去掉重试）。 | 同 v0.10.0 |

使用建议（写进群聊/私聊提示词即可让模型养成习惯）：

- **自定义表情包（v0.9.4）**：用户在聊天里发来图片/表情包 → 直接把路径传给 ``sticker_add({ path })``。名字/情绪/场景可以省略：插件会调「表情包管理模型」（v0.13.0 起在设置页「表情包与自定义表情」里单独设置 `labelProvider/labelModel`，不再借用「图片与文件」的视觉理解模型；旁边有「测试识别」按钮可验证）看图生成「画面内容（适用场合 / 表达心情）」并写进入库文件名（`s1a2b3c4_猫猫无语-被怼到没话说.gif`）。如果库里已有相似度 >80% 的表情，`sticker_add` 会先返回相似候选并让你**询问用户是否保留**：用户说保留 → 再调 ``sticker_add({ ..., force: true })``；说不保留 → 跳过或 ``sticker_update`` 把新标签补给旧表情。设置页「表情包与自定义表情」里有「上传静态图片时自动转成 GIF」勾选框（`extras.sticker.convertToGif`）。
- **QQ 系统表情**：想用 QQ 原生小黄脸/动画表情时 ``qqface_list({ query: "无语" })`` 挑一个 → ``qqface_send({ name: "白眼" })`` 拿图片路径 → ``qqbot_send_file({ file_path })`` 发出（和表情包同一套发送方式，聊天里显示 QQ 原生表情图）。v0.9.4 起 546 条表情都带情绪/场景/标签，可以直接用「被夸 / 求安慰 / 上班摸鱼 / 端午 / 过年 / 晚安」这类口语说法搜。
- **QQ 原生表情（v0.9.2 尝试，v0.9.3 实测结论）**：`<emoji:id>` 内嵌格式只在官方频道消息生效，真机群聊/私聊测试时对方只看到普通文字（如 `<emoji:4>`）。因此原生模式已默认停用：即使传 `mode:"native"` 也会自动回退图片模式并提示，不会再把字面 tag 发到聊天里；只有手写 `extras.qqface.allowNative: true`（仅频道场景调试）才会真的发原生文本消息。日常发 QQ 表情请用默认图片模式。
- **图片生成**：``image_gen({ prompt })`` → 用返回的路径调 ``qqbot_send_file``；做表情包用 ``image_add_text({ image_path, text })``。
- **语音（v0.11.0 多引擎 + 语气/语速）**：智能体可按聊天气氛先用 ``tts_tone({ tone: "温柔", speed: 0.9 })`` 改语气和语速（对后续 ``tts_speak`` 持续生效，``tts_tone({ reset: true })`` 恢复，``tts_tone({ tone: "list" })`` 看全部语气）；发语音 ``tts_speak({ text, voice, provider, speed, tone })`` → ``qqbot_send_file``（单次传 ``tone``/``speed`` 只影响这一条）。`provider` 可选 `edge`（默认免费）/ `doubao` / `mimo` / `bailian` / `gptsovits` / `openai`，单次调用可临时切引擎；不知道音色就先 ``tts_voices({ provider: "edge", query: "粤语" })``，或 ``tts_voices({ provider: "list" })`` 看哪些引擎已配好。设置页「语音合成」可切引擎、查音色下拉、**试听当前音色**、调语速倍率（0.5–2.0）。听语音 ``voice_transcribe({ file_path })``（入站语音没有平台 ASR 文本时，消息里会带本地 `Voice file:` 路径）。
- **记忆**：聊到名字、生日、喜好、约定、群梗时 ``memory_save``；回答前 ``memory_search`` / ``memory_profile``。

---

## 安全与数据

- 额外机器人的凭据保存在当前 profile 目录的 `qqbot-bots.json` 中，写入权限为 `0600`（仅当前用户可读写）。**该文件包含明文 AppSecret，请勿分享或提交到公开仓库。**
- 主机器人的凭据保存在你的 DSH profile 配置中。
- 本 GitHub 仓库是发布产物，**不含任何真实 AppID / AppSecret、`qqbot-bots.json` 或聊天记录**。
- 公开仓库里的 `cordis.patch.yml` 只是 bundle 模板，凭据字段使用环境变量占位符，真实凭据由你自己的 profile / 环境提供。
- 需要迁移或备份时，可直接使用管理弹窗的 **导出备份 / 导入备份**。导出的备份文件包含主机器人和额外机器人的 AppSecret，请妥善保管，不要上传或分享。
- `install.sh` 默认安装 `dsh-qqbot-ultra`；也可以直接通过 DSH 插件列表或 `dsh plugin add dsh-qqbot-ultra` 安装。

---

## 仓库说明

- 本仓库是**编译后的可运行发行版**（`lib/` 下的 JavaScript + 类型声明、客户端界面代码、资源和 locale），不包含上游 TypeScript `src/` 源工程与构建脚本。
- 当前发布版本 `0.7.8`（基于上游 `0.5.6`），`CHANGELOG.md` 记录本发行版的变更并保留上游历史。
- DSH 0.4 提示：插件在 `apply` 时 `tools` / `llm` / `attachments` 服务尚未激活，扩展功能须通过 `ctx.inject([...], scopedCtx => …)` 注册；v0.7.1 已修复，若工具列表里看不到 `qqbot_send_file`、`qqbot_describe_image` 或 extras 工具，请确认版本不低于 0.7.1。
- 上游项目：<https://github.com/tencent-connect/dsh-qqbot>
- 上游 npm 包：`@tencent-connect/dsh-qqbot`

### 常见问题

**Q：为什么添加了新机器人，但页面上还是显示原来的？**
A：添加成功后点「完成」，在列表里点击新机器人旁边的「选择」即可切换为当前配置对象；所有机器人同时在线，不需要退出原来的机器人。

**Q：为什么我在设置里关掉了「仅回复 @」，群里普通消息还是不理？**
A：QQ 平台默认只推送 @ 机器人的群消息。还需要群管理员在 QQ 群设置里把该机器人的「可获取的群聊消息范围」设为「获取群内全部消息」。

**Q：之前的聊天记录/会话还在吗？**
A：会话按 `qqbot:<AppID>:<场景>:<对象>` 隔离保存。同一 AppID 升级后仍可沿用已有会话；不同的新增机器人拥有各自独立的会话。

**Q：可以同时用两个 QQ 号分别登录不同机器人吗？**
A：可以。每个 AppID 都是完全独立的机器人身份，会各自收到自己所在群和私聊的消息。

---

## License

[MIT](./LICENSE)

本项目基于 [tencent-connect/dsh-qqbot](https://github.com/tencent-connect/dsh-qqbot) 修改，原项目及其贡献者保留相应版权与许可。
