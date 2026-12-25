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
| Agent 工作目录（`cwd`） | `~/.dsh-qqbot/workspace` | 机器人的默认工作目录，支持绝对路径或 `~` 开头 |
| 提供方 / 模型 / Preset | 随 profile | 为当前机器人指定回答使用的 LLM 和 Agent preset |
| 群聊 / 私聊提示词 | 空 | 为当前机器人追加角色设定或额外指令 |
| 视觉理解（`vision`） | 关 | 开启后可选择视觉模型分析 QQ 图片消息 |
| 附件发送（`sendFile`） | 受路径白名单限制 | 可额外添加允许发送文件的目录 |

更多配置项（历史缓冲条数、超时、主动推送、媒体大小等）可参考 `lib/config.js` 与设置页说明。
﻿
## 可选扩展功能（v0.7.0 新增）

一批可选功能，**默认开启**，与原有工具并行注册；单个模块失败不影响网关与其它工具。从 v0.7.8 起，设置页不再有单独的「扩展功能 / 扩展模块」分区：所有功能按主题分组（见下表「设置页位置」），每个主题标题都可以折叠 / 展开且默认全部展开。也可以在 `cordis.patch.yml` 里手写 `im-qqbot.config.extras.enabled: false` 或 `extras.<模块>.enabled: false` 单独关闭某个模块。

| 工具 | 作用 | 依赖 |
| --- | --- | --- |
| `bing_search` | Bing 搜索：RSS 优先，HTML 回退，带查询词清洗与相关性回退 | 无 |
| `bili_read` / `bili_frames` / `bili_search` / `bili_hot` | 读 B 站视频简介/字幕/弹幕/热评、发送视频画面拼图、搜索与热榜（`bili_frames` 需视觉模型） | 无（画面理解需 `vision`） |
| `video_styles` / `bgm_list` / `video_plan` / `video_preview` / `make_video` / `video_agent` | 把脚本+风格渲染成 MP4，可选配音与 BGM | 可选：`puppeteer-core`、Chrome/Edge、`ffmpeg`、`edge-tts`、`styleRoot`/`bgmRoot` |
| `tts_speak` | Edge 神经语音合成 mp3，再用 `qqbot_send_file` 发出 | `edge-tts`（`EDGE_TTS_BIN` 可指定） |
| `paper_search` / `paper_read` | 检索开放获取论文并抽取 PDF 正文 | Python 3 + PyMuPDF（`QQBOT_PYTHON` 或 `extras.pythonBin`） |
| `qqmusic_read` | 读 QQ 音乐歌曲信息/歌词/热评 | 无 |
| `rebang_hot` | 今日热榜 / B 站热榜 | 无 |
| `token_usage` | 统计当前会话的 Token 用量 | 无 |

**冷场主动冒泡（heartbeat）** 默认关闭：在 `extras.heartbeat` 写 `enabled: true` 和要冒泡的群 `groupId`（群 OpenID）；插件会按 `quietMinutes` / `cooldownMinutes` / `chance` 等参数在群里安静时唤醒该群会话，模型直接输出 1~2 句就发到群里；输出 `SILENT` 则本轮不说话。群聊记录来自进程内收到的群消息（重启清空），状态文件在 `~/.dsh-qqbot/heartbeat.json`。

常见开关与参数（总开关、各模块开关、`tts` 音色/语速/最大字数、`bing` 搜索市场、`heartbeat` 全部参数）可在设置页按功能主题直接修改并保存：总开关在「访问控制与安全」主题，`bing` / `rebang` 在「搜索与资讯」，`bilibili` / `qqmusic` / `video` 在「视频与音乐」，`paper` 在「论文检索」，`tts` 在「语音合成」，`token` 与 `heartbeat` 在「聊天与会话」。设置页共有 11 个可折叠主题（接入与绑定、聊天与会话、模型与提示词、图片与文件、提问与审批、斜杠指令、访问控制与安全、搜索与资讯、视频与音乐、论文检索、语音合成），默认全部展开。其余手写项（`outDir`、`pythonBin`、`cacheDir` 等）仍写在 `cordis.patch.yml` 的 `im-qqbot.config.extras`，保存设置时会被保留：

```yaml
- id: im-qqbot
  config:
    extras:
      enabled: true            # 总开关
      tts:
        voice: zh-CN-XiaoyiNeural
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
