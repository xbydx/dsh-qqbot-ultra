/**
 * 诊断与修复目录（v0.17.0）。
 * 大项（分类）→ 小项（可单独勾选的检查/修复项）。
 * 每个小项：id, label, description, repairable（是否提供自动修复）, mode: 'auto'|'model'|'manual'（auto=内置修复；model=可配合修复模型；manual=仅给建议）。
 */
export const REPAIR_CATALOG = [
    {
        id: 'env',
        title: '环境与依赖',
        subtitle: 'Node / 内置图片库 / 外部 FFmpeg（需自行安装）/ 内置 msedge-tts / Python(可选·仅移动云盘) / 数据目录权限',
        icon: '🧰',
        items: [
            { id: 'env.node', label: 'Node.js 运行环境', description: '检查 Node 版本是否满足 >= 20（插件与 fetch/定时器依赖）。', repair: 'manual' },
            { id: 'env.python', label: 'Python 3.10+（可选·仅中国移动云盘）', description: '检查 Python 是否可用且版本 >= 3.10；仅中国移动云盘官方 CLI 需要，其余格式转换/解码/办公/表情包/视频/OCR 能力已全部内置，不再依赖 Python。', repair: 'manual' },
            { id: 'env.pillow', label: '内置图片处理库（jimp / webp-wasm / gifenc）', description: '检查随插件内置的图片处理库是否可加载（已替代 Python Pillow，无需安装 Pillow）。', repair: 'manual' },
            { id: 'env.ffmpeg', label: '外部 FFmpeg / FFprobe', description: '检查本机外部安装的 ffmpeg / ffprobe 是否可用（音视频转码、抽音轨、探测；不再随插件内置，缺失时按中文指引安装）。', repair: 'manual' },
            { id: 'env.edge_tts', label: '内置 Edge 语音合成（msedge-tts）', description: '检查随插件内置的 msedge-tts 纯 JS 库是否可加载（无需 edge-tts 命令或 Python）。', repair: 'manual' },
            { id: 'env.storage', label: '插件数据目录可写', description: '检查插件根目录与 exports 导出目录是否存在且可写；缺失可自动创建。', repair: 'auto' },
        ],
    },
    {
        id: 'config',
        title: '配置完整性与模型',
        subtitle: '凭据、回复/语音/群策略/安全参数、权限预设、模型成对配置',
        icon: '⚙️',
        items: [
            { id: 'config.credentials', label: 'QQ 机器人凭据', description: '检查 appId / appSecret 是否已配置且不是占位文字（凭据无法自动生成，需重新绑定或填写）。', repair: 'manual' },
            { id: 'config.reply', label: '回复与分页参数', description: '检查分条数量、条间停顿、分页开关等取值是否在合法范围内；越界会自动修正。', repair: 'auto' },
            { id: 'config.autoVoice', label: '自动语音回复', description: '检查 autoVoice 模式（off/c2c/all）与字数上限（10~300）；非法值自动修正。', repair: 'auto' },
            { id: 'config.tts', label: '语音合成配置', description: '检查默认引擎、语速、格式、语气与缓存开关是否合法；非法值自动修正。', repair: 'auto' },
            { id: 'config.groupPolicy', label: '群发言策略配置', description: '检查模式枚举、抢答概率、冷却秒数与禁言群格式；越界会自动修正。', repair: 'auto' },
            { id: 'config.security', label: '安全与防刷配置', description: '检查每分钟上限、陌生人延迟、黑名单/敏感词/高危确认工具格式；越界会自动修正。', repair: 'auto' },
            { id: 'config.permissions', label: '权限预设配置', description: '检查权限模式、三档等级与权限项 id 是否合法；未知项自动剔除、缺失档位补齐。', repair: 'auto' },
            { id: 'config.models', label: '模型成对配置', description: '检查视觉模型、表情包管理模型、修复模型是否 provider/model 成对填写；只填一半会自动清空。', repair: 'auto' },
            { id: 'config.dirs', label: '自定义目录配置', description: '检查表情包/记忆/提醒/语音输出/订阅的自定义目录是否合法可写；路径指向文件或不存在父目录时自动恢复默认目录。', repair: 'auto' },
        ],
    },
    {
        id: 'data',
        title: '数据文件与目录',
        subtitle: '表情包索引、记忆、提醒、订阅、重试队列、人设、语音偏好、临时文件',
        icon: '🗂️',
        items: [
            { id: 'data.dirs', label: '各模块数据目录', description: '检查并按需创建 bot 独立的 stickers/memory/reminders/tts/subscriptions/retry/persona/audit 目录。', repair: 'auto' },
            { id: 'data.stickerIndex', label: '表情包索引文件', description: '检查 index.json 是否为合法 JSON；损坏时备份原文件并重建可用索引。', repair: 'auto' },
            { id: 'data.memory', label: '记忆文件 memory.json', description: '检查记忆文件 JSON 是否完整；损坏时备份并重置为空记忆。', repair: 'auto' },
            { id: 'data.reminders', label: '定时提醒数据', description: '检查 reminders.json 是否合法；损坏时备份并保留空列表（避免提醒服务启动失败）。', repair: 'auto' },
            { id: 'data.subscriptions', label: '定时订阅数据', description: '检查 subscriptions.json 是否合法；损坏时备份并重置为空列表。', repair: 'auto' },
            { id: 'data.retry', label: '发送重试队列', description: '检查 retry/queue.json 是否合法；损坏时备份并重置为空队列。', repair: 'auto' },
            { id: 'data.persona', label: '人设覆盖数据', description: '检查 persona/personas.json 是否合法；损坏时备份并重置。', repair: 'auto' },
            { id: 'data.voicePrefs', label: '语音偏好数据', description: '检查 tts/voice-prefs.json 是否合法；损坏时备份并重置。', repair: 'auto' },
            { id: 'data.tmpFiles', label: '残留临时文件', description: '检查各数据目录与下载目录里超过 24 小时的 .tmp 临时文件并清理。', repair: 'auto' },
        ],
    },
    {
        id: 'sticker',
        title: '表情包库',
        subtitle: '索引与文件一致性、孤立文件、重复条目、标签文件夹',
        icon: '🖼️',
        items: [
            { id: 'sticker.missingFiles', label: '索引指向缺失文件', description: '检查表情包索引里记录的文件是否真实存在；缺失条目可自动清理。', repair: 'auto' },
            { id: 'sticker.orphanFiles', label: '目录里未入库的图片', description: '检查表情包目录/标签子目录里有图片但索引里没有条目；自动补登记（未命名，不覆盖已有标签）。', repair: 'auto' },
            { id: 'sticker.duplicateEntries', label: '重复索引条目', description: '检查多个条目指向同一文件或同 id 重复；自动去重保留第一条。', repair: 'auto' },
            { id: 'sticker.library', label: '表情包库概况', description: '统计表情包数量、体积、已打标签比例与标签文件夹分布（只读诊断）。', repair: 'manual' },
        ],
    },
    {
        id: 'runtime',
        title: '运行状态与任务',
        subtitle: '重试积压、订阅失败、提醒异常、审计日志、导出目录',
        icon: '📈',
        items: [
            { id: 'runtime.retryBacklog', label: '发送重试积压', description: '检查重试队列里已失败达到上限或超过 7 天的僵尸消息并清理。', repair: 'auto' },
            { id: 'runtime.subscriptionErrors', label: '订阅推送失败记录', description: '检查带 lastError 的订阅任务；可清除错误并重新排期（1 分钟后重试）。', repair: 'auto' },
            { id: 'runtime.reminderErrors', label: '提醒任务异常', description: '检查提醒文件中的非法条目（缺 id/文本/时间或时间戳非法）；可清理非法条目。', repair: 'auto' },
            { id: 'runtime.auditLog', label: '审计与修复日志', description: '检查 audit.jsonl 与 repair/journal.jsonl 是否可写、体积是否过大。', repair: 'manual' },
            { id: 'runtime.exportsDir', label: '诊断报告导出目录', description: '检查 exports 目录是否可写；缺失可自动创建。', repair: 'auto' },
        ],
    },
];

export const ALL_REPAIR_ITEMS = REPAIR_CATALOG.flatMap((cat) => cat.items.map((it) => ({ ...it, categoryId: cat.id, categoryTitle: cat.title, icon: cat.icon })));

export function findRepairItem(id) {
    return ALL_REPAIR_ITEMS.find((it) => it.id === id) ?? null;
}

export function categoryOfItem(id) {
    for (const cat of REPAIR_CATALOG) {
        if (cat.items.some((it) => it.id === id)) return cat;
    }
    return null;
}