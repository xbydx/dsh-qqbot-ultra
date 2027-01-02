<div align="center">

<img width="120" src="https://img.shields.io/badge/🤖-QQBot_Ultra-2b6cff?style=for-the-badge" alt="QQBot Ultra" />

# QQBot Ultra

**DeepSeek Harness（DSH）的多机器人 QQ 插件，基于 [@tencent-connect/dsh-qqbot](https://github.com/tencent-connect/dsh-qqbot) 0.5.6 深度增强。**

**当前版本：v0.57.0** · 统一模型库 · 多机器人严格隔离 · 22 项精细权限 · 多引擎 TTS · 表情包语义库 · 定时提醒与订阅 · 诊断与自动修复 · 知识库 RAG 与文件管理面板 / 网盘接入 / 顶部用户管理五角色 / 斜杠指令拖拽授权 / 每日简报 / 定时 AI 任务 / 语音对话模式 / 办公文件工具箱

[![npm version](https://img.shields.io/npm/v/dsh-qqbot-ultra)](https://www.npmjs.com/package/dsh-qqbot-ultra)
[![License](https://img.shields.io/badge/license-MIT-green)](./LICENSE)
[![GitHub](https://img.shields.io/badge/GitHub-xbydx%2Fdsh-qqbot--ultra-181717)](https://github.com/xbydx/dsh-qqbot-ultra)

[English](./README_EN.md) | 简体中文

</div>

---

## 目录

- [这是什么](#这是什么)
- [功能总览](#功能总览)
- [安装与首次使用](#安装与首次使用)
- [多机器人管理](#多机器人管理)
- [在 QQ 里怎么用](#在-qq-里怎么用)
- [设置页 25 个栏目](#设置页-25-个栏目)
- [权限体系](#权限体系)
- [功能详解与用法](#功能详解与用法)
- [全部工具速查表](#全部工具速查表)
- [配置与数据目录](#配置与数据目录)
- [常见问题 FAQ](#常见问题-faq)
- [测试、开发与版本](#测试开发与版本)

---

## 这是什么

**QQBot Ultra** 把 DeepSeek Harness 接入 QQ 私聊与群聊。它基于腾讯官方 `@tencent-connect/dsh-qqbot` 0.5.6 扩展而来，不是腾讯官方发布版本；上游版权与 MIT 许可归原项目所有。

与上游相比，QQBot Ultra 除了「能聊天」，还重点补齐了这些能力：

- **多个 QQ 机器人同时在线**，每台机器人有独立的连接、配置、权限、数据与记忆，严格隔离、互不串用。
- **完整的权限体系**：22 个权限点 × 普通/信任/管理员三级 × 聊天/工作/开发者/自定义四档快捷预设。
- **丰富的扩展能力**：联网搜索、热榜、B 站、QQ 音乐、论文、图片生成/编辑、代码动画视频、多引擎 TTS 语音、ASR 转写、QQ 系统表情、自定义表情包语义库、长期记忆、定时提醒、定时订阅、投票/菜单互动、冷场主动冒泡。
- **更自然的群聊体验**：逐条引用 + @、长回复分页、分条发送拟人节奏、多机器人同群防抢话、群聊摘要、群/用户级人设、限流防刷、敏感词、高危操作确认、审计日志、失败重试队列。
- **可运维**：运行诊断、诊断与自动修复、详细诊断报告导出、完整备份与一键恢复、独立模型路由。

---

## 功能总览

| 模块 | 能力 |
|------|------|
| 多机器人 | 多台机器人同时在线；顶部切换；每台独立配置、权限、凭据、数据目录；额外机器人工具名自动加 `_<appId>` 后缀防冲突；完整备份导出/导入 |
| 聊天与回复 | 私聊 / 群聊、流式输出、排队 / 插话、引用原消息、群聊 @、逐条回复 `qqbot_reply`、长回复分页、分条发送 + 拟人停顿、`/stop` 中止 |
| 存储与网盘 | 统一归入「实用增强与远控 → 存储与缓存清理中心」：WebDAV / 同步目录 / rclone / 中国移动云盘 / 夸克网盘官方 Skill 授权，支持浏览、下载到本地（保存到机器人知识库目录 `drive-downloads`）、发送到 QQ 与导入 AI 知识库 |
| 模型与提示词 | Agent 预设与工作目录、群聊 / 私聊补充提示词（主对话模型继承 DSH 默认）；每机器人独立 |
| 群聊与增强 | 群内发言策略（常规/仅 @/概率抢答/主机器人优先/禁言群）、群聊摘要、人设与称呼、自动压缩、失败重试队列 |
| 安全与权限 | 四档权限胶囊、22 项权限矩阵、三级名单、私聊/群聊/命令三套准入（所有人/白名单/关闭）、配对码、黑名单、限流、敏感词、高危确认、审计日志 |
| 搜索与资讯 | `bing_search` 联网搜索、`rebang_hot` 全网 / B 站热榜 |
| B 站与音乐 | `bili_read` 读简介/字幕/弹幕/热评、`bili_frames` 抽帧、`bili_search`、`bili_hot`；`qqmusic_read` 解析 QQ 音乐卡片与歌词 |
| 视频制作 | `video_styles`、`bgm_list`、`video_plan`、`video_preview`、`make_video`、`video_agent` 代码动画视频全流程 |
| 图片与视觉 | 视觉理解（可配独立视觉模型）、`qqbot_describe_image`、`image_gen` / `image_edit` / `image_add_text` / `image_to_gif`、`qqbot_send_file` 文件发送与路径白名单、附件自动投递 |
| 表情 | 自定义表情包库（语义检索、标签文件夹文件树、相似去重、静态图转 GIF、自动裁边压缩、独立表情包管理模型）；QQ 原生系统表情库 546 条（图片模式）；第 7 栏「表情包与创作 → 表情包」分四栏：自定义表情包 / QQ 原生表情包（546 条，按类型与中文名搜索）/ emoji（1468 条、8 大类中文名）/ 颜文字（490 条、18 类） |
| 语音 | 6 引擎 TTS（Edge / 豆包 / MiMo / 百炼 / GPT-SoVITS / OpenAI 兼容）、18 种语气、语速 0.5–2、查询音色/试听、自动回退、结果缓存、长文分段、按会话音色偏好、自动语音回复；`voice_transcribe` 语音转写 |
| 记忆 | 长期记忆保存 / 搜索 / 画像 / 列表 / 遗忘；默认按群/按用户隔离；设置页可视化编辑 |
| 提醒与订阅 | `reminder_add/list/remove` 定时提醒（可重复）；`subscribe_add/list/remove` 天气 / RSS / GitHub Release / 新闻订阅；设置页任务面板可暂停、恢复、删除 |
| 互动 | `qqbot_poll` 按钮投票（实时票数、可改票）、`qqbot_menu` 按钮菜单、`qqbot_persona` 群/用户称呼覆盖、冷场主动冒泡 |
| 论文 | `paper_search` 检索开放获取论文、`paper_read` 读取摘要并抽取 PDF 正文 |
| 运维 | 运行诊断；诊断与修复（5 大项 33 小项勾选、进度与序号、先诊断后自动修复、修复模型、导出详细报告）；诊断包导出；审计日志；Token 用量 `token_usage` |
| 知识库与网页 | 本地 RAG 知识库（按机器人隔离，txt/md/csv/json/html/docx/pptx/xlsx/pdf/网页 URL 入库、分段检索附来源）；AI 知识库文件管理面板（路径/文件列表/上传/删除/自动解析/AI 分类）；网盘接入统一归入「实用增强与远控 → 存储与缓存清理中心」（WebDAV / 同步目录 / rclone / 中国移动云盘 / 夸克网盘官方 Skill 授权，可下载到本地或导入到知识库指定文件夹）；网页正文阅读与摘要；稍后读列表 |
| 效率与自动化 | 待办任务板（截止时间/负责人/优先级/报告）；每日简报（天气 + 待办 + 今日提醒 + 关键词新闻，可模型润色）；自定义 Cron 定时 AI 任务；群聊智能纪要与 Markdown 导出 |
| 创作与办公 | 表情包生成工坊（生图/加字/转 GIF/入库一键完成）；音视频转写与摘要（章节时间点 + Markdown/txt）；办公文件工具箱（Word/Excel/PPT/Markdown/CSV/HTML/TXT 生成、PDF 合并拆分提取压缩 OCR、图片批量转换压缩） |
| 语音对话与翻译 | 语音对话模式（QQ 语音自动 ASR 转写 → 模型口语化短答 → TTS 自动语音回复）；翻译工具与每会话自动翻译/双语群聊 |
| 用量与费用 | 按日/模型统计 Token 与估算费用、设置页用量图表、每日/每月预算超支告警 |

---

## 安装与首次使用

### 环境要求

- DeepSeek Harness **0.2.0-rc.2 或更高版本**（当前版本在 DSH Desktop 0.3.0-rc.4 上验证）。
- Node.js ≥ 20.3.0（DSH 自带运行时即可）。
- 可选本机依赖（用到对应功能再装）：Python 3 + Pillow（表情包去重/转 GIF/自动整理）、ffmpeg（视频制作、TTS 转码）、PyMuPDF（论文 PDF 解析）、Chrome / Edge（视频预览与渲染）、`silk-wasm`（TTS 输出 QQ 语音条）。

### 安装方式

**方式一：DSH 桌面端（推荐）**

打开 DSH 左侧栏 **插件** / 插件市场，从 npm 添加并安装：

```text
dsh-qqbot-ultra
```

安装完成后侧边栏会出现 **QQBot Ultra** 入口。若此前装过 `@tencent-connect/dsh-qqbot` 或旧名 `qqbot-ultra`，请先停用旧插件，避免占用同一个 `im-qqbot` 标识。

**方式二：命令行安装到 profile**

```bash
npx @deepseek-ai/dsh plugin --profile <你的profile名> add dsh-qqbot-ultra
npx @deepseek-ai/dsh --profile <你的profile名>
```

**方式三：从 GitHub 安装**

在 DSH 插件管理中选择从 Git / GitHub 地址安装：

```text
https://github.com/xbydx/dsh-qqbot-ultra.git
```

### 首次绑定

1. 点击左侧栏 **QQBot Ultra**，进入机器人面板。
2. 首次没有凭据时，按页面提示用手机 QQ 扫码绑定；或点击「更换凭据」填主机器人的 **AppID / AppSecret**；也支持环境变量 `QQBOT_APPID`、`QQBOT_SECRET`。
3. 绑定成功显示「已绑定 · 在线」。
4. 配置完任意设置后点击底部 **保存**。首次部署或升级后，请**彻底退出 DeepSeek Harness（托盘右键退出）再重开**，确保宿主加载的是新版插件代码。
5. 如果设置页顶部出现黄色提示「设置页与宿主插件版本不一致」，说明宿主仍在跑旧代码，同样需要彻底重启 DSH。

> 当前已发布的 npm 版本与 GitHub `main` 版本一致：**v0.20.0**。

---

## 多机器人管理

点击页面顶部机器人名称旁的 **切换机器人** 打开管理弹窗：

| 操作 | 说明 |
|------|------|
| 添加机器人 | 填写名称、AppID、AppSecret，点「添加并连接」；新机器人立即上线并出现在列表。每个额外机器人都需要 QQ 开放平台里独立创建的机器人应用。同一 AppID 不能重复添加。 |
| 切换 / 选择 | 点某台机器人旁的「选择」，下方 16 个设置主题立即切换为该机器人的配置；其他机器人保持在线，不会掉线。 |
| 重命名 | 主机器人与额外机器人都可改显示名称。 |
| 删除 | 额外机器人可删除并断开；主机器人不可删除，只能更换凭据或解绑。 |
| 导出备份 | 生成 `qqbot-ultra-backup-*.json`，包含全部机器人凭据、当前选中项与每台机器人的完整设置。 |
| 导入备份 | 选择备份文件并确认后覆盖恢复全部机器人与设置；白名单校验非法文件会被拒绝。 |

### 隔离规则

- **配置隔离**：每台机器人的服务范围、模型、提示词、权限、扩展功能、语音、表情包、记忆、提醒、订阅等完整配置独立保存。新添加的额外机器人会复制主机器人当前设置作为初始模板，之后彻底独立修改。
- **数据隔离**：每台机器人的运行数据存放在独立目录 `~/.dsh-qqbot/bots/<appId>/` 下（`stickers/`、`memory/`、`reminders/`、`subscriptions/`、`tts/`、`heartbeat/`、`retry/`、`audit/`、`repair/`、`persona/` 等）。
- **工具隔离**：主机器人的工具保持原工具名（如 `sticker_pick`）；额外机器人的工具自动加 `_<appId>` 后缀（如 `sticker_pick_1024abcd`），并在运行时校验「哪台机器人的回合只能调用哪台机器人的工具」，防止串用。
- **凭据隔离**：额外机器人凭据保存在 profile 目录的 `qqbot-bots.json`（权限 0600）；主机器人凭据保存在 profile 配置中。
- **设置页路由隔离**：预览、查询音色、测试识别、诊断修复等 RPC 都按当前 `appId` 路由，不落到其他机器人。

> **备份文件包含明文 AppSecret，只保存在可信本机，不要提交到 git、上传网盘或发到群聊。**

---

## 在 QQ 里怎么用

### 私聊与群聊

- 私聊直接发消息即可，回复按 Markdown 发送。
- 群聊默认需要 @ 机器人；可在「聊天与回复」关闭「群聊仅回复 @」，但 QQ 平台默认只推送 @ 机器人的群消息。要让机器人收到群里全部消息，还需要群主在手机 QQ 的群机器人设置里把「机器人可获取的群聊消息范围」设为获取全部消息。
- 每个私聊用户 / 群聊有独立会话上下文。
- 图片、语音消息会按配置进入视觉理解或语音转写流程。
- 回复时默认**引用原消息**并在群聊开头 **@ 触发者**；当群里有多人、多条消息时，模型可用 `qqbot_reply` 逐条回复不同的人（每条单独引用 + @）。

### 斜杠指令

直接在对话中发送：

| 指令 | 别名 | 作用 |
|------|------|------|
| `/new` | `/reset`、`/clear` | 开启新会话 |
| `/compact` | — | 原地压缩当前会话历史 |
| `/unarchive` | `/restore` | 取消当前会话的归档 |
| `/find 关键词` | `/search 关键词` | 搜索当前会话历史 |
| `/model [名称]` | — | 查看或切换当前会话模型 |
| `/preset [id]` | — | 查看或切换 Agent 预设（`/preset reset` 恢复默认） |
| `/stop` | — | 中止当前正在生成的回复 |
| `/bot-ping` | — | 测试 DSH 与 QQ 连接延迟 |
| `/bot-version` | — | 查看插件与运行环境版本 |
| `/bot-status` | — | 查看当前会话状态（模型、Preset 等） |
| `/bot-me` | — | 查看自己的 QQ OpenID（填权限名单用） |
| `/bot-help` | — | 分组查看全部指令 |

指令同样受准入控制和权限等级约束，详见 [权限体系](#权限体系)。

### 在 QQ 里直接说人话就能触发

| 你说的话 | 机器人会用的能力 |
|----------|------------------|
| 「帮我搜一下今天的新闻」 | `bing_search` 联网搜索 |
| 「看看今天热榜」 | `rebang_hot` |
| 「总结这个 B 站视频」+ 链接 | `bili_read` / `bili_frames` |
| 「帮我查这篇论文」 | `paper_search` / `paper_read` |
| 「画一张猫猫图 / 给这张图加字 / 把这张图转成 GIF」 | `image_gen` / `image_edit` / `image_add_text` / `image_to_gif` |
| 「把这个存成表情包」+ 图片 | `sticker_save_image` / `sticker_add` |
| 「配个表情包」 | `sticker_suggest` / `sticker_pick` |
| 「用温柔的语气读一下这段话」 | `tts_speak` / `tts_tone` |
| 「以后在这个群就用这个音色」 | `tts_profile` |
| 「记住我不吃香菜」 | `memory_save` |
| 「十分钟后提醒我关火」「每天早上 8 点提醒我吃药」 | `reminder_add`（`delay_seconds` / `at`，`repeat` 可设 `daily` / `weekly`） |
| 「每天早上 8 点给我播报连云港天气」 | `subscribe_add`（`weather`） |
| 「这个 RSS 更新了通知我」 | `subscribe_add`（`rss`） |
| 「盯一下 owner/repo 的新版本」 | `subscribe_add`（`github`） |
| 「每天早上给我推科技新闻」 | `subscribe_add`（`news`） |
| 「发起投票：周末去哪玩，A / B / C」 | `qqbot_poll` |
| 「发个菜单让我选」 | `qqbot_menu` |
| 「在群里叫我老板，说话活泼点」 | `qqbot_persona` |
| 「把这份文件发给我」 | `qqbot_send_file` |
| 「帮我看看这张图里是什么」 | `qqbot_describe_image` |

---

## 设置页 25 个栏目

设置页顶部为横向栏目条（单栏目大标题切换），每个机器人保存各自的设置，共 22 个栏目（从上到下）：

| # | 主题 | 主要内容 |
|---|------|----------|
| 1 | 接入与绑定 | 机器人凭据、绑定状态、扫码绑定 / 更换凭据 / 解绑 |
| 2 | 聊天与回复 | 群聊仅回复 @、流式输出、显示工具结果、引用原消息、群聊 @ 触发者、分条发送 + 拟人节奏、消息处理方式（排队/插话）、冷场主动冒泡 |
| 3 | 模型与提示词 | 统一模型库（大语言模型 / 视频模型 / 图片模型 / 审核模型 / 语音模型 / 视频生成模型：分类标题居左、＋居右、下方模型列表，可添加/删除）；「图片模型」分支下方统一放「启用视觉理解」开关、视觉模型与表情包管理模型；「大语言模型」分支下方统一放修复模型、定时 AI 任务默认模型、翻译专用模型——所有功能模型选择只在这里出现一次；Agent 预设、Agent 工作目录、群聊 / 私聊补充提示词、最底部「插件提示词」只读展示 |
| 4 | 图片与文件 | 额外允许发送的目录、媒体清理说明、办公文件工具箱（Word/Excel/PPT/PDF/图片转换；默认开启，不再显示启用开关和 Python 路径字段，自动查找可用 python3/python，功能说明直接放在「办公文件工具箱」标题下方）；原「启用视觉理解」开关与「视觉模型」输入框已移除（视觉理解开关改在「模型与提示词 → 图片模型」分支下方） |
| 5 | 提问与审批 | 独立主题：在 QQ 里回答问题、确认敏感操作（交互能力） |
| 6 | 语音与对话 | 多引擎 TTS（引擎/密钥/音色/语速/语气/输出格式/失败回退/自动语音回复）、语音对话模式、音视频文件转写与摘要、TTS 结果缓存 |
| 7 | 表情包与创作 | 「表情包」分四栏：自定义表情包 / QQ 原生表情包（546 条、404 图）/ emoji（1468 条、8 大类）/ 颜文字（490 条、18 类）；表情包库开关、自动转 GIF、按标签整理文件夹、自动命名打标签、上传/网格/搜索/批量管理/测试识别（表情包管理模型已移到「模型与提示词 → 图片模型」分支下）、表情包生成工坊、表情包自动整理 |
| 8 | 群聊与增强 | 群内发言策略、群聊上下文摘要、群/用户级人设与称呼、群聊智能纪要与导出、会话自动压缩、发送失败自动重试 |
| 9 | 搜索与阅读 | 必应搜索与市场 `mkt`、全网热榜、开放获取论文检索与 PDF 摘录、知识库问答与文件管理面板、网盘接入（WebDAV / 本机目录 / rclone / 移动云盘）、网页阅读与稍后读 |
| 10 | 实用增强与远控 | 「课表 / 日历提醒」（v0.55.0）：多方案网格课程表，自定义每周上课日、每天节数（1~16）与每节时间点，点击格子编辑课程/教室/老师，支持方案新建/复制/删除/设为当前、导入导出 JSON；机器人可用 timetable_schemes / timetable_day / timetable_week / timetable_current 查询，课前提醒与每日课表自动用当前方案；「存储与缓存清理中心」包含数据存储位置与统一网盘接入（WebDAV / 本机目录 / rclone / 中国移动云盘官方 Skill，可下载到本地并导入知识库；夸克网盘存储选项已彻底移除 |
| 11 | 视频与音乐 | B 站视频、QQ 音乐卡片、代码动画视频制作 |
| 12 | 待办与定时 | 待办任务板、每日简报（晨报/晚报）、定时 AI 任务（自定义 Cron）、定时订阅播报（天气 / RSS / GitHub / 新闻）与任务面板 |
| 13 | 翻译与用量 | 翻译与双语群聊、Token 用量开关、用量费用统计与预算告警面板 |
| 14 | 权限与安全 | 启用权限隔离（最上方）、机器人权限胶囊（聊天/工作/开发者/自定义）、三级权限矩阵与恢复默认、斜杠指令与权限分配（双排宫格拖拽）、私聊/群聊/斜杠命令准入、配对码白名单、限流防刷与内容安全（用户黑名单统一在顶部「用户管理 → 黑名单」，本主题不再重复显示） |
| 15 | 记忆与诊断 | 长期记忆查看/搜索/编辑/删除与管理、运行诊断、诊断与修复（5 大项 33 小项、进度序号、先诊断后自动修复、详细报告导出；修复模型在「模型与提示词 → 大语言模型」分支统一设置） |

> **v0.50.0 新增最后一个栏目「备份和恢复」**：集中本机器人数据 ZIP 自动备份与恢复（开关、自动备份间隔、保留份数、是否包含媒体、最大体积、通知目标，独立于「效率与记忆」总开关）以及整机备份与恢复（全部机器人与 AppSecret 的 JSON 导出/导入）。原「效率与记忆 → 数据自动备份与恢复」已迁移到这里。

> 所有数字字段都带**行内校验**（v0.17.1 / v0.17.2）：非法输入只显示红框和注释下方红字，不弹浏览器原生气泡；撤销修改后会清掉残留红框与红字。

---

## 权限体系

### 四档机器人权限胶囊（设置页第一行）

第一行「机器人权限」是圆角胶囊选项，点击整套切换三档等级（普通 / 信任 / 管理员）的权限矩阵；手动修改矩阵任意一项会自动变为「自定义」。

| 胶囊 | 颜色 | 普通 | 信任 | 管理员 |
|------|------|------|------|--------|
| 聊天 | 绿色 | 聊天基础 15 项 | 聊天基础 15 项 | 基础 15 项 + 表情包管理 + 会话管理命令（17 项） |
| 工作（默认） | 蓝色 | 聊天基础 15 项 | 基础 + 图片生成/编辑、视频制作、论文检索、会话管理命令（19 项） | 全部 22 项 |
| 开发者 | 橙色 | 全部 22 项 | 全部 22 项 | 全部 22 项 |
| 自定义 | 灰白色 | 下方矩阵逐项勾选 | 同左 | 同左 |

### 三级名单与判定

- 名单均为 QQ **OpenID**；群里发 `/bot-me` 可查看自己的 OpenID。
- 在「管理员等级用户」名单里的用户为管理员；「信任等级用户」为信任；其他用户固定为普通。
- 配对认领的斜杠命令白名单（owner）**自动视为管理员**，无需重复填写。
- 权限开关 `permissions.enabled` 默认开启；关闭后所有等级放行全部权限。
- 被禁止时机器人直接回复「权限不足」，不会真正执行该工具或指令。
- 非 QQ 回合（桌面续聊、主动推送、心跳冒泡）不受权限限制；DSH 宿主自带工具不在这 22 项范围内。
- 旧版 `permissions.defaultTier` 已彻底删除，不再使用。

### 22 个权限点

| 分组 | 权限点 | 说明 | 覆盖工具 / 指令 |
|------|--------|------|-----------------|
| 查询 | 联网搜索 | 搜索网页 | `bing_search` |
| 查询 | 全网热榜 | 今日热榜 / B 站热榜 | `rebang_hot` |
| 查询 | B 站视频 | 读视频信息、抽帧、搜索、热门 | `bili_read`、`bili_frames`、`bili_search`、`bili_hot` |
| 查询 | QQ 音乐卡片 | 解析歌曲 / 歌词 | `qqmusic_read` |
| 查询 | 论文检索 | 检索论文与读取正文 | `paper_search`、`paper_read` |
| 查询 | Token 用量 | 查询会话与本轮用量 | `token_usage` |
| 语音 | 语音合成与语气 | 发语音、查音色、改语气语速 | `tts_speak`、`tts_voices`、`tts_tone`（`tts_profile` 随会话偏好使用） |
| 语音 | 语音转写 | 语音转文字 | `voice_transcribe` |
| 视觉 | 图片识别 | 看图理解 | `qqbot_describe_image` |
| 生成 | 图片生成/编辑 | 文生图、改图、加字、转 GIF | `image_gen`、`image_edit`、`image_add_text`、`image_to_gif` |
| 生成 | 视频制作 | 代码动画视频全流程（耗时） | `video_styles`、`bgm_list`、`video_plan`、`video_preview`、`make_video`、`video_agent` |
| 表情 | QQ 系统表情 | 浏览与发送 QQ 原生表情图片 | `qqface_list`、`qqface_send` |
| 表情 | 使用表情包 | 看标签树、搜索、挑选、列表 | `sticker_tree`、`sticker_search`、`sticker_pick`、`sticker_list`（`sticker_suggest` 为按心情推荐） |
| 表情 | 管理表情包 | 新增、改标签、删除 | `sticker_add`、`sticker_update`、`sticker_remove` |
| 数据 | 长期记忆 | 保存、搜索、画像、列表、遗忘 | `memory_save`、`memory_search`、`memory_profile`、`memory_list`、`memory_forget` |
| 输出 | 发送文件到 QQ | 发图片、视频、语音、文档（受路径白名单限制） | `qqbot_send_file` |
| 输出 | 回复消息（引用/@） | 逐条回复指定消息并 @ / 引用对应的人 | `qqbot_reply` |
| 输出 | 定时提醒 | 到点主动提醒 | `reminder_add`、`reminder_list`、`reminder_remove` |
| 命令 | 命令 `/stop` | 中止当前生成 | `/stop` |
| 命令 | 会话管理命令 | 新会话、压缩、取消归档 | `/new`（`/reset`、`/clear`）、`/compact`、`/unarchive`（`/restore`） |
| 命令 | 切换模型命令 | 查看或切换当前会话模型 | `/model` |
| 命令 | 切换 Agent 预设命令 | 切换 Agent 预设 | `/preset` |

### 准入控制（独立于权限等级）

「权限与安全 → 接入控制」分别控制三类入口，每类可选 **所有人 / 白名单 / 关闭**：

- **私聊**：白名单用配对码认领——生成 10 分钟有效的配对码，让对方私聊机器人发送该码即加入。
- **群聊**：群成员在群里 @ 机器人后发送配对码，把该群加入白名单。
- **斜杠命令**：先看准入关，再看权限等级；白名单模式下只有命令白名单（owner）可用，owner 同时自动视为管理员。

准入控制决定「谁能和机器人说话 / 谁能用斜杠命令」，权限等级决定「说话的人能用哪些工具与指令」，两者互相独立。空名单表示拒绝。

---

## 功能详解与用法

### 1. 聊天、回复与会话

- **流式输出**：私聊逐段显示，群聊不流式。
- **消息处理方式**：任务进行中新消息可设为「排队」（当前任务结束后处理）或「插话」（立即补充到当前任务）；切换需保存并重载插件，会中断进行中的任务。
- **引用与 @**：默认每条群聊回复引用触发它的消息，并在开头 @ 触发者；可在「聊天与回复」关闭。
- **逐条回复 `qqbot_reply`**：群里多人多条消息时，AI 用 `{ to, text }` 或 `{ message_id, text }` 逐条单独回复，每条各自引用并 @ 对应的人。同一轮已发台账防止重复回复。
- **长回复分页**：长回复自动分页并在页头显示 `(1/3)` 这类页码（部分配置可关 `pageLabel`）。
- **分条发送 + 拟人节奏**：开启后超过 60 字的长回复按空行段落或句末标点自动拆成 1–5 条短消息（`splitMax` 控制上限，默认 3），条间随机停顿约 0.6 秒（`splitDelayMs` 默认 600ms，带 ±30% 抖动）；含代码块、很短的消息、按钮问答/审批、`qqbot_reply` 单条回复不拆。
- **消息格式**：Markdown 发送，支持 QQ 按钮、引用与 @。
- **工具结果**：`showToolResults` 默认关闭；开启后工具成功/失败结果都会发到 QQ，完整记录仍可在 DSH 查看。
- **会话自动压缩**：`extras.autoCompact.enabled` 默认关闭；开启后会话消息数达到阈值（默认 80，20–2000）自动总结旧历史，与 `/compact` 同一套压缩。
- **自动归档**：会话归档后可用 `/unarchive` 恢复；归档中不能 `/compact`。
- **主动推送**：定时任务等非 QQ 入站回合可主动把结果推送到已绑定的 QQ 会话。

### 2. 群聊与增强（v0.16.0，设置页「群聊与增强」）

- **群内发言策略 `extras.groupPolicy`**：用于多台机器人同群防抢话。总开关默认关闭；开启后：
  - `normal` 常规：遵守冷却；
  - `mention-only` 仅 @ 回复：不 @ 不回（适合同群第二台机器人）；
  - `random` 概率抢答：未 @ 时按概率（0–1）说话，需关闭「群聊仅回复 @」；
  - `primary` 主机器人优先：主机器人正常回，额外机器人只有被 @ 才回；
  - 被 @ 始终回复（禁言群除外）；`cooldownSeconds` 控制未 @ 发言冷却；`mutedGroups` 填群 OpenID 列表（逗号或换行分隔），禁言群完全不说话。
- **群聊摘要 `extras.groupSummary`**：把群里最近聊天浓缩成要点，回复时自动附在上下文；默认关闭，`maxMessages` 20–500 默认 120；当前为抽取式摘要，重启后清空。
- **人设与称呼 `extras.persona`**：可按群或按用户注入称呼和语气；默认关闭；`groups` 格式 `群OpenID=称呼|语气; ...`，`users` 格式 `用户OpenID=称呼|语气; ...`，用户级优先于群级；AI 可用 `qqbot_persona` 为当前会话记住覆盖值，落盘保存。
- **冷场主动冒泡 `extras.heartbeat`**：默认关闭；群聊安静一段时间后按概率唤醒会话，模型说 1–2 句发到群里，输出 `SILENT` 则本轮不说。可设心跳群 `groupId`（留空自动选最近活跃群会话）、最短/最长安静时长、两次发言间隔、沉默后冷却、每日最多主动发言次数、活跃时段 `activeStart/activeEnd`、概率 `chance`、是否需真人新消息才冒泡。
- **限流防刷与内容安全 `extras.security`**：
  - 每用户每分钟消息上限 `maxPerMinute`（0 = 不限），超限静默忽略；
  - 新陌生人首条延迟 `strangerCooldownSec`（0–30 秒有效）；
  - 黑名单 `blacklist`（OpenID 列表，静默忽略）；
  - 敏感词 `blockedWords`（命中即拦截；`blockedReply` 开启时对同一个人 10 秒内最多提示一次）；
  - 高危确认 `highRiskConfirm`：普通/信任用户调用高危工具时给管理员发「允许一次 / 拒绝」按钮（管理员本人无需确认）；`confirmTools` 配置工具名（不带额外机器人后缀），默认含发送文件、删除表情包、表情一键入库；
  - 操作审计 `auditLog`：记录配置变更、被拒绝的工具调用、高危确认、被拦截的入站消息，写到每机器人独立 `audit/audit.jsonl`，并随诊断包导出。
- **失败重试 `extras.retry`**：文本消息发送失败进入落盘重试队列，间隔 2s、4s、8s… 最多 5 次，重启后继续；带按钮的互动消息不重发。
- **投票与菜单**：`qqbot_poll` 发 2–10 个选项的按钮投票，点击后实时重发票数和百分比，可改票；`qqbot_menu` 发 1–10 项按钮菜单，点击回复该项预设文本。
- **任务面板**：设置页「群聊与增强」底部列出当前机器人的提醒、订阅和待重试消息，支持暂停 / 恢复 / 删除。
- **诊断包导出**：设置页可导出 zip 诊断包（配置、日志、审计、任务等）。

### 3. 搜索与资讯

- **必应搜索 `bing_search`**：按关键词搜索网页；RSS 优先、HTML 回退、查询词清洗与相关性回退；可在设置页配置市场 `mkt`（如 `zh-CN`、`en-US`）。
- **全网热榜 `rebang_hot`**：今日热榜（微博、知乎、抖音、B 站、百度等平台）与 B 站热榜。

### 4. B 站、QQ 音乐与视频制作

- **B 站视频（`bili_*`）**：`bili_read` 读视频简介、字幕、弹幕、热评；`bili_frames` 抽帧拼图给视觉模型看画面；`bili_search` 搜索；`bili_hot` 热门列表。
- **QQ 音乐 `qqmusic_read`**：解析 QQ 音乐分享链接或卡片，读取歌曲、歌手、专辑与歌词。
- **代码动画视频（`video_*`）**：`video_styles` 选风格、`bgm_list` 挑 BGM、`video_plan` 写分镜、`video_preview` 预览、`make_video` 渲染 MP4（可选配音）、`video_agent` 一站式流程。需要本机 Chrome / Edge、ffmpeg 等，缺失时工具返回可读错误。

### 5. 图片、文件与视觉

- **视觉理解**：在「模型与提示词 → 图片模型」分支下方打开「启用视觉理解」并在同一分支选择视觉模型即可；开启后 QQ 图片消息交给该视觉模型分析。
- **主动看图 `qqbot_describe_image`**：查看本地或 http(s) 图片，可指定提问。
- **图片生成与编辑**：`image_gen` 文生图、`image_edit` 改图、`image_add_text` 加字、`image_to_gif` 转 GIF。
- **文件发送 `qqbot_send_file`**：把图片、视频、语音、文档等发送到当前或指定 QQ 会话。默认仅允许发送媒体目录与 Agent 工作目录下的文件；「额外允许发送的目录」可追加路径；目录白名单按真实路径校验符号链接。
- **附件自动投递**：`present` 声明的交付文件在本轮回复后自动发送，默认开启，单轮最多 4 个。
- **媒体清理**：使用后的媒体文件按 TTL 自动清理，默认 24 小时，单文件上限 200 MB。

### 6. 自定义表情包与 QQ 系统表情

#### 自定义表情包库

在「表情包与创作」中：

- **上传**：设置页点「上传表情包」或拖图片到虚线框，一次可多张；也可以在 QQ 里把图片发给机器人说「把这个存成表情包」。
- **管理网格**：按标签文件夹筛选、搜索、多选批量删除、批量重识别、补审未识别、导出 / 导入 zip、测试识别。
- **独立「表情包管理模型」**：在「模型与提示词 → 图片模型」分支下方选择，专门用于识别表情包、起名、打标签，独立于视觉模型。选支持图片输入的模型；改完保存后点「测试识别」验证。留空时首次上传不自动命名，由对话模型自己看图补标签。
- **自动命名打标签**：首次上传默认开启；生成「画面内容（适用场合 / 表达心情）」+ 情绪 + 场合 + 关键词，名称写进索引和入库文件名（如 `s1a2b3c4_猫猫无语-被怼到没话说.gif`）。
- **标签文件夹文件树**：默认开启；按主标签（优先情绪，其次场合/关键词）整理到 `库目录/<标签>/<图片>`，设置页显示标签文件夹树；AI 先 `sticker_tree` 找标签文件夹，再用 `sticker_search` / `sticker_pick` 传 `folder` 进文件夹挑图。
- **相似去重**：入库前与库内图片比对，完全相同 = 100%，其余用 dHash + aHash；相似度 > 80% 先问「库里已有很像的表情，还要保留这张吗？」，确认保留需 `force: true`；需要 Python + Pillow，没装时只做完全相同的精确去重（重复返回已有 ID 与相似项）。
- **静态图转 GIF**：开关 `convertToGif` 默认关；开启后新上传的 PNG / JPG / WEBP / BMP 用 Pillow 转 GIF 入库，发送按动图发出；失败回退原图并在备注说明。
- **自动整理 `autoOptimize`**：默认开；裁掉纯色黑边白边、超过 512px 等比缩小并压缩体积，GIF 保持不动；需要 Python + Pillow。
- **常用工具**：`sticker_tree`（看文件夹树）、`sticker_search`（按关键词/情绪/场合/文件夹搜索）、`sticker_pick`（挑一张返回路径）、`sticker_suggest`（按当前情绪/场景推荐 1–3 张）、`sticker_list`（列出库内表情）、`sticker_add`（新增）、`sticker_save_image`（把用户刚发的好图一键入库，带自动命名/去重/转 GIF/自动整理）、`sticker_update`（改标签）、`sticker_remove`（删除）。

#### QQ 系统表情（QFace）

- 内置 546 条 QFace 数据，404 条有 PNG 图片，带情绪 / 场景 / 标签。
- `qqface_list` 浏览检索，`qqface_send` 发送表情图片；默认 `allowNative=false`，即以图片形式发送，不直接发 QQ 原生 `<emoji:id>` 代码；`outDir` 可指定输出目录。
- 权限点：**QQ 系统表情** 独立控制。

### 7. 语音合成（TTS）与语音转写（ASR）

#### 多引擎 TTS

设置页「语音合成」支持 6 个引擎：

| 引擎 | 说明 |
|------|------|
| `edge` | 微软 Edge 免费在线语音 |
| `doubao` | 豆包语音（支持 API Key，或 Access Key / Secret Key 用于查询音色；可配模型名、Base URL） |
| `mimo` | 小米 MiMo |
| `bailian` | 阿里云百炼 |
| `gptsovits` | 本地 GPT-SoVITS 服务 |
| `openai` | OpenAI 兼容语音接口（可自定义 Base URL / 模型 / 音色） |

- **音色**：设置页可选默认音色，点「查询音色」从引擎拉取列表，点「试听」生成试听音频。
- **语气与语速**：18 种语气（中性、开心、激动、温柔、撒娇、生气、悲伤、严肃、平静、耳语、害羞、惊讶、活泼、安慰、冷漠、疲惫、哭腔、无聊）；语速 0.5–2；音高可调。
- **工具**：`tts_speak` 合成语音（可选 `voice` / `provider` / `speed` / `tone` / `format` / `split`）；`tts_voices` 查询各引擎音色；`tts_tone` 临时切换语气/语速（只影响当次运行）；`tts_profile` 为当前群/用户记住音色、引擎、语速偏好。
- **输出与发送**：默认返回音频绝对路径（mp3 / wav，或 `format=silk` 输出 silk），由 `qqbot_send_file` 发送到 QQ。`format=silk` 需要 ffmpeg + `silk-wasm`；转码失败会自动回退原格式并在结果 `note` 说明。
- **长文分段**：`tts_speak` 传 `split: true` 可将长文拆成多段短语音，返回 `paths` 数组（`path` 为第一条），适合逐条发送。
- **自动回退**：主引擎失败时按 Edge → 豆包 → MiMo → 百炼 → GPT-SoVITS → OpenAI 顺序尝试已配置的其他引擎兜底（最多 3 个），结果注明实际引擎；全部失败才报错。可在设置页关闭。
- **结果缓存**：相同文本 + 引擎 + 音色 + 语速 + 语气 + 音高 + 格式复用本地缓存，缓存在语音输出目录的 `cache/` 子目录。
- **自动语音回复**：单独总开关；关闭时只对私聊生效，开启后群聊里的短文字回复也会发成语音条；字数上限可设 10–300（默认 60），超过上限发文字。

#### 语音转写

- `voice_transcribe` 把 QQ 语音消息（下载到 `~/.dsh-qqbot/media` 的 `.silk` / `.amr` / `.mp3` 等）或指定本地音频转成文字；`file_path` 传本地音频绝对路径。

### 8. 长期记忆

- 默认按群 / 按用户隔离（`extras.memory.isolation`），每机器人独立目录 `~/.dsh-qqbot/bots/<appId>/memory/memory.json`。
- 工具：`memory_save` 保存、`memory_search` 检索、`memory_profile` 读取当前用户/群画像、`memory_list` 列出、`memory_forget` 遗忘删除。
- 设置页「记忆与诊断」可视化查看、搜索、编辑、删除。
- 直接在 QQ 里说「记住……」「你还记得……吗」「忘掉……」即可触发。

### 9. 定时提醒与定时订阅

#### 定时提醒（v0.15.0）

- 工具：`reminder_add`、`reminder_list`、`reminder_remove`。
- `reminder_add` 支持 `delay_seconds`（从现在起多少秒）或 `at`（ISO 时间如 `2026-12-27T08:00:00+08:00` 或时间戳）；`repeat` 可选 `none`（默认）/ `daily` / `weekly`。
- 到点由插件主动发消息到**创建提醒的 QQ 会话**；提醒文本原样发送。
- 每会话隔离，持久化到每机器人 `reminders/`；失败重试；设置页任务面板可管理。

#### 定时订阅播报（v0.16.0）

- 工具：`subscribe_add`、`subscribe_list`、`subscribe_remove`。
- `kind`：`weather`（`query` 填城市，如「连云港」）、`rss`（`query` 填 http(s) feed 地址）、`github`（`query` 填 `owner/repo`，推最新 Release）、`news`（`query` 填关键词，Google News RSS）。
- `schedule`：`daily`（默认）、`weekly`、`hourly`；`time` 填本地 24 小时制 `HH:MM`；`weekly` 用 `weekday`（0=周日 … 6=周六）；`hourly` 用 `minute`（0–59，默认 0）。
- 订阅推送到当前 QQ 会话；失败 10 分钟后重试。
- 开关与检查间隔（默认 60000ms）在「群聊与增强 → 定时订阅播报」；任务面板可暂停 / 恢复 / 删除。

### 10. 提问、审批与互动按钮

- **提问**：Agent 调用提问时，问题同时出现在 QQ 与桌面，先答先赢；QQ 里可点内联按钮（单选 / 多选），也可直接回复选项编号或文字；多题逐题推进，旧题按钮点击忽略；默认超时 5 分钟（`askTimeoutMs`）。
- **审批**：敏感操作前在 QQ 发「允许 / 拒绝」按钮；白名单模式只对名单内用户生效；私聊卡片被转发后他人点击无效。
- **投票 `qqbot_poll`**：`{ question, options }`，2–10 个选项，每人一票，可再次点击改票，票数实时重算重发。
- **菜单 `qqbot_menu`**：`{ title, items: [{ label, text }] }`，1–10 项，点击回复该项文本。
- **人设 `qqbot_persona`**：为当前群或当前用户记住称呼 / 语气覆盖值，落盘保存；用户级优先于群级；需先开启 `extras.persona.enabled`。

### 11. 论文检索

- `paper_search` 检索开放获取论文（OpenAlex 元数据 + arXiv）。
- `paper_read` 读取摘要并下载开放获取 PDF 抽取正文。
- 需要本机 Python 3 与 PyMuPDF；不绕过付费论文出版商限制；PDF 正文缓存在本地。

### 12. 运行诊断与诊断修复（v0.17.0）

- **运行诊断**（设置页第 19 个主题）：一键检查 Python + Pillow、ffmpeg、表情包库与识别模型、语音合成、记忆、提醒、权限与回复方式等，给出问题列表。
- **诊断与修复**（设置页第 20 个主题，位于运行诊断下方）：
  - **5 大项 33 小项**可整项勾选或展开逐项勾选；
  - 点「开始诊断」显示进度条、完成数、百分比，以及 ①②③ 序号的项目状态；
  - 点「开始修复」会**先诊断再自动修复**；修复动作包含配置归一化、缺失目录创建、损坏 JSON 备份重置、表情包索引清理 / 补登记 / 去重、僵尸重试任务清理、订阅错误重排、提醒非法条目清理、残留临时文件清理、按需安装 Pillow / edge-tts 等；
  - 可选择独立的**修复模型**（`extras.repair`）参与修复决策，只接受白名单动作；
  - 可导出详细诊断报告（Markdown + JSON）到 `<PLUGIN_HOME>/exports/`；
  - 修复日志按 appId 隔离写到 `bots/<appId>/repair/journal.jsonl`。
- **顶部版本不一致提示**：设置页版本与宿主运行版本不一致时显示黄色警告条。

### 13. v0.18.0 新增 12 项功能

- **知识库 RAG（问答）**：`knowledge_add` 支持直接文本、本地文件（txt/md/csv/json/html/docx/pptx/xlsx/pdf）与网页 URL；`knowledge_search` 按关键词检索相关片段并附来源标题，`knowledge_list` / `knowledge_remove` / `knowledge_stats` 管理文档；知识按机器人独立存储在 `bots/<appId>/knowledge/knowledge.json`。
- **v0.19.0 知识库文件管理面板**：在设置页「搜索与阅读」主题内，顶部显示当前本地知识库文件夹位置（面包屑 + 绝对路径），下方为文件/文件夹详细列表，支持上传（按钮/拖放）、新建文件夹、删除、解析与「AI 分类」；勾选「文件自动解析」「解析后由 AI 自动分类管理」后，上传/导入文件会自动提取正文入库，并由模型判断分类、在 `knowledge/files/` 下新建分类目录移动文件、更新来源与标签（模型不可用时按扩展名规则兜底）；面板下方可接入 WebDAV（坚果云 / Nextcloud / AList 等）、本机/同步盘目录（百度网盘同步空间 / OneDrive 同步文件夹等）、rclone 远程（OneDrive / Google Drive / Dropbox 等）、中国移动云盘（官方 Skill 扫码授权，浏览个人云并导入）与夸克网盘（官方 Skill 授权，可浏览并下载导入），支持测试、浏览并导入文件或整个文件夹；v0.25.0 起移动云盘凭据按机器人隔离保存在知识库目录的 `cmcloud-home`（单次最多 30 个文件、单文件 50MB、总量 100MB）。AI 还可通过 `knowledge_file_list` / `knowledge_mkdir` / `knowledge_file_parse` / `knowledge_organize` / `knowledge_file_delete` 自主管理文件。
- **v0.20.0 权限隔离视觉优化**：关闭「启用权限隔离」开关后，下方权限矩阵勾选项、说明文字、「恢复默认预设」按钮与等级名单整体灰白淡化（opacity 0.42 + 灰度滤镜，带过渡），并同步禁用交互；重新打开后恢复。
- **v0.20.1 权限隔离开关置顶**：把「启用权限隔离」移到安全主题最上方（v0.21.0 中该主题名为「权限与安全」）；机器人权限胶囊（聊天 / 工作 / 开发者 / 自定义）也纳入淡化区，关闭时胶囊彩色圆点与选中底色变淡为灰白且不可点击，重新打开后恢复。
- **网页阅读与稍后读**：`web_read` 抓取网页正文、标题、摘要与要点（可 `save:true` 存入知识库、`later:true` 加入稍后读）；`read_later_add/list/read/remove` 管理稍后读列表。
- **定时 AI 任务**：`ai_job_add` 用 5 字段 Cron 或每天/每周/每小时/间隔分钟创建任务，到点调用模型并把结果发回创建任务的会话；`ai_job_list` / `ai_job_pause` / `ai_job_remove` / `ai_job_run` 管理；失败会记录并向目标发送提醒。
- **待办与任务板**：`todo_add` 支持截止时间、负责人、优先级（high/medium/low）、备注；`todo_list` / `todo_done` / `todo_update` / `todo_remove` / `todo_report` 管理；任务按会话隔离。
- **每日简报（晨报/晚报）**：`briefing_add` 为当前会话设置每天固定时间（默认 08:00），自动聚合 wttr.in 天气、待办、今日提醒、Google News RSS 关键词新闻，可选模型润色；`briefing_list` / `briefing_pause` / `briefing_remove` / `briefing_send_now` 管理。
- **群聊智能纪要与导出**：本版本启动后按群将消息持久化到 `bots/<appId>/group-report/history/YYYY-MM-DD.jsonl`；`group_minutes` 生成结构化 Markdown 纪要（议题/结论/待办/@相关人/一句话总结）并导出到 exports 目录（可 `send_file:true` 发回群里）；模型不可用时自动回退抽取式纪要；`group_minutes_history` 查看记录量。之前的历史不会补录。
- **表情包生成工坊**：`sticker_make` 把文生图/图片加字/转 GIF/打标签入库串成一键工作流，复用「图片与文件」的图片生成配置与「表情包」的库目录/管理模型；支持 `prompt` 或 `source_image`、`text`、`to_gif`、`save`、`name`/`emotion`/`scene`/`tags`/`send`。
- **语音对话模式**：开启后收到 QQ 语音 → 自动用「语音识别（ASR）」转写成文字交给模型 → 提示模型用口语化短句回答 → 按配置自动用「语音合成（TTS）」合成语音条发回；需要先在语音合成配好引擎、在 `extras.asr` 配好 ASR 的 `baseUrl` 与 `apiKey`，否则会提示手动 `voice_transcribe`。详见 FAQ。
- **音视频转写与摘要**：`media_transcribe` 转写本地音频/视频（依赖 ffmpeg 与 ASR），`media_summarize` 生成摘要、要点、近似章节时间点并导出 Markdown + 转写 txt；`maxMB` 默认 500，`send_file:true` 可发回。
- **办公文件工具箱**（默认开启，无需手动开关）：`office_create` 生成 Word/Excel/PPT/Markdown/CSV/HTML/TXT；`pdf_tool` 支持 merge/split/extract/compress/ocr（PDF 依赖 `pypdf`，OCR 另需 `fitz` + `pytesseract` + `tesseract`）；`image_convert` 批量压缩/缩放/转格式（依赖 Pillow）。
- **翻译与双语群聊**：`translate_text` 单条翻译；`translate_mode` 为当前会话开启/关闭自动翻译或双语回复；`translate_status` 查看设置。开启自动翻译后，入站外语消息会附上目标语言译文交给模型；双语模式会要求模型用两种语言各回复一遍。
- **用量费用面板与预算告警**：监听会话事件里的 Token 用量（按日期、模型聚合，按机器人存储 `bots/<appId>/usage/usage.json`），设置页「语音对话、翻译与用量预算」主题内显示今日/本周/本月/全部统计、按日柱状图和估算费用；`usage_summary` / `usage_reset_today` 工具查询与重置；超过日/月预算时向 `usage.alertTarget`（`c2c:OpenID` 或 `group:群OpenID`）发送告警。单价为估算，不代表供应商账单。

---

## 全部工具速查表

> 额外机器人的工具自动追加 `_<appId>` 后缀，下表为主机器人工具名。

| 分类 | 工具名 | 用途 |
|------|--------|------|
| 搜索资讯 | `bing_search` | 网页搜索（必应） |
| 搜索资讯 | `rebang_hot` | 今日热榜 / B 站热榜 |
| B 站 | `bili_read` | 读视频简介 / 字幕 / 弹幕 / 热评 |
| B 站 | `bili_frames` | 抽帧拼图 |
| B 站 | `bili_search` | 搜索 B 站视频 |
| B 站 | `bili_hot` | B 站热门 |
| 音乐 | `qqmusic_read` | 解析 QQ 音乐链接/卡片与歌词 |
| 视频 | `video_styles` | 列出视频风格 |
| 视频 | `bgm_list` | 列出可选 BGM |
| 视频 | `video_plan` | 生成分镜方案 |
| 视频 | `video_preview` | 预览画面 |
| 视频 | `make_video` | 渲染 MP4 |
| 视频 | `video_agent` | 一站式视频制作 |
| 论文 | `paper_search` | 检索开放获取论文 |
| 论文 | `paper_read` | 读取摘要 / PDF 正文 |
| 用量 | `token_usage` | 查询会话与本轮 Token 用量 |
| 视觉 | `qqbot_describe_image` | 查看并理解图片（`vision` 视觉模型） |
| 图片生成 | `image_gen` | 文生图 |
| 图片生成 | `image_edit` | 图片编辑 / 改图 |
| 图片生成 | `image_add_text` | 图片加字 |
| 图片生成 | `image_to_gif` | 图片转 GIF |
| 语音 | `tts_speak` | 合成语音（可指定引擎、音色、语速、语气、格式、分段） |
| 语音 | `tts_voices` | 查询各引擎音色列表 |
| 语音 | `tts_tone` | 切换语气与语速 |
| 语音 | `tts_profile` | 保存当前会话的语音偏好 |
| 语音 | `voice_transcribe` | 语音转文字 |
| 表情包 | `sticker_tree` | 查看标签文件夹树 |
| 表情包 | `sticker_search` | 按关键词 / 情绪 / 场合 / 文件夹搜索 |
| 表情包 | `sticker_pick` | 挑选一张表情并返回路径 |
| 表情包 | `sticker_suggest` | 按当前心情推荐 1–3 张表情 |
| 表情包 | `sticker_list` | 列出表情库（可按文件夹） |
| 表情包 | `sticker_add` | 新增表情到库 |
| 表情包 | `sticker_save_image` | 把指定图片一键入库（自动命名 / 去重 / 转 GIF / 整理） |
| 表情包 | `sticker_update` | 修改表情标签 / 名称 |
| 表情包 | `sticker_remove` | 删除表情 |
| QQ 表情 | `qqface_list` | 浏览 / 搜索 QQ 系统表情 |
| QQ 表情 | `qqface_send` | 发送 QQ 系统表情 |
| 记忆 | `memory_save` | 保存长期记忆 |
| 记忆 | `memory_search` | 搜索长期记忆 |
| 记忆 | `memory_profile` | 读取用户/群画像 |
| 记忆 | `memory_list` | 列出长期记忆 |
| 记忆 | `memory_forget` | 遗忘 / 删除记忆 |
| 提醒 | `reminder_add` | 创建定时提醒 |
| 提醒 | `reminder_list` | 列出本会话待触发提醒 |
| 提醒 | `reminder_remove` | 取消提醒 |
| 订阅 | `subscribe_add` | 创建天气 / RSS / GitHub / 新闻订阅 |
| 订阅 | `subscribe_list` | 列出本会话订阅 |
| 订阅 | `subscribe_remove` | 取消订阅 |
| 互动 | `qqbot_poll` | 发起按钮投票 |
| 互动 | `qqbot_menu` | 发送按钮菜单 |
| 互动 | `qqbot_persona` | 设置当前群/用户称呼与人设覆盖 |
| 回复 | `qqbot_reply` | 逐条回复指定消息（引用 + @） |
| 文件 | `qqbot_send_file` | 发送本地文件到 QQ（路径白名单） |
| 知识库 | `knowledge_add` / `knowledge_search` / `knowledge_list` / `knowledge_remove` / `knowledge_stats` | 上传资料入库、检索并附来源、查看与删除文档、统计 |
| 知识库文件管理 | `knowledge_file_list` / `knowledge_mkdir` / `knowledge_file_parse` / `knowledge_organize` / `knowledge_file_delete` | 查看知识库文件夹、新建分类目录、解析文件、AI 分类整理移动、删除文件/文件夹 |
| 网页阅读 | `web_read` / `read_later_add` / `read_later_list` / `read_later_read` / `read_later_remove` | 抓取网页正文与要点、管理稍后读 |
| 定时 AI 任务 | `ai_job_add` / `ai_job_list` / `ai_job_remove` / `ai_job_pause` / `ai_job_run` | 创建/管理 Cron 定时 AI 任务 |
| 待办 | `todo_add` / `todo_list` / `todo_done` / `todo_update` / `todo_remove` / `todo_report` | 任务板增删改查与报告 |
| 每日简报 | `briefing_add` / `briefing_list` / `briefing_remove` / `briefing_pause` / `briefing_send_now` | 管理每会话每日简报与立即预览 |
| 群聊纪要 | `group_minutes` / `group_minutes_history` | 生成结构化群聊纪要并导出 Markdown / 查看记录量 |
| 表情包工坊 | `sticker_make` | 一键文生图/加字/转 GIF/打标签入库 |
| 语音对话 | `voice_dialog_status` | 查看语音对话模式配置 |
| 音视频 | `media_transcribe` / `media_summarize` | 音视频转写、摘要/要点/近似章节 |
| 办公工具 | `office_create` / `pdf_tool` / `image_convert` | 生成办公文档、PDF 处理、图片批量转换压缩 |
| 翻译 | `translate_text` / `translate_mode` / `translate_status` | 文本翻译、会话级翻译/双语开关与状态 |
| 用量费用 | `usage_summary` / `usage_reset_today` | 查询用量费用统计、重置今日统计 |

---

## 配置与数据目录

- **主配置**：DSH profile 目录下的 `cordis.patch.yml`（含明文凭据，禁止外传）。
- **额外机器人配置**：profile 目录下 `qqbot-bots.json`（权限 0600，含 AppSecret）。
- **每个机器人的数据目录**：`~/.dsh-qqbot/bots/<appId>/`
  - `stickers/`：自定义表情包索引与图片（按标签文件夹组织）
  - `memory/`：长期记忆 `memory.json`
  - `reminders/`：定时提醒
  - `subscriptions/`：定时订阅 `subscriptions.json`
  - `tts/`：语音合成输出与 `cache/`
  - `heartbeat/`：冷场冒泡状态
  - `persona/`：群/用户称呼覆盖
  - `retry/`：发送失败重试队列 `queue.json`
  - `audit/`：操作审计 `audit.jsonl`
  - `repair/`：修复日志 `journal.jsonl`
  - `knowledge/`：知识库 `knowledge.json`、文件管理元数据 `manager.json`、网盘配置 `drives.json`、上传/导入的本地文件 `files/`（按机器人隔离）
  - `webread/`：稍后读 `readlater.json`
  - `ai-jobs/`：定时 AI 任务 `ai-jobs.json`
  - `todo/`：待办任务板 `todos.json`
  - `briefing/`：每日简报配置 `briefings.json`
  - `group-report/`：群聊历史 `history/YYYY-MM-DD.jsonl`
  - `translate/`：每会话翻译/双语设置 `translate-settings.json`
  - `usage/`：Token 用量与估算费用 `usage.json`
  - `exports/`：群聊纪要、音视频摘要、办公文件工具箱输出目录
- **共享媒体目录**：`~/.dsh-qqbot/media/`（QQ 图片/语音下载缓存）；旧版单机器人目录升级时会自动迁移给主机器人。
- **旧版兼容**：旧版共享目录 `~/.dsh-qqbot/{stickers,memory,reminders,...}` 会迁移到主机器人目录；如未自动生效，可在诊断修复里执行索引/目录修复。

高级配置可直接编辑 `cordis.patch.yml` 中插件配置的 `extras` 段，每台机器人的设置独立；表单里的字段与 YAML 键一致（如 `extras.groupPolicy`、`extras.security`、`extras.tts`、`extras.sticker`、`extras.repair` 等）。改完保存并彻底重启 DSH。

---

## 常见问题 FAQ

**Q：装完/升级后设置页还是旧界面，或新功能不生效？**  
A：先看设置页顶部是否有黄色版本不一致提示；彻底退出 DeepSeek Harness（托盘右键退出）后重开。若宿主正在运行旧版插件，只换磁盘文件不会热更新。

**Q：群里关闭了「仅回复 @」，机器人还是不理没 @ 的消息？**  
A：QQ 平台默认只推送 @ 机器人的群消息。需要群主在手机 QQ 的群机器人设置里把「机器人可获取的群聊消息范围」设为「获取全部消息」。

**Q：多台机器人在同一个群互相抢话怎么办？**  
A：在每台机器人的「群聊与增强 → 群内发言策略」中：主机器人保持常规，其他机器人设为「仅 @ 回复」或「主机器人优先」；也可用「概率抢答」调整概率与冷却，或把群加入禁言群。

**Q：某个人不能使用某个工具 / 指令？**  
A：先看「权限与安全」：该用户等级是否为普通/信任/管理员，权限矩阵是否勾选对应权限点；再看是否被黑名单、限流或敏感词拦截；最后确认额外机器人工具名带 `_<appId>` 后缀，权限点按前缀匹配。

**Q：怎么查某人的 OpenID 来加白名单/管理员？**  
A：让对方在群里或私聊发送 `/bot-me`，机器人会返回其 QQ OpenID；复制到名单中即可。

**Q：语音合成查询音色失败 / 没有声音？**  
A：确认「语音合成」已启用且引擎密钥正确；改完配置后保存并彻底重启 DSH；`format=silk` 需要 ffmpeg 与 `silk-wasm`，缺失时会自动回退 mp3 并在结果中说明；清空 TTS 缓存目录后重试也能排除旧缓存问题。

**Q：表情包上传后没有自动命名，或 GIF 转换失败？**  
A：确认已启用表情包库并在「表情包管理模型」选择支持图片输入的模型，保存后点「测试识别」；缺少本机 Python + Pillow 时去重只做精确匹配、自动转 GIF 会回退原图、自动裁边压缩不生效。

**Q：怎样彻底删除某台机器人或某台机器人数据？**  
A：在管理弹窗删除额外机器人会断开并从配置移除；如需清除数据，再手动删除 `~/.dsh-qqbot/bots/<appId>/`。删除前建议先导出备份。

**Q：升级后原本的数据 / 表情包 / 记忆还在吗？**  
A：主机器人自动使用迁移后的原数据目录；额外机器人各自数据目录一直独立保留。升级不会覆盖 `~/.dsh-qqbot/` 下的用户数据。

---

**语音对话模式是什么意思？**  
语音对话模式 = 收到 QQ 语音消息后，机器人自动用语音识别（ASR）把它转成文字交给模型，模型用适合朗读的口语化短句回答，再把回复用语音合成（TTS）生成语音条发回。它需要先在设置页「语音合成」配好 TTS 引擎，并在配置 `extras.asr.baseUrl/apiKey` 填好语音识别接口；默认关闭，开启后可在「语音对话、翻译与用量预算」主题里限制语音回复字数（默认 120 字，超长或含代码/链接会自动改发文字）。它不同于现有仅对文字消息生效的 TTS「自动语音回复」开关。

## 测试、开发与版本

- 当前版本：`0.52.0`（`package.json`、`lib/shared/plugin-version.js`、`lib/client.js` 三处一致）。
- 本仓库 `lib/` 为已编译的纯 JavaScript 运行时文件；仓库不含 TypeScript `src/`，日常安装请直接从 npm 或 GitHub 获取，无需本地 `npm run build`。
- 回归测试（在仓库目录直接运行）：

```bash
node test-v0191.mjs
node test-v0190.mjs
node test-v0180.mjs
node test-v0171.mjs
node test-v0170.mjs
node test-v0160.mjs
node test-multibot-v0152.mjs
```

- 完整变更记录：[CHANGELOG.md](./CHANGELOG.md) / [CHANGELOG_EN.md](./CHANGELOG_EN.md)。
- 主题与栏目布局配置：[docs/THEME_LAYOUT.md](./docs/THEME_LAYOUT.md) / `config/theme-layout.json`。
- AI 形态改造提示词与模板插件：[docs/AI_FORM_CHANGE_PROMPT.md](./docs/AI_FORM_CHANGE_PROMPT.md) / `templates/form-plugin/`。
- 开源配套文档：[CONTRIBUTING.md](./CONTRIBUTING.md)、[ARCHITECTURE.md](./ARCHITECTURE.md)、[DEVELOPMENT.md](./DEVELOPMENT.md)、[SECURITY.md](./SECURITY.md)、[CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)。
- 反馈问题：<https://github.com/xbydx/dsh-qqbot-ultra/issues>。
- 文档更新日期：2026-12-29，对应代码版本 v0.52.0。

---

## License

MIT。本项目为社区增强版；原上游项目 `@tencent-connect/dsh-qqbot` 的版权与许可归其作者所有。
