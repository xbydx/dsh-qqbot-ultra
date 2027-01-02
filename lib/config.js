/**
 * dsh-im-qqbot 插件配置 Schema
 */
import Schema from '@deepseek-ai/schemastery';
import { MESSAGE_HANDLING_MODES } from "./shared/message-handling-mode.js";
import { DEFAULT_PERMISSION_CONFIG } from "./security/permissions.js";
/** 权限隔离子 Schema（v0.12.0）：三级预设 + 用户等级名单 */
export const PermissionsSchema = Schema.object({
    enabled: Schema.boolean().default(true).description('是否启用权限隔离（关闭后所有等级放行全部权限）'),
    mode: Schema.union(['chat', 'work', 'developer', 'custom']).default('work').description('机器人权限档位：chat=聊天 / work=工作 / developer=开发者 / custom=自定义（手动修改矩阵后自动切到自定义）'),
    tiers: Schema.any().description('三级等级预设（可在设置页逐项修改）：{ normal: [权限id], trusted: [...], admin: [...] }'),
    trustedUsers: Schema.array(Schema.string()).default([]).description('白名单（信任等级）用户（QQ OpenID）'),
    adminUsers: Schema.array(Schema.string()).default([]).description('管理员用户（QQ OpenID）'),
    superAdminUsers: Schema.array(Schema.string()).default([]).description('超级管理员（QQ OpenID）；配对认领的 owner 自动为超级管理员'),
    guestUsers: Schema.array(Schema.string()).default([]).description('显式访客用户（QQ OpenID）；未列入任何名单的人默认按访客处理'),
    blockedUsers: Schema.array(Schema.string()).default([]).description('黑名单用户（QQ OpenID）：消息、工具与斜杠命令一律拒绝'),
    commandGrants: Schema.any().description('斜杠命令四权限块授权表：{ superadmin, admin, trusted, guest: [命令名] }；null 表示按三级命令权限点默认推导'),
}).default(DEFAULT_PERMISSION_CONFIG).description('权限隔离：五角色用户名单（超级管理员 / 管理员 / 白名单 / 访客 / 黑名单）+ 三级预设 + 斜杠命令授权');
/** 访问控制子 Schema（独立导出：config 路由的服务端校验复用） */
export const AccessControlSchema = Schema.object({
    c2cMode: Schema.union(['open', 'allowlist', 'disabled']).default('open').description('C2C访问模式（默认开放）'),
    commandMode: Schema.union(['open', 'allowlist', 'disabled']).default('open').description('斜杠命令模式（所有人／白名单／关闭）'),
    c2cAllow: Schema.array(Schema.string()).default([]).description('C2C白名单（QQ OpenID）'),
    groupMode: Schema.union(['open', 'allowlist', 'disabled']).default('open').description('群聊访问模式（默认开放：群自带进群门槛 + @bot 触发）'),
    groupAllow: Schema.array(Schema.string()).default([]).description('群聊白名单（群 OpenID）'),
});
export const ConfigSchema = Schema.object({
    appId: Schema.string().default('').description('QQ 机器人 AppID'),
    appSecret: Schema.string().default('').description('QQ 机器人 AppSecret'),
    preset: Schema.string().description('Agent preset id'),
    cwd: Schema.string().description('Agent working directory (default ~/.dsh-qqbot/workspace)'),
    requireMention: Schema.boolean().default(true).description('群聊是否需要@bot触发'),
    groupPrompt: Schema.string().description('群聊额外system prompt'),
    directPrompt: Schema.string().description('私聊额外system prompt'),
    textChunkLimit: Schema.number().default(4500).description('单条消息最大字符数'),
    streaming: Schema.boolean().default(true).description('是否启用流式输出（群聊始终不启用）'),
    sessionIdleTimeout: Schema.number().default(30 * 60 * 1000).description('会话闲置超时(ms)，<=0 不回收'),
    maxQueue: Schema.number().default(20).description('并发队列最大长度'),
    messageHandlingMode: Schema.union(MESSAGE_HANDLING_MODES).default('queue')
        .description('消息处理方式：排队=当前任务结束后处理新消息，插话=新消息补充到当前任务'),
    processingTimeoutMs: Schema.number().default(30 * 60 * 1000).description('处理超时(ms)，超时中断当前 turn；<=0 不超时'),
    askTimeoutMs: Schema.number().default(5 * 60 * 1000).description('待答问题超时(ms)，超时自动拒绝并提示'),
    historyLimit: Schema.number().default(10).description('群历史缓冲条数'),
    access: AccessControlSchema.default({
        c2cMode: 'open',
        c2cAllow: [],
        groupMode: 'open',
        groupAllow: [],
    }).description('访问控制'),
    permissions: PermissionsSchema,
    showToolResults: Schema.boolean().default(false).description('是否向 QQ 发送工具调用结果（关闭时不发送成功或失败结果）'),
    reply: Schema.object({
        quote: Schema.boolean().default(true).description('回复时引用触发消息（QQ message_reference 引用消息）'),
        mention: Schema.boolean().default(true).description('群聊回复时在开头 @ 触发者（<@!openid>，QQ 群消息会显示 @昵称）'),
        split: Schema.boolean().default(true).description('分条发送 + 拟人节奏：较长的回复按段落/句子自动拆成最多 splitMax 条短消息，条间随机停顿（含代码块或很短的不拆）'),
        splitMax: Schema.number().default(3).description('分条发送最多拆成几条（1-5，默认 3）'),
        splitDelayMs: Schema.number().default(600).description('分条发送条间停顿毫秒（默认 600，随机 ±30%，最小 150）'),
        pageLabel: Schema.boolean().default(true).description('长回复分页时在每页开头显示（1/3）页码（v0.16.0）'),
    }).default({ quote: true, mention: true, split: true, splitMax: 3, splitDelayMs: 600 }).description('v0.14.0 回复方式：普通回复自动 @ 触发者 + 引用触发消息；AI 还可用 qqbot_reply({ to, text }) 逐条回复某人/某条消息（每条单独发一条，各自 @ 并引用对应的人与消息）；v0.15.0 新增分条发送 split/splitMax/splitDelayMs'),
    debug: Schema.boolean().default(false),
    media: Schema.object({
        enabled: Schema.boolean().default(true).description('是否启用富媒体理解（图片/视频下载 + 工具分析）'),
        maxMB: Schema.number().default(200).description('富媒体下载大小上限(MB)'),
        ttlHours: Schema.number().default(24).description('富媒体存活时长(小时)，0=永不过期'),
    }).default({
        enabled: true,
        maxMB: 200,
        ttlHours: 24,
    }).description('富媒体理解配置'),
    vision: Schema.object({
        enabled: Schema.boolean().default(false).description('是否启用视觉理解（qqbot_describe_image 工具）'),
        provider: Schema.string().default('').description('视觉模型 provider（dsh 注册的 llm adapter，如 pi-ai）'),
        model: Schema.string().default('').description('视觉模型 id（如 qwen-vl-max）'),
        defaultPrompt: Schema.string().default('Describe this image in detail.').description('默认描述 prompt'),
        maxBytes: Schema.number().default(10 * 1024 * 1024).description('图片字节上限'),
        maxTokens: Schema.number().default(1024).description('输出 token 上限'),
        timeoutMs: Schema.number().default(120000).description('视觉调用超时(ms)'),
    }).default({
        enabled: false,
        provider: '',
        model: '',
        defaultPrompt: 'Describe this image in detail.',
        maxBytes: 10 * 1024 * 1024,
        maxTokens: 1024,
        timeoutMs: 120000,
    }).description('视觉理解配置'),
    sendFile: Schema.object({
        restrictPaths: Schema.boolean().default(true).description('是否启用路径白名单（默认 true，仅允许 media + cwd + extraRoots）'),
        extraRoots: Schema.array(Schema.string()).default([]).description('额外允许访问的根目录'),
        sendPresentedFiles: Schema.boolean().default(true).description('是否将 present 声明的交付文件发送到当前会话'),
        maxFiles: Schema.number().default(4).description('单轮最多投递的交付文件数'),
    }).default({
        restrictPaths: true,
        extraRoots: [],
        sendPresentedFiles: true,
        maxFiles: 4,
    }).description('附件发送配置'),
    proactiveDelivery: Schema.object({
        externalTurns: Schema.union(['off', 'c2c', 'all']).default('c2c')
            .description('非 QQ 输入（如桌面续聊）的回合是否推送到 QQ：off=不推送，c2c=仅私聊，all=私聊和群聊'),
    }).default({
        externalTurns: 'c2c',
    }).description('主动推送策略（定时任务等服务回合始终推送）'),
    modelRegistry: Schema.any().default({}).description('统一模型库（v0.22.0）：{ llm, vision, video, videoGen, voice, moderation }，每类为 [{ id, name, provider, model }] 数组；设置页「模型与提示词」统一维护，其它功能模型选择器从这里取候选项，每台机器人独立保存'),
    extras: Schema.object({
        enabled: Schema.boolean().description('已废弃并被忽略：附加工具默认全部自动加载（不再有总开关），此键仅为兼容旧配置保留'),
        tts: Schema.any().description('tts_speak 配置：{ enabled, provider, voice, tone, speed, outDir, edgeTts, fallback, autoVoice, autoVoiceMaxChars }；v0.15.0 fallback 默认 true（主引擎失败自动回退到 edge/其他已配置引擎，最多试 3 个）；autoVoice=off/c2c/all（短文本纯文字回复自动转语音条，最大 autoVoiceMaxChars 字，默认 off）'),
        bilibili: Schema.any().description('bilibili 工具配置：{ visionProvider, visionModel }'),
        paper: Schema.any().description('paper_search/paper_read 配置：{ pythonBin, cacheDir, unpaywallEmail }'),
        video: Schema.any().description('视频工具配置：{ outDir, chromePath, ffmpegPath, bgmRoot, styleRoot, python }'),
        bing: Schema.any().description('bing_search 配置：{ mkt }'),
        heartbeat: Schema.any().description('冷场主动冒泡：{ enabled, groupId, chance, quietMinutes, ... }'),
        qqface: Schema.any().description('QQ 系统表情库：{ enabled, outDir, allowNative }（随插件打包 546 条 QQ 表情档案 + 116 条官方机器人 Emoji 映射；qqface_send 返回懒拷贝到 outDir 的图片路径，默认 <cwd>/downloads/qqface。<emoji:id> 原生内嵌格式在 QQ 群聊/单聊实测不解析、只显示普通文字，allowNative 默认 false=停用原生模式、请求 native 时自动回退图片；仅频道调试时可设 allowNative=true）'),
        sticker: Schema.any().description('表情包库：{ enabled, dir, convertToGif, autoLabel, groupFolders, labelProvider, labelModel, pythonBin, maxMB }。v0.13.0：新增独立的「表情包管理模型」（labelProvider/labelModel，与 config.vision 视觉理解模型互不影响）；首次上传缺名称/情绪/场景时由该模型看图生成「画面内容（适用场合 / 表达心情）」并写进入库文件名（s<id>_<语义名>.<ext>）；GIF/BMP 先用 Pillow 取首帧转 PNG 再送给模型；convertToGif=true 或单次 convert_to_gif=true 时静态图用 Pillow 转 GIF 再入库。v0.13.1：groupFolders 默认 true，按标签（优先情绪）把图片移到同名标签文件夹（文件树：<库目录>/<标签>/<文件>），并注册 sticker_tree 工具让 AI 先找标签文件夹再找表情；相似度去重：入库前和库里表情比图（相同哈希=100%，另算 dHash+aHash 感知相似度），相似度高于 80% 时先不入库、由机器人询问用户是否保留，用户确认后带 force:true 才入库（感知哈希需要 Pillow，缺失时只做内容哈希精确去重）'),
        repair: Schema.any().description('诊断与修复（v0.17.0）：{ enabled, provider, model }；保存默认修复模型（可选），设置页最下方「诊断与修复」主题可勾选大项/子项执行诊断，修复时先诊断再自动修复，并支持修复模型参与、导出详细诊断报告到 <PLUGIN_HOME>/exports'),
        imagegen: Schema.any().description('图片生成/编辑：{ enabled, provider, baseUrl, apiKey, model, editModel, size, outDir, pythonBin, timeoutMs }'),
        asr: Schema.any().description('语音识别：{ enabled, baseUrl, apiKey, model, ffmpegPath, outDir, timeoutMs }'),
        memory: Schema.any().description('长期记忆：{ enabled, dir, maxItems, isolation }；v0.15.0 isolation 默认 true，记忆按当前 QQ 会话（group:群 / c2c:用户）隔离，只召回本会话或旧的未标范围记忆；设置页「记忆管理」可查看/编辑/删除'),
        reminder: Schema.any().description('定时提醒（v0.15.0）：{ enabled, dir, tickMs }；reminder_add / reminder_list / reminder_remove 工具，到点主动发消息到创建提醒的会话'),
        groupPolicy: Schema.any().description('群内发言策略（v0.16.0）：{ enabled, mode: normal|mention-only|random|primary, chance, cooldownSeconds, mutedGroups }'),
        groupSummary: Schema.any().description('群聊上下文摘要（v0.16.0）：{ enabled, maxMessages, inject }'),
        subscriptions: Schema.any().description('定时订阅播报（v0.16.0）：{ enabled, tickMs, dir }；支持 weather/rss/github/news'),
        security: Schema.any().description('安全与防刷（v0.16.0）：{ enabled, maxPerMinute, strangerCooldownSec, blacklist, blockedWords, blockedReply, highRiskConfirm, confirmTools, auditLog }'),
        persona: Schema.any().description('群/用户级人设与称呼（v0.16.0）：{ enabled, defaultName, defaultTone, groups, users }'),
        autoCompact: Schema.any().description('会话自动压缩（v0.16.0）：{ enabled, messageCount }'),
        retry: Schema.any().description('发送失败重试队列（v0.16.0）：{ enabled }'),
        // ── v0.18.0 新增 12 项功能配置 ──
        knowledge: Schema.any().description('知识库问答（v0.18.0）：{ enabled, chunkSize, topK, maxChars }；按机器人隔离保存在本地，支持文本/文件/网页入库，检索回答附来源'),
        webread: Schema.any().description('网页阅读与稍后读（v0.18.0）：{ enabled, maxChars, timeoutMs, autoSave }；web_read 抓正文并生成要点，可存入知识库/稍后读'),
        aiJobs: Schema.any().description('定时 AI 任务（v0.18.0）：{ enabled, tickMs, provider, model, maxHistory }；支持 cron/daily/weekly/hourly/interval，按点调用模型并发送到创建任务的会话'),
        todo: Schema.any().description('待办与任务板（v0.18.0）：{ enabled }；todo_add/list/done/update/remove/report，按机器人隔离'),
        briefing: Schema.any().description('每日简报/晨报晚报（v0.18.0）：{ enabled, time, city, newsKeywords, includeWeather, includeTodos, includeReminders, includeNews, useLlm, tickMs }；按会话定时发送一页简报'),
        groupReport: Schema.any().description('群聊智能纪要与导出（v0.18.0）：{ enabled, maxMessagesPerDay, defaultPeriod }；按群持久化消息，生成结构化纪要（议题/结论/待办/@相关人）并导出 Markdown'),
        stickerWorkshop: Schema.any().description('表情包生成工坊（v0.18.0）：{ enabled, defaultToGif, autoSave, sendByDefault }；sticker_make 串联文生图/加字/转 GIF/打标签入库'),
        voiceDialog: Schema.any().description('语音对话模式（v0.18.0）：{ enabled, autoTranscribe, autoReply, maxChars, language, replyTimeoutMs }；收到 QQ 语音自动 ASR 转写 → 模型处理 → 按配置自动 TTS 语音回复'),
        mediaInsight: Schema.any().description('音视频文件转写与摘要（v0.18.0）：{ enabled, maxMB, maxTranscriptChars }；ffmpeg+ASR 转写音视频，生成摘要/要点/近似章节时间点并导出 Markdown'),
        officeTools: Schema.any().description('办公文件工具箱（v0.18.0）：{ enabled, pythonBin, maxFiles, imageQuality }；Word/Excel/PPT/Markdown/CSV 生成，PDF 合并/拆分/提取/压缩/OCR，图片批量压缩与格式转换'),
        translate: Schema.any().description('翻译与双语群聊（v0.18.0）：{ enabled, mode, targetLang, autoInbound, autoOutbound, glossary, provider, model }；translate_text 翻译工具 + 每会话独立开关（translate_mode），支持自动翻译/双语回复与术语表'),
        decoder: Schema.any().description('「格式转换与解码」解码器（v0.52.0）：{ enabled, maxMB, imageQuality, ffmpegPath, hotFolderEnabled, hotFolderDir, hotFolderTo, qrAutoScan }；图片/SILK/MP3/WAV/文档/文本编码用内置纯 JS/WASM 开源库，不需要 pandoc/ImageMagick；FFmpeg/FFprobe 为外部安装（不随插件分发），音视频转码等需要时自动探测并在缺失时给中文指引。ffmpegPath 作为全局共享外部 FFmpeg 路径供 TTS/ASR/视频等模块共用。输出写入各机器人独立 decoder 目录，不覆盖原文件；本地转换不额外耗模型 Token'),
        pluginhub: Schema.any().description('「什么与什么」插件模块（v0.52.0）：{ enabled, registries, mirror, timeoutMs }；按机器人独立插件沙箱目录安装/管理扩展插件（npm/GitHub/压缩包/本地目录/镜像源），安装前确认、失败回滚、操作日志；仅在当前机器人沙箱内写入，不写核心程序目录'),
        usage: Schema.any().description('用量费用面板与预算告警（v0.18.0）：{ enabled, footerEnabled, footerStyle, inputPricePerM, outputPricePerM, cacheReadPricePerM, cacheWritePricePerM, dailyBudget, monthlyBudget, currency, alertTarget }；按机器人/模型/日周月统计 Token 与估算费用，超预算通知 alertTarget'),
        // v0.38.0：实用增强与安卓远程控制（设置页「实用增强与远控」统一入口）
        pro: Schema.any().description('实用增强与安卓远程控制：{ enabled, tickSeconds, calendar:{enabled,items,briefTime,remindMinutes,target,timetables:[{id,name,weekDays,periods,grid,updatedAt}],activeSchemeId}, study:{enabled,reviewTime,remind,target,words,poems}, quiet:{enabled,start,end,blockInbound,allowAdmin}, storage:{enabled,autoClean,retainDays,intervalHours,locationMode,localDir,cloudDir,syncIntervalMinutes,driveTarget}（v0.40.0：locationMode=local|cloud，localDir 本地存储根目录，cloudDir 云盘同步目录/挂载路径，syncIntervalMinutes 云盘镜像同步间隔；云盘不可用时自动回退本地，storage_sync 可手动同步；driveTarget=local|cmcloud 官方 Skill 云盘存储位置，仅确认授权且可写后启用）, bookmarks:{enabled}, collect:{enabled,members,remindHours,target}, modelGuard:{enabled,primary,fallbacks,cooldownMinutes,timeoutMs}, budget:{enabled,dailyLimit,monthlyLimit,pauseOnExceed,alertTarget}, habit:{enabled,keywords,remindTime,target}, remote:{enabled,host,port,allowShell,allowWrite,token} }'),
        // v0.39.0：效率与记忆工具箱（设置页「效率与记忆」统一入口）
        life: Schema.any().description('效率与记忆：{ enabled, tickSeconds, focus:{enabled,defaultMinutes,breakMinutes}, flashcards:{enabled,reviewTime,remind,target}, countdown:{enabled,briefTime,remindDays,target}, backup:{enabled,auto,intervalHours,keep,includeMedia,maxMB,target}, dedupe:{enabled,minSizeKB}, share:{enabled,host,port,maxExpireHours,maxDownloads} }'),
        email: Schema.any().description('邮箱接入：{ enabled, accounts, defaultAccount, maxMessages, timeoutMs }；accounts 每行一个账号：provider|email|授权码|备注名|auth|IMAP主机:端口|SMTP主机:端口'),
        hub: Schema.any().description('智能增强：{ enabled, guard:{enabled,redactPii}, collab:{enabled}, inbox:{enabled,maxFileMB}, broadcast:{enabled}, style:{enabled,maxMessages}, games:{enabled}, updater:{enabled}, imageExtract:{enabled} }'),
        pythonBin: Schema.string().description('通用 Python 可执行文件路径（默认 python / python3）'),
    }).default({}).description('可选工具与附加功能：默认全部自动加载（无总开关），例如搜索与资讯、视频与音乐、语音合成、论文检索、聊天与会话里的 Token 用量与冷场冒泡；各功能可在设置页对应主题中调整参数或单独关闭（extras.<模块>.enabled=false）'),
});
//# sourceMappingURL=config.js.map