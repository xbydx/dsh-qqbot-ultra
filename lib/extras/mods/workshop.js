/**
 * 工坊（Workshop）：《模组需求单》离线生成器
 *
 * - 模板文件内置在插件内 lib/extras/mods/templates/MOD_REQUEST.md，纯本地模板填充；
 * - 不调用任何外部模型服务、不联网、不消耗 Token（生成结果确定、即时、可复现）；
 * - 自动推导扩展点与对应权限，生成的 mod.json 草案会经过与导入一致的 validateManifest 严格校验；
 * - 若未来接入统一模型库做文案润色，也必须以本纯模板拼接结果兜底。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { MOD_ID_PATTERN, MOD_PERMISSIONS, ICON_SLOTS } from './constants.js';
import { ModError, validateManifest } from './manifest.js';
import { PLUGIN_VERSION } from '../../shared/plugin-version.js';

let cachedTemplate = null;
function loadTemplate() {
    if (!cachedTemplate) {
        cachedTemplate = readFileSync(fileURLToPath(new URL('./templates/MOD_REQUEST.md', import.meta.url)), 'utf8');
    }
    return cachedTemplate;
}

export const WORKSHOP_MOD_TYPES = {
    icon: { label: '图标包', defaultName: '星光图标包' },
    tab: { label: '新增选项卡', defaultName: '灵感卡片选项卡' },
    theme: { label: '主题色系', defaultName: '极光柔雾主题' },
    mixed: { label: '综合模组', defaultName: '综合美化模组' },
};

function hash8(text) {
    return createHash('sha256').update(String(text)).digest('hex').slice(0, 8);
}

export function normalizeModId(raw, modType, fallbackSeed) {
    const s = String(raw || '').trim().toLowerCase();
    if (s) {
        const kebab = s.replace(/[\s_]+/g, '-');
        if (!MOD_ID_PATTERN.test(kebab)) throw new ModError('WORKSHOP_ID', '模组 ID 只能包含小写字母、数字和连字符，长度为 2~64 位且以字母或数字开头（例如 starry-avatar-pack）');
        return kebab;
    }
    const ascii = String(fallbackSeed || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    const prefix = ascii.length >= 2 && /^[a-z]/.test(ascii) ? ascii.slice(0, 40) : `mod-${modType}`;
    return `${prefix}-${hash8(fallbackSeed || String(Date.now())).slice(0, 6)}`;
}

export function detectIconSlots(text) {
    const found = [];
    for (const slot of Object.keys(ICON_SLOTS)) {
        if (String(text).includes(slot)) found.push(slot);
    }
    const rules = [
        ['头像', 'bot-avatar'], ['avatar', 'bot-avatar'],
        ['品牌', 'sidebar-logo'], ['侧栏', 'sidebar-logo'], ['logo', 'sidebar-logo'],
        ['接入', 'nav-access'], ['模型', 'nav-model'],
        ['模组', 'nav-mods'], ['mod', 'nav-mods'],
        ['备份', 'nav-backup'], ['表情', 'emoji-badge'], ['emoji', 'emoji-badge'],
    ];
    for (const [kw, slot] of rules) {
        if (String(text).toLowerCase().includes(kw) && !found.includes(slot)) found.push(slot);
    }
    return found;
}

export function generateModRequest(input = {}, options = {}) {
    const pluginVersion = options.pluginVersion || PLUGIN_VERSION;
    const userText = String(input.description || '').trim();
    if (!userText) throw new ModError('WORKSHOP_INPUT', '请先填写「你想要的模组」描述文字');
    if (userText.length > 8000) throw new ModError('WORKSHOP_INPUT', '模组描述请控制在 8000 字以内');
    const modType = WORKSHOP_MOD_TYPES[input.modType] ? input.modType : 'icon';
    const typeSpec = WORKSHOP_MOD_TYPES[modType];
    const modName = String(input.modName || '').trim().slice(0, 80) || typeSpec.defaultName;
    const author = String(input.author || '').trim().slice(0, 80) || '模组作者（请填写你的名字或昵称）';
    const targets = String(input.targets || '').trim().slice(0, 2000);
    const version = String(input.version || '').trim() || '1.0.0';
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new ModError('WORKSHOP_VERSION', '版本号格式应为 x.y.z（例如 1.0.0）');

    const modId = normalizeModId(input.modId, modType, `${modName}-${userText.slice(0, 80)}`);
    const detectedSlots = detectIconSlots(`${targets}\n${userText}`);
    const targetSlots = detectedSlots.length ? detectedSlots.slice(0, 7) : ['bot-avatar', 'nav-mods'];

    const permissions = [];
    const contributes = {};
    const features = [];
    const extLines = [];
    const fileRows = [{ path: 'mod.json', desc: '模组清单（放在 zip 根目录第一层）' }];
    const iconSpecRows = [];
    const dirs = new Set();

    const addIconContrib = () => {
        contributes.icons = {};
        for (const slot of targetSlots) {
            const rel = `icons/${slot}.svg`;
            contributes.icons[slot] = rel;
            const sp = ICON_SLOTS[slot];
            dirs.add('icons/');
            fileRows.push({ path: rel, desc: `槽位「${slot}」(${sp.label}) 图标文件` });
            iconSpecRows.push(`| \`${slot}\` | \`${rel}\` | ${sp.label}（${sp.target}） | ${sp.width}×${sp.height} px（允许 16~1024 px） | png / svg / webp，单张 ≤ 2 MB |`);
        }
        features.push(`提供 ${targetSlots.length} 个图标槽位的覆盖图标：${targetSlots.map((s) => `「${s}」`).join('、')}，全部替换文件放入 icons/ 目录并在 contributes.icons 中按槽位名声明。`);
        features.push('玩家在模组详情页可对每张图标单独开关、替换本地新图标或恢复默认；支持同槽位冲突优先级提示。');
        extLines.push('- `icons`：图标包扩展（按命名规范覆盖指定槽位图标；支持预览、单项开关、手动替换与恢复默认）');
        if (!permissions.includes('icons.override')) permissions.push('icons.override');
    };

    const buildTabAndSettings = () => {
        dirs.add('tabs/');
        const greeting = (targets || userText).replace(/\s+/g, ' ').slice(0, 60) || '欢迎使用我的自定义模组选项卡';
        const settingsFields = [
            { key: 'headline', label: '卡片主标题', type: 'string', default: modName, help: '显示在模组新增选项卡顶部的标题文本' },
            { key: 'showTips', label: '显示使用小贴士', type: 'boolean', default: true, help: '关闭后不显示提示说明块' },
            { key: 'accentStyle', label: '强调风格', type: 'select', default: 'soft', options: [{ value: 'soft', label: '柔和浅色' }, { value: 'classic', label: '经典纯白' }] },
        ];
        contributes.settings = { title: `${modName} 配置`, fields: settingsFields };
        contributes.tabs = [{
            id: `${modId.slice(0, 20).replace(/-$/, '') || 'custom'}-tab`,
            title: modName.slice(0, 18),
            description: '由模组声明式配置驱动的新增设置页选项卡',
            blocks: [
                { type: 'markdown', content: `## ${modName}\n\n来自玩家描述：${userText.replace(/\s+/g, ' ').slice(0, 160)}\n\n该选项卡完全通过 \`contributes.tabs\` 声明式渲染，不执行任何脚本。` },
                { type: 'notice', text: greeting },
                { type: 'kv', items: [{ label: '提供方模组', value: modName }, { label: '数据存储', value: '模组独立 settings.json，不写入核心配置' }] },
                { type: 'setting', key: 'headline' },
                { type: 'setting', key: 'showTips' },
                { type: 'setting', key: 'accentStyle' },
            ],
        }];
        const sampleMd = `docs/使用说明.md`;
        dirs.add('docs/');
        fileRows.push({ path: sampleMd, desc: '模组使用与回滚说明（Markdown 纯文本）' });
        fileRows.push({ path: 'tabs/README.md', desc: '选项卡文案说明备份（可选，Markdown 文档）' });
        features.push(`新增一个名为「${modName.slice(0, 18)}」的设置页选项卡（顶部导航出现独立入口），展示说明文案、键值信息与配置项表单。`);
        features.push('提供 3 个模组自有配置项（文本 headline、开关 showTips、下拉 accentStyle），值保存在模组独立 settings.json 中，可随时修改且不影响核心配置。');
        extLines.push('- `tabs`：新增设置页选项卡扩展（声明式内容块：markdown / text / kv / notice / link(https) / setting 引用）');
        extLines.push('- `settings`：模组自己的配置项扩展（支持 string / number / boolean / select，独立存储）');
        if (!permissions.includes('tabs.add')) permissions.push('tabs.add');
        if (!permissions.includes('settings.own')) permissions.push('settings.own');
    };

    const addThemeContrib = () => {
        dirs.add('themes/');
        contributes.themes = [
            { id: `${modId.slice(0, 20).replace(/-$/, '') || 'aurora'}-sky`, name: `${modName} · 晨雾蓝`, description: '低饱和雾蓝 + 清透青绿，延续 Material 3 Expressive 浅色底', vars: { '--imqb-accent-1': '#0B57D0', '--imqb-accent-2': '#0F766E', '--imqb-accent-3': '#3B82F6', '--imqb-accent-container': '#E8F0FE', '--imqb-accent-on-container': '#0B3B8C', '--imqb-halo-rgb': '11, 87, 208' } },
            { id: `${modId.slice(0, 20).replace(/-$/, '') || 'aurora'}-mint`, name: `${modName} · 薄荷青`, description: '清透薄荷绿，主按钮纯色无渐变', vars: { '--imqb-accent-1': '#0F766E', '--imqb-accent-2': '#0D9488', '--imqb-accent-3': '#14B8A6', '--imqb-accent-container': '#E6F6F3', '--imqb-accent-on-container': '#0A4A44', '--imqb-halo-rgb': '15, 118, 110' } },
        ];
        fileRows.push({ path: `themes/${contributes.themes[0].id}.json`, desc: '主题色板变量说明备份（JSON，与 contributes.themes 一致）' });
        features.push('提供 2 套可选主题色系（晨雾蓝 / 薄荷青），仅覆盖白名单内的主题色与光晕变量；玩家在详情页点击「应用模组主题」后才生效，可一键恢复默认主题。');
        extLines.push('- `themes`：主题色系扩展（只允许白名单 CSS 变量：--imqb-accent-1/2/3、--imqb-accent-container/on-container、--imqb-halo-rgb）');
        if (!permissions.includes('theme.extend')) permissions.push('theme.extend');
    };

    if (modType === 'icon') addIconContrib();
    else if (modType === 'tab') buildTabAndSettings();
    else if (modType === 'theme') addThemeContrib();
    else { addIconContrib(); buildTabAndSettings(); addThemeContrib(); }

    if (!permissions.includes('storage.own')) permissions.push('storage.own');
    fileRows.push({ path: 'README.md', desc: '模组介绍、截图说明与安装方法（可选但推荐）' });
    fileRows.push({ path: 'locales/zh-CN.json', desc: '简体中文界面文案（可选，多语言本地化）' });
    dirs.add('locales/');

    const summary = userText.replace(/\s+/g, ' ').slice(0, 120);
    const draftManifest = {
        id: modId,
        name: modName,
        version,
        author,
        description: summary,
        minPluginVersion: pluginVersion,
        license: 'MIT',
        permissions,
        contributes,
    };
    // 草案必须自己先通过严格的导入清单校验（权限与扩展点一致、字段合法）
    validateManifest(draftManifest, { pluginVersion });

    const permTable = [
        '| 权限标识 | 名称 | 风险等级 | 本模组为什么申请它 |',
        '| --- | --- | --- | --- |',
        ...permissions.map((p) => {
            const spec = MOD_PERMISSIONS[p];
            return `| \`${p}\` | ${spec.label} | ${spec.riskLabel} | ${spec.description} |`;
        }),
    ].join('\n');

    const treeLines = ['```text', `${modId}-${version}.zip`, '├── mod.json'];
    const sortedDirs = Array.from(dirs).sort();
    sortedDirs.forEach((d, i) => {
        const isLast = i === sortedDirs.length - 1 && !fileRows.some((f) => f.path === 'README.md');
        const branch = isLast ? '└── ' : '├── ';
        treeLines.push(`${branch}${d}`);
        const inside = fileRows.filter((f) => f.path.startsWith(d));
        inside.forEach((f, j) => {
            const subLast = j === inside.length - 1;
            treeLines.push(`${isLast ? '    ' : '│   '}${subLast ? '└── ' : '├── '}${f.path.slice(d.length)}`);
        });
    });
    treeLines.push('└── README.md', '```');

    const featuresMd = features.map((f, i) => `${i + 1}. ${f}`).join('\n') + '\n' + [
        `6. 所有数据仅存放在模组独立目录与模组 settings.json 内${permissions.includes('storage.own') ? '（已声明 storage.own，将创建独立 mods-data 目录）' : ''}，绝不写入插件核心 cordis.patch.yml 或其他机器人的隔离数据。`,
        '7. 支持启用/停用、卸载、同 ID 更新与冲突提示、历史版本回滚（至少保留最近 1 次升级前快照）。',
    ].join('\n');

    const iconSpecsMd = iconSpecRows.length
        ? [
            '| 槽位名（Slot） | 模组内文件路径 | 覆盖目标 | 推荐尺寸 | 格式与大小限制 |',
            '| --- | --- | --- | --- | --- |',
            ...iconSpecRows,
            '\n> 未声明的槽位即使放了同名文件也不会覆盖界面；同一槽位若被多个已启用模组覆盖，按 `priority`（如有）与更新时间决定优先级，插件详情页会显示冲突提示。手动在详情页替换的图标优先于模组自带图标。',
        ].join('\n')
        : '本模组类型不声明 `contributes.icons`（如需附带图标包效果，请改用「图标包」或「综合」类型，或在模组中增加图标槽位声明并申请 `icons.override` 权限）。若附赠静态资源，请放入 `assets/` 并在 `contributes.assets` 中声明后申请 `assets.read` 权限。';

    const acceptance = [
        `- [ ] 压缩包名为 \`${modId}-${version}.zip\`，zip 第一层直接是 \`mod.json\`（多套一层外层文件夹视为不合格）。`,
        `- [ ] \`mod.json\` 符合 \`mod.schema.json\`（Draft 2020-12）：id=\`${modId}\`，version=\`${version}\`，minPluginVersion=\`${pluginVersion}\`。`,
        `- [ ] 包含且仅包含 \`permissions\` 声明的权限：${permissions.map((p) => `\`${p}\``).join('、')}，且扩展点与权限一一对应，未多申请权限。`,
        '- [ ] 压缩包内不含任何 `.js`/`.ts`/`.py`/`.sh`/`.exe`/`.html` 脚本或可执行文件，不含 `..` 路径穿越、绝对路径或符号链接，总大小与文件数未超限制（文件数 ≤ 500、解压后 ≤ 120 MB、单 zip ≤ 40 MB）。',
        '- [ ] 在 dsh-qqbot-ultra「设置 → 模组与工坊 → 导入模组」中能成功解析预览，逐项勾选权限确认后安装启用成功，模组卡片显示正确图标、名称、版本与作者。',
        ...features.slice(0, 4).map((f) => `- [ ] 功能验证：${f}`),
        '- [ ] 权限撤销验证：在模组详情页撤销任一已授予权限后，对应扩展效果立即消失，无需卸载模组；重新授权后恢复。',
        '- [ ] 视觉与兼容：延续 Material 3 Expressive / 流光溢彩白底细描边风格，主按钮纯色蓝（#0B57D0）或纯绿、无按钮渐变，不引用任何外部 CDN 或网络图片；窄屏 390px 下选项卡与详情弹窗无横向溢出。',
        '- [ ] 更新与回滚：同 id 导入更高版本时提示更新与图标冲突；升级后点击「回滚到上一版本」能恢复旧版文件与图标。',
    ].join('\n');

    const agentInstructions = [
        `你是一名熟悉 dsh-qqbot-ultra「模组（Mod）体系」的资深工程师。请严格依据官方开源规范仓库 **\`dsh-qqbot-ultra-skin\`**（与 dsh-qqbot-ultra 同一 GitHub 账号 \`xbydx\` 下的 \`dsh-qqbot-ultra-skin\` 仓库）中的规范产出**可直接导入插件**的 zip 模组包。`,
        '',
        '### 必读规范（编码前先打开核对）',
        '1. `MOD_SPEC.md`：压缩包目录结构、根目录白名单（`mod.json`、`README.md`、`icons/`、`themes/`、`tabs/`、`assets/`、`docs/`、`locales/`）与 `mod.json` 字段约束。',
        '2. `mod.schema.json`：用 JSON Schema 校验器（如 `ajv` 或 Python `jsonschema`）对生成的 `mod.json` 做校验，必须零错误通过。',
        '3. `ICON_SPEC.md`：图标槽位命名、推荐尺寸、格式、覆盖优先级与冲突处理规则（如本需求单涉及图标）。',
        '4. `TABS_SPEC.md`：选项卡与声明式 blocks、settings 字段声明规范（如本需求单涉及新增选项卡）。',
        '5. `PERMISSIONS.md`：权限清单、风险说明与「扩展点 ↔ 必需权限」映射表，禁止申请多余权限。',
        '',
        '### 硬性安全约束（违反任意一条都会导致导入被拒）',
        '- **只产出声明式模组**：严禁在压缩包内写入或引用任何可执行代码（`.js`、`.mjs`、`.cjs`、`.ts`、`.py`、`.sh`、`.bat`、`.ps1`、`.exe`、`.wasm`、`.html` 等一律禁止），禁止动态执行代码逻辑，禁止内嵌可联网加载的脚本或 iframe。',
        '- **路径安全**：所有条目使用相对路径，禁止 `..`、反斜杠、`/` 开头路径、盘符路径与符号链接；不要把所有文件多套一层与模组 id 同名的外层文件夹——`mod.json` 必须位于 zip 根目录。',
        '- **离线自包含**：所有图标与资源文件必须真实生成在压缩包目录内（不要只写外链 URL）；不引用任何外部 CDN、在线图片或外部字体。',
        '- **图标真实可用**：用 SVG 编写矢量图标（确保纯静态、无 `<script>`、无 `on*=` 事件、无 `foreignObject` 和外部 `href`），或用代码绘制 PNG 图标（RGBA 透明底、尺寸符合第 5 节推荐尺寸）；生成后用文件大小/头字节自检确认非空非损坏。',
        '',
        '### 交付步骤',
        `1. 在独立工作目录创建 \`${modId}/\` 文件夹，按第 4 节目录结构摆放文件，并将第 4.3 节 \`mod.json\` 草案补全为最终清单（保持 id、permissions、contributes 严格一致，不得遗漏草案已列功能）。`,
        '2. 逐项实现第 2.3 节功能清单，确保 `contributes.tabs[].blocks` 中 `setting` 块的 `key` 都在 `contributes.settings.fields` 中存在，URL 一律使用 `https://`。',
        '3. 编写 `README.md`（说明功能、预览图位置、安装步骤、权限用途与回滚方式）和 `docs/` 说明文件。',
        `4. 使用压缩工具（Python \`zipfile\` 或 \`fflate\`）将 \`${modId}/\` **里面的内容**打包为 \`${modId}-${version}.zip\`（确认 zip 根目录含 \`mod.json\`）。`,
        '5. 自检（必须执行并给出结果）：',
        `   - 运行脚本校验 zip 内 \`mod.json\` 通过 \`mod.schema.json\` 且满足权限-扩展点一致性；`,
        '   - 列出 zip 全部条目名，确认无黑名单扩展名、无 `..`、无嵌套压缩包、总文件数 ≤ 500；',
        `   - 输出最终交付文件 \`${modId}-${version}.zip\` 的完整路径、SHA-256 与文件大小。`,
        '6. 最后告知用户：「回到 dsh-qqbot-ultra 设置页 → 模组与工坊 → 已安装模组 → 导入模组，选择该 zip，核对权限后确认安装即可」。',
        '',
        `（本指令由 dsh-qqbot-ultra v${pluginVersion} 模组工坊生成；模板文件：lib/extras/mods/templates/MOD_REQUEST.md）`,
    ].join('\n');

    const replacements = {
        MOD_NAME: modName,
        MOD_ID: modId,
        MOD_VERSION: version,
        AUTHOR: author,
        MIN_PLUGIN_VERSION: pluginVersion,
        MOD_TYPE_LABEL: `${typeSpec.label}（${modType}）`,
        SUMMARY: summary,
        USER_QUOTE: userText.replace(/\n+/g, '\n> '),
        TARGETS_TEXT: targets ? targets.split(/\n+/).map((l) => `- ${l.replace(/^[-*]\s*/, '')}`).join('\n') : '（玩家未额外指定目标图标/功能，已按模组类型与原始描述自动匹配上方默认目标，可在下方清单基础上自行增删。）',
        FEATURES_MD: featuresMd,
        EXTENSIONS_MD: extLines.join('\n'),
        PERMISSIONS_MD: permTable,
        TREE_BLOCK: treeLines.join('\n'),
        FILES_MD: ['| 文件路径 | 说明 |', '| --- | --- |', ...fileRows.map((f) => `| \`${f.path}\` | ${f.desc} |`)].join('\n'),
        MOD_JSON_DRAFT: JSON.stringify(draftManifest, null, 2),
        ICON_SPECS_MD: iconSpecsMd,
        ACCEPTANCE_MD: acceptance,
        AGENT_INSTRUCTIONS: agentInstructions,
    };

    const markdown = loadTemplate().replace(/\{\{([A-Z0-9_]+)\}\}/g, (full, key) => Object.prototype.hasOwnProperty.call(replacements, key) ? String(replacements[key]) : full);
    const now = new Date().toISOString();
    return {
        id: `${Date.now()}-${hash8(markdown.slice(0, 200)).slice(0, 6)}`,
        modId,
        title: `模组需求单 · ${modName}（${typeSpec.label}）`,
        createdAt: now,
        inputs: { description: userText, modType, modName, modId, author, targets, version },
        markdown,
        draftManifest,
        mode: 'template-offline',
    };
}
