/**
 * dsh-qqbot-ultra 模组（Mod）体系 — 常量、权限目录与图标槽位目录
 *
 * 原则：
 * - 仅支持声明式模组（mod.json + 白名单静态资源），压缩包内禁止任何可执行脚本/代码；
 * - 模组文件、配置与独立存储全部位于 <PLUGIN_HOME>/mods 与 <PLUGIN_HOME>/mods-data，
 *   绝不写入核心 cordis.patch.yml、机器人注册表或多机器人数据目录。
 */

export const MODS_RPC_ENDPOINT = 'dsh-qqbot/mods';

export const MOD_LIMITS = {
    maxZipBytes: 40 * 1024 * 1024,          // 单个上传 zip 最大 40 MB（压缩后）
    maxUncompressedBytes: 120 * 1024 * 1024, // 解压后总字节数上限 120 MB（防压缩炸弹）
    maxFiles: 500,                           // zip 内有效文件条目数上限
    maxManifestBytes: 256 * 1024,            // mod.json 最大 256 KB
    maxIconBytes: 2 * 1024 * 1024,           // 单张图标最大 2 MB
    maxAssetBytes: 20 * 1024 * 1024,         // 单个 asset 最大 20 MB
    minIconDim: 16,                          // 位图最小边长（px）
    maxIconDim: 1024,                        // 位图最大边长（px）
    maxSnapshots: 3,                         // 每个模组最多保留 3 个历史版本快照（用于回滚）
    maxWorkshopHistory: 20,                  // 工坊最近生成记录上限
    previewTtlMs: 10 * 60 * 1000,            // 导入预览缓存有效期（10 分钟）
};

export const MOD_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;
export const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
export const TAB_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,40}$/;
export const SETTING_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9]{0,40}$/;
export const SETTING_TYPES = ['string', 'number', 'boolean', 'select'];

/** 模组压缩包内允许出现的顶层文件/目录（其余一律拒绝，确保只有声明式内容） */
export const ALLOWED_ROOT_FILES = ['mod.json', 'README.md'];
export const ALLOWED_ROOT_DIRS = ['icons', 'themes', 'tabs', 'assets', 'docs', 'locales'];

/** 严禁出现在模组压缩包中的脚本 / 可执行文件 / 嵌套压缩包扩展名 */
export const FORBIDDEN_EXTENSIONS = [
    '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts',
    '.py', '.pyc', '.pyo', '.pyw', '.rb', '.pl', '.php', '.lua', '.sh', '.bash', '.zsh',
    '.bat', '.cmd', '.ps1', '.psm1', '.vbs', '.vbe', '.wsf', '.hta',
    '.exe', '.msi', '.dll', '.so', '.dylib', '.wasm', '.com', '.scr', '.cpl',
    '.jar', '.class', '.apk', '.dmg', '.deb', '.rpm',
    '.zip', '.7z', '.rar', '.tar', '.gz', '.tgz',
    '.html', '.htm', '.xhtml', '.shtml',
];

export const ICON_EXTENSIONS = ['.png', '.svg', '.webp'];

/** 图标槽位规范（与 ICON_SPEC.md 一致；尺寸为推荐尺寸，PNG/WebP 允许范围内任意尺寸但会给出提醒） */
export const ICON_SLOTS = {
    'bot-avatar': { label: '机器人头像', target: '顶部机器人切换器与画廊卡片头像', width: 128, height: 128 },
    'sidebar-logo': { label: '品牌图标', target: '模组面板品牌图标 / 顶部品牌位', width: 64, height: 64 },
    'nav-access': { label: '栏目图标 · 接入与绑定', target: '「接入与绑定」主题卡片标题前图标', width: 48, height: 48 },
    'nav-model': { label: '栏目图标 · 模型与提示词', target: '「模型与提示词」主题卡片标题前图标', width: 48, height: 48 },
    'nav-mods': { label: '栏目图标 · 模组与工坊', target: '「模组与工坊」主题卡片标题前图标', width: 48, height: 48 },
    'nav-backup': { label: '栏目图标 · 备份和恢复', target: '「备份和恢复」主题卡片标题前图标', width: 48, height: 48 },
    'emoji-badge': { label: '表情徽章图标', target: '模组详情与表情包相关面板装饰徽章', width: 128, height: 128 },
};

/** 主题扩展点允许覆盖的 CSS 变量白名单（严格限制，防 CSS 注入） */
export const THEME_VAR_WHITELIST = {
    '--imqb-accent-1': { label: '主题主色', format: 'hex' },
    '--imqb-accent-2': { label: '主题辅色', format: 'hex' },
    '--imqb-accent-3': { label: '主题点缀色', format: 'hex' },
    '--imqb-accent-container': { label: '选中容器底色', format: 'hex' },
    '--imqb-accent-on-container': { label: '选中容器文字色', format: 'hex' },
    '--imqb-halo-rgb': { label: '悬停光晕 RGB（R, G, B）', format: 'rgb' },
};

/** 权限目录（含义、风险等级与说明同步写进 PERMISSIONS.md） */
export const MOD_PERMISSIONS = {
    'icons.override': {
        label: '覆盖界面图标',
        risk: 'medium',
        riskLabel: '中风险（改变界面观感）',
        description: '使用模组 icons/ 目录内的图标替换机器人头像、栏目图标或表情徽章（仅在设置页界面生效，不覆盖磁盘上的原始文件；可随时单项开关或恢复默认）。',
        extensionPoint: 'icons',
    },
    'tabs.add': {
        label: '新增设置页选项卡',
        risk: 'medium',
        riskLabel: '中风险（增加导航入口）',
        description: '在设置页顶部新增模组声明的选项卡，渲染文本/Markdown 说明、键值说明、HTTPS 链接与模组自有配置项；选项卡内容全部为声明式渲染，不执行代码。',
        extensionPoint: 'tabs',
    },
    'theme.extend': {
        label: '扩展主题色系',
        risk: 'low',
        riskLabel: '低风险',
        description: '注册模组主题色板，并允许在你手动点击「应用模组主题」时覆盖白名单内的界面主题色与光晕色变量（只改颜色，不改布局）。',
        extensionPoint: 'themes',
    },
    'settings.own': {
        label: '读写模组独立配置',
        risk: 'low',
        riskLabel: '低风险',
        description: '允许按模组声明的 settings 字段读写该模组自己的配置值，保存在模组独立目录 settings.json 中，与插件核心配置和其他模组配置隔离。',
        extensionPoint: 'settings',
    },
    'assets.read': {
        label: '预览与导出模组静态资源',
        risk: 'low',
        riskLabel: '低风险',
        description: '允许在模组详情页预览或导出模组 assets/ 目录内声明的图片/文本等静态资源；资源只在本地读取，不自动上传。',
        extensionPoint: 'assets',
    },
    'storage.own': {
        label: '使用模组独立存储空间',
        risk: 'low',
        riskLabel: '低风险',
        description: '为该模组分配专属独立存储目录 <数据根>/mods-data/<模组id>/，不与任何其他模组、机器人记忆、表情包库或核心配置共用目录。',
        extensionPoint: null,
    },
};

export const PERMISSION_IDS = Object.keys(MOD_PERMISSIONS);
export const CONTRIBUTION_KEYS = ['icons', 'tabs', 'themes', 'settings', 'assets'];

export const BLOCK_TYPES = ['markdown', 'text', 'kv', 'notice', 'link', 'setting'];

/** 图标槽位优先级说明：手动替换 > 模组图标 > 插件默认 */
export const ICON_PRIORITY_NOTE = '生效优先级：详情页手动替换图标 > 已启用模组 icons 覆盖（同槽位多模组冲突时，priority 数值大者胜，相同 priority 时后安装者胜）> 插件默认图标';
