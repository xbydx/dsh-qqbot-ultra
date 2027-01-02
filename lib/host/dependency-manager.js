/**
 * 运行环境与依赖管理（v0.51.0）。
 *
 * 目标：把插件全部功能依赖逐个列清，标明「内置 / 需外部安装 / 第三方服务」与当前是否就绪；
 *  - 内置依赖随插件安装（package.json dependencies + 内置脚本），无需用户操作；
 *  - 外部依赖（Python 包、系统命令）绝不静默安装，必须由用户在设置页确认框中确认后才执行；
 *  - 第三方服务只检查配置状态，不下载、不安装、不代替用户做启用决策。
 */
import { existsSync, readFileSync, readdirSync, mkdirSync, mkdtempSync, writeFileSync, rmSync, cpSync, statSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from '../process/child-processes.js';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { resolveBotDataDir } from '../shared/bot-storage.js';
import { parseEmailAccounts } from '../extras/hub/mail.js';
import { resolveFfmpegPath, resolveFfprobePath, resolveRclonePath, findManagedChrome, probeTool, managedToolsDir, ffmpegInstallHint } from '../shared/runtime-tools.js';
import { unzipSync } from 'fflate';

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = dirname(dirname(HERE));
const requireFromHere = createRequire(import.meta.url);

export const DEPENDENCY_GROUPS = [
    { id: 'bundled', title: '已内置组件', subtitle: '随插件安装自带（npm 依赖 / WASM / 内置脚本），装好插件即可用，无需安装任何第三方软件' },
    { id: 'system', title: '外部安装与自动准备兜底', subtitle: 'FFmpeg / FFprobe 需按中文步骤自行安装（插件自动探测路径，不随插件分发）；Chromium 与 rclone 仍可由插件在确认后自动下载到托管目录' },
    { id: 'services', title: '第三方服务与授权', subtitle: '网络服务与账号凭据，按需配置；不安装任何程序' },
];

const NODE_BUILTINS = {
    'core-sdk': ['@tencent-connect/qqbot-connector', '@tencent-connect/qqbot-nodejs', 'qrcode', 'yaml', 'js-yaml'],
    'image-tools': ['jimp', 'webp-wasm', 'gifenc', '@napi-rs/canvas'],
    'document-tools': ['pdfjs-dist', 'pdf-lib', 'docx', 'exceljs', 'pptxgenjs', 'mammoth', 'fflate'],
    'media-decoders': ['mpg123-decoder', 'tar'],
};

function str(v) { return String(v ?? '').trim(); }
function uniq(list) { return [...new Set(list.filter(Boolean))]; }
function firstLine(s) { return String(s ?? '').trim().split(/\r?\n/)[0]?.trim() ?? ''; }

function pythonCandidates(config = {}) {
    const configured = str(config?.extras?.pythonBin);
    const envBin = str(process.env.QQBOT_PYTHON);
    const defaults = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
    return uniq([configured, envBin, ...defaults]);
}

function findPython(config = {}) {
    for (const bin of pythonCandidates(config)) {
        const r = spawnSync(bin, ['-c', 'import sys;print("%s.%s" % (sys.version_info[0], sys.version_info[1]))'], { encoding: 'utf8', timeout: 6000, windowsHide: true });
        if (!r.error && r.status === 0) {
            const ver = firstLine(r.stdout);
            const [maj, min] = ver.split('.').map(Number);
            return { bin, version: ver, ok: maj > 3 || (maj === 3 && min >= 10) };
        }
    }
    return { bin: pythonCandidates(config)[0] || 'python3', version: '', ok: false };
}

/**
 * 按 Node 运行时同样的规则定位已安装包目录（兼容 DSH 把依赖提升到上级 profile/node_modules、
 * 或 pnpm 软链到上级目录的布局，不局限在插件自身目录下的 node_modules）。
 * 可从任意起始目录（含插件内 lib/host 等子目录）向上逐级查找。
 */
export function findNodePackageDir(spec, startDir = PLUGIN_ROOT) {
    const raw = String(spec || '').trim().replace(/\\/g, '/');
    if (!raw || raw.startsWith('node:')) return null;
    const parts = raw.split('/').filter(Boolean);
    const pkgName = raw.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
    if (!pkgName) return null;
    const nameParts = pkgName.split('/');
    try {
        const req = startDir === PLUGIN_ROOT ? requireFromHere : createRequire(join(startDir, '__qqbot_resolve__.js'));
        try {
            const pj = req.resolve(`${pkgName}/package.json`);
            if (pj && existsSync(pj)) return dirname(pj);
        } catch { /* 包未在 exports 开放 package.json 时退回主入口 */ }
        try {
            const entry = req.resolve(pkgName);
            if (entry && existsSync(entry)) {
                let d = dirname(entry);
                for (let i = 0; i < 12; i++) {
                    const pj = join(d, 'package.json');
                    if (existsSync(pj)) {
                        try { if (JSON.parse(readFileSync(pj, 'utf8'))?.name === pkgName) return d; } catch { /* ignore */ }
                    }
                    const nd = dirname(d);
                    if (nd === d) break;
                    d = nd;
                }
            }
        } catch { /* 继续走目录向上兜底 */ }
    } catch { /* ignore */ }
    let dir = startDir;
    for (let i = 0; i < 15; i++) {
        const cand = join(dir, 'node_modules', ...nameParts);
        if (existsSync(join(cand, 'package.json'))) return cand;
        const parent = dirname(dir);
        if (parent === dir) break;
        dir = parent;
    }
    return null;
}

function nodeCanResolve(spec) {
    if (findNodePackageDir(spec)) return true;
    try {
        if (typeof import.meta.resolve === 'function') {
            const url = import.meta.resolve(spec);
            if (url) return true;
        }
    } catch { /* fall through */ }
    return false;
}

function chromeCandidates(config = {}) {
    const env = [process.env.CHROME_PATH, process.env.PUPPETEER_EXECUTABLE_PATH, config?.extras?.video?.chromePath];
    const platform = process.platform;
    const paths = [];
    if (platform === 'darwin') {
        paths.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium');
    } else if (platform === 'win32') {
        const pf = process.env.ProgramFiles || 'C:\\Program Files';
        const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
        const local = process.env.LOCALAPPDATA || '';
        paths.push(join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'), join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    } else {
        paths.push('/usr/local/bin/chromium', '/usr/local/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/chromium-browser',
            '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/snap/bin/chromium');
    }
    return uniq([...env, ...paths]);
}

function findChrome(config = {}) {
    const managed = findManagedChrome();
    if (managed) return { path: managed, version: probeTool(managed, ['--version']).out, managed: true };
    const direct = chromeCandidates(config);
    for (const p of direct) if (p && existsSync(p)) return { path: p, version: probeTool(p, ['--version']).out };
    const cmds = process.platform === 'win32' ? [] : ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable'];
    for (const c of cmds) {
        const r = probeTool(c, ['--version']);
        if (r.ok) return { path: c, version: firstLine(r.out) };
    }
    return null;
}

function readDrives(config = {}) {
    try {
        const dir = config?.extras?.knowledge?.dir || resolveBotDataDir('knowledge', config?.appId);
        const file = join(dir, 'drives.json');
        if (!existsSync(file)) return [];
        const raw = JSON.parse(readFileSync(file, 'utf8'));
        return Array.isArray(raw?.drives) ? raw.drives : [];
    } catch { return []; }
}

/** FFmpeg / FFprobe 外部安装命令（按平台给可直接照做的中文指引） */
export function ffmpegInstallCommand() {
    return `${ffmpegInstallHint()}。装好后重新打开终端/DSH 并点「重新检测」`;
}

/** 返回静态目录（不含运行时检查结果） */
export function dependencyDefinitions() {
    const npmImpact = '随插件 npm 依赖自动安装到插件目录，无需额外操作，不改动机器人配置与数据。';
    const manualImpact = '仅作为兜底保留：插件无法自动准备时才需要按提示处理，不影响其他功能。';
    return [
        // ── 已内置组件 ──
        { id: 'core-sdk', group: 'bundled', name: 'QQ 官方机器人 SDK', kind: 'bundled', requiredBy: ['接入与绑定', '私聊/群聊收发', '群聊增强', '用户管理'], why: '连接 QQ 开放平台、收发消息与事件；同时内置配置解析（yaml/js-yaml）与二维码生成。', impact: npmImpact, check: 'core-sdk' },
        { id: 'silk-wasm', group: 'bundled', name: 'silk-wasm（语音 SILK 编解码）', kind: 'bundled', requiredBy: ['语音合成（silk 语音条）', '语音转文字（silk 解码）', '语音对话', '格式转换与解码（SILK ↔ WAV）'], why: 'QQ 原生语音条为 SILK 格式；该 WASM 模块已随插件内置（lib/extras/decoder/vendor/silk-wasm，MIT 许可），可直接编码/解码语音条，不需要用户安装任何第三方软件。', impact: '已内置，随插件可用；解码器与 TTS/ASR 自动使用内置副本。', check: 'silk-wasm' },

        { id: 'edge-tts', group: 'bundled', name: '微软 Edge 语音合成（msedge-tts）', kind: 'bundled', requiredBy: ['语音合成（免费 edge 引擎）', '自动语音回复', '代码动画视频旁白'], why: '已改为内置 msedge-tts 纯 JS 库（MIT 许可），直接连接微软语音服务，不再需要 edge-tts 命令、pip 或 Python；不配置任何 API Key 也能出声。', impact: '已内置，随插件安装，无需额外操作。', check: 'edge-tts' },
        { id: 'tesseract-ocr', group: 'bundled', name: 'OCR 文字识别（tesseract.js + 语言包）', kind: 'bundled', requiredBy: ['办公文件工具箱（PDF OCR / 图片 OCR）', '截图文字识别'], why: '内置 tesseract.js WASM（Apache-2.0）与本地英文 / 简体中文语言包（@tesseract.js-data/eng、@tesseract.js-data/chi_sim，MIT），不依赖系统 Tesseract 命令。', impact: '已内置，离线可用，无需额外操作。', check: 'tesseract-ocr' },
        { id: 'image-tools', group: 'bundled', name: '图片处理库（jimp / webp-wasm / gifenc / canvas）', kind: 'bundled', requiredBy: ['表情包转 GIF / 取首帧 / 感知去重 / 自动整理', '图片加字/转 GIF', '办公图片压缩与格式转换', '视频质检'], why: 'jimp（MIT，纯 JS）、webp-wasm（MIT）、gifenc（MIT）、@napi-rs/canvas（MIT，跨平台预编译原生包）随插件安装，已替代全部 Python Pillow 脚本。', impact: '已内置，随插件安装，无需额外操作。', check: 'image-tools' },
        { id: 'document-tools', group: 'bundled', name: '文档解析与生成库（pdfjs-dist / pdf-lib / docx / exceljs / pptxgenjs / mammoth / fflate）', kind: 'bundled', requiredBy: ['办公文件工具箱', '知识库文本解析', '论文全文提取', '格式转换与解码（文档）'], why: '全部为纯 JS 开源库：pdfjs-dist（Apache-2.0）、pdf-lib（MIT）、docx（MIT）、exceljs（MIT）、pptxgenjs（MIT）、mammoth（BSD-2-Clause）、fflate（MIT），已替代 Python 的 python-docx/openpyxl/python-pptx/pypdf/PyMuPDF。', impact: '已内置，随插件安装，无需额外操作。', check: 'document-tools' },
        { id: 'media-decoders', group: 'bundled', name: '音视频解码与打包库（mpg123-decoder / silk-wasm / tar）', kind: 'bundled', requiredBy: ['格式转换与解码（MP3 解码、SILK、归档）', '表情包内置库导入'], why: 'mpg123-decoder（LGPL-2.1，WASM MP3 解码）、内置 silk-wasm（MIT）、tar（ISC）、fflate（MIT）随插件提供；音频/视频最终转码统一使用外部安装的 ffmpeg（见 ffmpeg-ffprobe 项）。', impact: '已内置，随插件安装，无需额外操作。', check: 'media-decoders' },
        { id: 'puppeteer-core', group: 'bundled', name: 'puppeteer-core（浏览器自动化库）', kind: 'bundled', requiredBy: ['代码动画视频', '视频预览与质检'], why: '驱动 Chromium/Chrome 逐帧渲染 canvas 动画并截图；本库为纯 JS 驱动（Apache-2.0），不下载浏览器。', impact: npmImpact, check: 'puppeteer-core' },
        { id: 'cloud-scripts', group: 'bundled', name: '网盘官方 Skill 内置脚本', kind: 'bundled', requiredBy: ['中国移动云盘', '夸克网盘'], why: '插件内置移动云盘 cm-cloud-manage 与夸克网盘官方 Skill 的 CLI 脚本，无需另外下载脚本。', impact: '随插件安装；中国移动云盘另需本机 Python 3.10+（见「自动准备的外部兜底」）。', check: 'cloud-scripts' },
        { id: 'mail-builtin', group: 'bundled', name: '内置邮件协议栈（IMAP/SMTP）', kind: 'bundled', requiredBy: ['邮箱接入（QQ / 163 / Outlook / Gmail / 自定义）'], why: '基于 Node 内置 net/tls 实现标准 IMAP4rev1 与 SMTP 收发（支持密码授权码与 XOAUTH2），无需安装 nodemailer / imapflow 等外部包。', impact: '已内置，随插件可用。', check: 'mail-builtin' },

        // ── 外部安装与自动准备兜底 ──
        { id: 'ffmpeg-ffprobe', group: 'system', name: 'FFmpeg / FFprobe（外部安装，音视频转码与探测）', kind: 'external', requiredBy: ['语音合成转码', '语音转文字', '音视频转写摘要', '代码动画视频合成/混音/预览', '格式转换与解码（音频 / 视频）'], why: '按你的要求不再随插件内置分发，改为要求本机外部安装 FFmpeg（含 ffprobe）：插件会自动在 PATH、常见安装目录和设置页自定义路径中探测；未安装时音频/视频转码、抽音轨、抽帧、媒体探测等依赖 FFmpeg 的能力会给出中文安装指引，纯 JS/WASM 能力（SILK/MP3/WAV/图片/文档/OCR/文本编解码）不受影响。许可证由你安装的 FFmpeg 构建决定（常见为 GPL-3.0 或 LGPL-2.1，插件仅以独立进程调用，不随包分发二进制）。', impact: '需在本机安装 FFmpeg / FFprobe（Windows 可用 winget、macOS 用 Homebrew、Linux 用系统包管理器）；插件不会自动下载或静默安装，也不会改动机器人配置与数据。', installer: { type: 'manual', command: ffmpegInstallCommand(), guide: '安装后重新打开终端/DSH 并点「重新检测」；若 ffmpeg 不在 PATH，可在「格式转换与解码 → 自定义 ffmpeg 路径」填写完整可执行文件路径，ffprobe 随 FFmpeg 一并安装' }, check: 'ffmpeg-ffprobe' },
        { id: 'python', group: 'system', name: 'Python 3.10+（仅中国移动云盘官方 CLI 使用）', kind: 'external', optional: true, requiredBy: ['中国移动云盘浏览/下载/授权'], why: '其余格式转换、解码、办公、表情包、视频、OCR、TTS 能力已全部内置，不再依赖 Python；仅中国移动云盘官方 Skill 脚本基于 Python，首次调用会自动 pip 安装 requests/pycryptodome/keyring 到插件托管目录，无需手动 pip。', impact: '未安装 Python 3.10+ 时仅中国移动云盘不可用，不影响其他任何功能。', installer: { type: 'manual', command: process.platform === 'win32' ? '在 https://www.python.org/downloads/windows/ 下载安装 Python 3.10 或更高版本（勾选 Add python.exe to PATH），装好后点「重新检测」' : process.platform === 'darwin' ? '在 https://www.python.org/downloads/macos/ 下载安装 Python 3.10 或更高版本，或在终端执行 brew install python@3.12，装好后点「重新检测」' : 'Ubuntu/Debian：sudo apt-get update && sudo apt-get install -y python3 python3-pip；Fedora：sudo dnf install -y python3 python3-pip（需 3.10+），装好后点「重新检测」', guide: '只有中国移动云盘需要 Python 3.10+；依赖库由插件首次使用时自动安装，不需要手动 pip 安装' }, check: 'python' },
        { id: 'chromium', group: 'system', name: 'Chromium / Chrome 浏览器（视频渲染）', kind: 'external', requiredBy: ['代码动画视频渲染', '视频预览'], why: '代码动画视频需要无头浏览器逐帧渲染 canvas；puppeteer-core 只负责驱动。检测到系统 Chromium/Chrome 直接使用；没有时可一键自动下载到插件托管目录（基于 @puppeteer/browsers）。', impact: '自动下载到插件托管目录，不写系统目录、不改动机器人配置与数据；可随时删除缓存。', installer: { type: 'chrome', packages: [], command: '自动下载 Chromium（约 150MB，来自 Chrome for Testing 官方源）到插件托管目录', canAutoExec: true }, check: 'chromium' },
        { id: 'rclone', group: 'system', name: 'rclone（可选：rclone 远程网盘）', kind: 'external', optional: true, requiredBy: ['网盘接入（rclone 远程）'], why: '接入 OneDrive / Google Drive / Dropbox / S3 等 rclone 远程网盘并导入知识库。不使用 rclone 网盘时完全不需要；需要时插件可一键自动下载官方二进制到插件托管目录。', impact: '自动下载到插件托管目录，不写系统目录、不改动机器人配置与数据。', installer: { type: 'rclone', packages: [], command: '自动下载 rclone 官方二进制（约 20MB，来自 downloads.rclone.org）到插件托管目录', canAutoExec: true }, check: 'rclone' },

        // ── 第三方服务与授权 ──
        { id: 'svc-qq', group: 'services', name: 'QQ 开放平台机器人凭据', kind: 'service', requiredBy: ['机器人上下线', '私聊/群聊消息', '扫码绑定'], why: '需要 AppID 与 AppSecret 才能连接 QQ 开放平台。', impact: '在设置页「接入与绑定」填写或扫码授权。', check: 'svc-qq' },
        { id: 'svc-llm', group: 'services', name: '大语言模型服务（DSH 宿主默认模型）', kind: 'service', requiredBy: ['日常对话', '翻译', '定时 AI 任务', '修复模型', '群聊摘要'], why: '对话与 AI 任务由 DeepSeek Harness 当前默认模型提供。', impact: '在 DeepSeek Harness 的模型设置中配置 provider 与 API Key。', check: 'svc-llm' },
        { id: 'svc-vision', group: 'services', name: '视觉理解 / 表情包管理模型', kind: 'service', optional: true, requiredBy: ['看图理解', '表情包自动命名打标签', '视频抽帧质检'], why: '多模态模型按 token 计费；不配置不影响文字聊天，表情包自动标注保持关闭也可正常使用。', impact: '在「模型与提示词」选择视觉模型或表情包管理模型。', check: 'svc-vision' },
        { id: 'svc-tts', group: 'services', name: '语音合成引擎凭据', kind: 'service', requiredBy: ['语音合成', '自动语音回复', '语音对话'], why: 'edge 引擎已内置且免费无需密钥；doubao / mimo / bailian / gpt-sovits / openai 兼容引擎需要各自 API Key 或本地服务地址。', impact: '在「语音与对话」选择引擎并填写对应密钥/地址。', check: 'svc-tts' },
        { id: 'svc-asr', group: 'services', name: '语音转文字接口', kind: 'service', optional: true, requiredBy: ['语音转文字', '语音对话模式', '音视频转写摘要'], why: '需要 OpenAI 兼容的 /audio/transcriptions 接口（如硅基流动 SenseVoice / Whisper）。', impact: '在「语音与对话」填写 ASR 接口地址、API Key 与模型。', check: 'svc-asr' },
        { id: 'svc-imagegen', group: 'services', name: '图片生成服务', kind: 'service', requiredBy: ['文生图/图生图', '表情包生成工坊', '表情包审图'], why: '默认可使用免费无 Key 的 Pollinations；图片编辑与自有模型需 OpenAI 兼容接口地址与 API Key。', impact: '在「图片与文件」配置图片生成服务；不配置时文生图仍可用免费通道。', check: 'svc-imagegen' },
        { id: 'svc-web', group: 'services', name: '公开网页/AI 公开接口', kind: 'service', requiredBy: ['联网搜索（Bing）', 'B 站视频解析', '热榜', 'QQ 音乐', '网页阅读', 'GitHub/版本检查'], why: '通过公网公开接口获取信息，不需要安装程序或填写密钥（需机器可联网）。', impact: '保持机器可访问公网；部分站点可能因网络或风控不可达。', check: 'svc-web' },
        { id: 'svc-drives', group: 'services', name: '网盘接入授权', kind: 'service', optional: true, requiredBy: ['AI 知识库网盘导入', '存储与缓存清理中心'], why: 'WebDAV 需填写地址与账号；rclone 需先配置远程；中国移动云盘/夸克网盘需在设置页扫码或粘贴授权码完成官方 OAuth。', impact: '在「文件与知识库」或「存储与缓存清理中心」按需配置。', check: 'svc-drives' },
        { id: 'svc-email', group: 'services', name: '邮箱账号与授权（IMAP/SMTP）', kind: 'service', optional: true, requiredBy: ['邮箱接入', '邮件收发与搜索'], why: 'QQ / 163 使用邮箱授权码；Outlook / Gmail 基本认证逐步关闭，推荐 OAuth2 access token；凭据按机器人独立保存。', impact: '在「邮箱与邮件 → 邮箱接入」填写账号；未配置不影响其他功能。', check: 'svc-email' },
    ];
}

function computeChecks(config = {}) {
    const python = findPython(config);
    const result = {};
    const set = (id, status, detail, extra = {}) => { result[id] = { status, detail, ...extra }; };
    const okMissing = (ok, okText, missingText) => ok ? ['ready', okText] : ['missing', missingText];

    // 已内置组件
    for (const [id, specs] of Object.entries(NODE_BUILTINS)) {
        const missing = specs.filter((s) => !nodeCanResolve(s));
        if (id === 'document-tools') {
            // mammoth 通过动态 import 使用；若包解析失败再按目录兜底
            if (missing.includes('mammoth') && findNodePackageDir('mammoth')) missing.splice(missing.indexOf('mammoth'), 1);
        }
        const label = { 'core-sdk': 'SDK 依赖', 'image-tools': '图片处理库', 'document-tools': '文档处理库', 'media-decoders': '音视频解码库' }[id];
        const [status, detail] = okMissing(missing.length === 0, `已内置（${specs.length} 个${label}均可加载）`, `缺少内置${label}：${missing.join('、')}；请重新安装插件或联系维护者`);
        set(id, status, detail);
    }
    {
        const vendorEntry = join(PLUGIN_ROOT, 'lib', 'extras', 'decoder', 'vendor', 'silk-wasm', 'lib', 'index.mjs');
        const ok = existsSync(vendorEntry) || nodeCanResolve('silk-wasm');
        const [status, detail] = okMissing(ok, '已内置（插件自带 silk-wasm WASM，无需安装）', '插件内置 silk-wasm 文件缺失，请重新安装插件');
        set('silk-wasm', status, detail);
    }
    {
        const ex = config?.extras || {};
        const ffShared = str(ex.decoder?.ffmpegPath) || str(ex.tts?.ffmpegPath) || str(ex.video?.ffmpegPath) || str(ex.asr?.ffmpegPath) || str(ex.mediaInsight?.ffmpegPath);
        const ffmpeg = resolveFfmpegPath(ffShared);
        const ffprobe = resolveFfprobePath(str(ex.mediaInsight?.ffprobePath) || str(ex.decoder?.ffprobePath), ffShared);
        const fv = ffmpeg ? probeTool(ffmpeg, ['-version']) : { ok: false };
        const pv = ffprobe ? probeTool(ffprobe, ['-version']) : { ok: false };
        const ok = Boolean(ffmpeg && ffprobe && fv.ok && pv.ok);
        const detail = ok
            ? `外部安装可用：${firstLine(fv.out).slice(0, 60)} · ${firstLine(pv.out).slice(0, 40)}（${ffmpeg}）`
            : `未检测到外部安装的 FFmpeg / FFprobe（ffmpeg：${ffmpeg || '缺失'}；ffprobe：${ffprobe || '缺失'}）。请按「处理步骤…」安装：${ffmpegInstallCommand()}`;
        set('ffmpeg-ffprobe', ok ? 'ready' : 'missing', detail);
    }
    {
        const ok = nodeCanResolve('msedge-tts');
        const [status, detail] = okMissing(ok, '已内置 msedge-tts（纯 JS，无需 edge-tts 命令 / Python）', '内置 msedge-tts 加载失败，请重新安装插件');
        set('edge-tts', status, detail);
    }
    {
        const need = ['tesseract.js', '@tesseract.js-data/eng', '@tesseract.js-data/chi_sim'];
        const missing = need.filter((s) => !findNodePackageDir(s));
        const [status, detail] = okMissing(missing.length === 0, '已内置 tesseract.js WASM + eng/chi_sim 语言包（离线可用）', `内置 OCR 依赖未在解析路径中找到：${missing.join('、')}。若刚重装/升级过插件，请先彻底退出并重启 DSH，再点右上角「重新检测」；仍缺失请联系维护者排查插件依赖安装`);
        set('tesseract-ocr', status, detail);
    }
    {
        const ok = nodeCanResolve('puppeteer-core');
        const [status, detail] = okMissing(ok, '已内置并可加载（仍需可用浏览器：系统 Chromium/Chrome 或托管目录自动下载）', '未检测到 puppeteer-core（内置组件）；请重新安装插件或联系维护者');
        set('puppeteer-core', status, detail);
    }
    {
        const ok = existsSync(join(PLUGIN_ROOT, 'lib', 'extras', 'knowledge', 'cmcloud', 'scripts')) && existsSync(join(PLUGIN_ROOT, 'lib', 'extras', 'knowledge', 'quarkcloud', 'scripts', 'quark-drive.cjs'));
        const [status, detail] = okMissing(ok, '已内置脚本（移动云盘 + 夸克网盘）', '内置网盘脚本缺失，请重新安装插件');
        set('cloud-scripts', status, detail);
    }
    {
        const ok = existsSync(join(PLUGIN_ROOT, 'lib', 'extras', 'hub', 'mail.js'));
        const [status, detail] = okMissing(ok, '已内置 IMAP/SMTP 协议栈可用（无需外部依赖）', '内置邮件模块缺失，请重新安装插件');
        set('mail-builtin', status, detail);
    }

    // 自动准备的外部兜底
    {
        if (python.version && python.ok) set('python', 'ready', `已发现 Python ${python.version}（${python.bin}）；首次使用中国移动云盘时会自动 pip 安装所需依赖到插件托管目录，无需手动操作`);
        else if (python.version) set('python', 'missing', `发现 Python ${python.version}，但中国移动云盘需要 3.10 及以上（仅影响中国移动云盘，其他功能已全部内置）`);
        else set('python', 'missing', `未检测到 Python 3.10+（仅中国移动云盘需要；其他格式转换/解码功能已全部内置，不受影响）`);
    }
    {
        const chrome = findChrome(config);
        const [status, detail] = okMissing(Boolean(chrome), chrome ? `${firstLine(chrome.version) || '浏览器可用'}（${chrome.path}${chrome.managed ? '，插件托管自动下载' : ''}）` : '未找到 Chromium / Chrome；可点「自动下载」由插件下载到托管目录，无需你手动安装');
        set('chromium', status, detail);
    }
    {
        const rclone = resolveRclonePath();
        const r = rclone ? probeTool(rclone, ['version']) : { ok: false, out: '' };
        const [status, detail] = okMissing(Boolean(rclone && r.ok), `可用（${rclone}）：${firstLine(r.out).slice(0, 60)}`, '未找到 rclone（仅使用 rclone 远程网盘时需要，可选）；可点「自动下载」由插件下载到托管目录');
        set('rclone', status, detail);
    }

    // 第三方服务
    {
        const has = Boolean(str(config?.appId) && str(config?.appSecret));
        set('svc-qq', has ? 'ready' : 'unconfigured', has ? `已配置机器人凭据（AppID ${str(config.appId)}）` : '尚未绑定机器人（AppID / AppSecret 未配置）');
    }
    set('svc-llm', 'ready', '由 DeepSeek Harness 宿主当前默认模型提供');
    {
        const vision = config?.vision ?? {};
        const visionOk = vision.enabled !== false && str(vision.provider) && str(vision.model);
        const sticker = config?.extras?.sticker ?? {};
        const stickerOk = str(sticker.labelProvider) && str(sticker.labelModel);
        if (visionOk && stickerOk) set('svc-vision', 'ready', `视觉理解 ${vision.provider}/${vision.model}；表情包管理 ${sticker.labelProvider}/${sticker.labelModel}`);
        else if (visionOk) set('svc-vision', 'ready', `视觉理解已配置（${vision.provider}/${vision.model}）；表情包管理模型未配置（自动命名关闭，可选）`);
        else if (stickerOk) set('svc-vision', 'ready', `表情包管理模型已配置（${sticker.labelProvider}/${sticker.labelModel}）；视觉理解模型未配置`);
        else set('svc-vision', 'unconfigured', '尚未配置视觉理解/表情包管理模型（可选，不影响文字聊天）');
    }
    {
        const tts = config?.extras?.tts ?? {};
        const provider = str(tts.provider) || 'edge';
        let ok = true; let why = '';
        if (provider === 'edge') {
            ok = result['edge-tts']?.status === 'ready';
            why = ok ? 'edge 免费引擎已内置（msedge-tts，无需 API Key 与 edge-tts 命令）' : '内置 msedge-tts 组件缺失（见上方）';
        } else if (provider === 'doubao') { ok = Boolean(str(tts.doubaoKey)); why = ok ? '已配置豆包语音密钥' : '缺少 doubaoKey'; }
        else if (provider === 'mimo') { ok = Boolean(str(tts.mimoKey)); why = ok ? '已配置小米 MiMo 密钥' : '缺少 mimoKey'; }
        else if (provider === 'bailian') { ok = Boolean(str(tts.bailianKey)); why = ok ? '已配置阿里云百炼密钥' : '缺少 bailianKey'; }
        else if (provider === 'gptsovits') { ok = Boolean(str(tts.gptUrl)); why = ok ? '已配置 GPT-SoVITS 地址' : '未配置 gptUrl（默认本地 127.0.0.1:9880）'; }
        else if (provider === 'openai') { ok = Boolean(str(tts.openaiKey) || str(tts.openaiUrl)); why = ok ? '已配置 OpenAI 兼容语音接口' : '未配置 openaiKey / openaiUrl'; }
        else { ok = false; why = `未知 TTS 引擎 ${provider}`; }
        set('svc-tts', ok ? 'ready' : 'unconfigured', `当前默认引擎：${provider}；${why}`);
    }
    {
        const asr = config?.extras?.asr ?? {};
        const baseUrl = str(asr.baseUrl) || str(process.env.QQ_ASR_API_BASE);
        const apiKey = str(asr.apiKey) || str(process.env.QQ_ASR_API_KEY);
        const ok = Boolean(baseUrl && apiKey);
        set('svc-asr', ok ? 'ready' : 'unconfigured', ok ? `已配置 ASR 接口（${baseUrl}）` : '未配置 baseUrl / apiKey（可选，配置后语音转文字可用）');
    }
    {
        const ig = config?.extras?.imagegen ?? {};
        const explicit = String(ig.provider ?? 'auto').toLowerCase();
        if (explicit === 'openai' || (explicit === 'auto' && str(ig.baseUrl) && str(ig.apiKey))) {
            const ok = Boolean(str(ig.baseUrl) && str(ig.apiKey));
            set('svc-imagegen', ok ? 'ready' : 'unconfigured', ok ? '已配置 OpenAI 兼容图片接口（文生图 + 图生图）' : '已选 openai 通道但缺少 baseUrl / apiKey');
        } else {
            set('svc-imagegen', 'ready', '默认使用 Pollinations 免费文生图通道（无需 Key；图生图需另配 OpenAI 兼容接口）');
        }
    }
    set('svc-web', 'ready', '公网公开接口（Bing / B站 / 热榜 / QQ音乐 / 网页阅读）无需额外安装或密钥，保持联网即可');
    {
        const drives = readDrives(config);
        set('svc-drives', drives.length > 0 ? 'ready' : 'unconfigured', drives.length > 0 ? `已配置 ${drives.length} 个网盘接入（${drives.map((d) => d.provider || d.name || '网盘').slice(0, 5).join('、')}）` : '尚未配置网盘接入（可选）');
    }
    {
        const emailCfg = config?.extras?.email ?? {};
        const accounts = emailCfg.enabled === false ? [] : parseEmailAccounts(emailCfg.accounts ?? '', emailCfg);
        set('svc-email', accounts.length > 0 ? 'ready' : 'unconfigured', accounts.length > 0 ? `已配置 ${accounts.length} 个邮箱账号（${accounts.map((a) => `${a.provider}:${a.email}`).join('、')}）` : '尚未配置邮箱账号（可选，QQ/163/Outlook/Gmail/自定义）');
    }

    return result;
}

/** 完整依赖状态（供设置页「运行环境与依赖」面板） */
export function listDependencies(config = {}) {
    const defs = dependencyDefinitions();
    const checks = computeChecks(config);
    const python = findPython(config);
    const items = defs.map((def) => {
        const c = checks[def.check] ?? { status: 'missing', detail: '未检测' };
        let installer = def.installer ? { ...def.installer } : null;
        if (installer?.type === 'npm') installer.command = `npm install --no-save --ignore-scripts --prefix "${PLUGIN_ROOT}" ${installer.packages.join(' ')}`;
        if (installer?.type === 'manual') { installer.command = String(installer.command || ''); installer.guide = String(installer.guide || ''); }
        return {
            id: def.id,
            group: def.group,
            name: def.name,
            kind: def.kind,
            optional: Boolean(def.optional),
            requiredBy: def.requiredBy,
            why: def.why,
            impact: def.impact,
            status: c.status,
            detail: c.detail,
            installer: installer ? { type: installer.type, packages: installer.packages ?? [], command: installer.command, guide: installer.guide ?? '', canAutoExec: installer.canAutoExec === true || installer.type === 'npm' } : null,
        };
    });
    const summary = {
        total: items.length,
        ready: items.filter((i) => i.status === 'ready').length,
        missing: items.filter((i) => i.status === 'missing').length,
        unconfigured: items.filter((i) => i.status === 'unconfigured').length,
        bundled: items.filter((i) => i.kind === 'bundled').length,
        external: items.filter((i) => i.kind === 'external').length,
        service: items.filter((i) => i.kind === 'service').length,
        requiredMissing: items.filter((i) => i.status === 'missing' && !i.optional).length,
        optionalMissing: items.filter((i) => i.status === 'missing' && i.optional).length,
    };
    return { generatedAt: new Date().toISOString(), summary, groups: DEPENDENCY_GROUPS, items };
}


/** 判断错误输出是否更像网络/源不可达问题（用于自动切 npmmirror 重试） */
export function isNpmNetworkError(out = '', err = null) {
    const text = `${out || ''}\n${err?.message || ''}`;
    return /ETIMEDOUT|ESOCKETTIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ECONNABORTED|SOCKETTIMEOUT|network|socket hang up|request to .* failed|TIMEOUT/i.test(text);
}

/** 把 npm 原始报错翻译成用户能看懂的中文原因（失败分类） */
export function classifyNpmFailure(out = '', err = null, timedOut = false) {
    const text = `${out || ''}\n${err?.message || ''}`;
    if (err?.code === 'ENOENT' || /npm.*(不是内部或外部命令|not recognized|command not found)/i.test(text)) return '未找到 npm：请确认电脑已安装 Node.js（自带 npm）并已加入 PATH，然后重试。';
    if (timedOut || err?.code === 'ETIMEDOUT' || /timeout|timed out/i.test(text)) return '网络超时：连接 npm 源超时（已自动尝试 npmmirror 镜像仍未成功），请检查网络或代理后重试。';
    if (/ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ECONNABORTED|socket hang up|ERR_SOCKET_TIMEOUT|network/i.test(text)) return '网络连接失败：无法访问 npm 源（已自动尝试 npmmirror 镜像），请检查网络、代理或 DNS 后重试。';
    if (/E404|404 Not Found|No matching version found|is not in this registry|No versions available/i.test(text)) return '版本或包不存在：请确认包名 / 版本号拼写正确，且该包已发布到所选 npm 源。';
    if (/ERESOLVE|peer dep|conflicting peer dependency|dependency conflict/i.test(text)) return '依赖冲突：该包与当前插件已有依赖版本不兼容，请尝试指定兼容版本或联系插件作者。';
    if (/安装结果缺少包/.test(text)) return `安装未完成：${text.split('\n')[0].slice(0, 120)}，请重试或检查网络/npm 源。`;
    if (/EACCES|EPERM|permission denied/i.test(text)) return '没有写入权限：请检查插件目录权限，或关闭占用该目录的程序后重试。';
    const line = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).filter((l) => /npm error|npm ERR!/i.test(l)).slice(-2).join(' ') || firstLine(out) || String(err?.message || '');
    return `安装失败：${line ? line.replace(/^npm (error|ERR!)\s*/i, '').slice(0, 180) : 'npm 进程异常退出'}（完整日志已记录到插件日志）`;
}

function spawnCollect(cmd, args, options = {}) {
    return new Promise((resolvePromise) => {
        let stdout = ''; let stderr = ''; let done = false; let timedOut = false;
        let child;
        const finish = (result) => { if (done) return; done = true; clearTimeout(timer); resolvePromise({ ...result, stdout, stderr, timedOut }); };
        const timer = setTimeout(() => {
            timedOut = true;
            try { if (process.platform === 'win32' && child?.pid) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); else child?.kill('SIGKILL'); } catch { /* ignore */ }
            finish({ code: null, error: new Error('ETIMEDOUT') });
        }, options.timeout || 90000);
        try {
            const isWin = process.platform === 'win32';
            if (isWin && options.shellCommand) {
                // Windows 下 npm 是 .cmd，必须经 cmd.exe 调用；路径带空格时手工加引号
                const q = (a) => /[\s"]/.test(String(a)) ? `"${String(a).replace(/"/g, '\\"')}"` : String(a);
                child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${[options.shellCommand, ...args].map(q).join(' ')}"`], { windowsHide: true, windowsVerbatimArguments: true });
            } else {
                child = spawn(cmd, args, { windowsHide: true });
            }
        } catch (err) { finish({ code: null, error: err }); return; }
        child.stdout?.on('data', (d) => { stdout += String(d); if (stdout.length > 200000) stdout = stdout.slice(-100000); });
        child.stderr?.on('data', (d) => { stderr += String(d); if (stderr.length > 200000) stderr = stderr.slice(-100000); });
        child.on('error', (err) => finish({ code: null, error: err }));
        child.on('close', (code) => finish({ code, error: null }));
    });
}

function tailLines(out, n = 15) { return String(out || '').trim().split(/\r?\n/).slice(-n).join('\n'); }

/** 取包名（去掉版本号与 scope 保留） */
function packageBaseName(spec) {
    const s = String(spec || '').trim();
    if (s.startsWith('@')) {
        const at = s.indexOf('@', 1);
        return at === -1 ? s : s.slice(0, at);
    }
    const at = s.indexOf('@');
    return at === -1 ? s : s.slice(0, at);
}

/** 把临时安装目录 node_modules 合并进插件 node_modules（不删除已有包，只新增/更新本次安装的包） */
function mergeNodeModules(srcModules, dstModules) {
    mkdirSync(dstModules, { recursive: true });
    for (const name of readdirSyncSafe(srcModules)) {
        const src = join(srcModules, name);
        const dst = join(dstModules, name);
        if (name.startsWith('@') && statSync(src).isDirectory()) {
            mkdirSync(dst, { recursive: true });
            for (const child of readdirSyncSafe(src)) {
                cpSync(join(src, child), join(dst, child), { recursive: true, force: true });
            }
        } else {
            cpSync(src, dst, { recursive: true, force: true });
        }
    }
}
function readdirSyncSafe(dir) {
    try { return readdirSync(dir); } catch { return []; }
}

/** 定位 npm-cli.js，优先用 node 直接执行（跨平台、无需 shell，路径含空格/中文也安全） */
function findNpmCli() {
    const exeDir = dirname(process.execPath);
    const candidates = [
        process.env.npm_execpath,
        join(exeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
        join(exeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    ].filter(Boolean);
    for (const p of candidates) { try { if (existsSync(p)) return p; } catch { /* ignore */ } }
    return '';
}

async function runNpmInstall(packages, { mirror = false, timeout = 90000 } = {}) {
    // v0.52.0：在独立临时目录里安装（目录带最小 package.json），再合并进插件 node_modules。
    // 原因：直接在插件目录跑 `npm install --no-save` 时，npm 10 的 arborist 会解析项目自身
    // devDependencies/peer 图，在部分环境触发 "Cannot read properties of null (reading 'edgesOut')"，
    // 并可能清空宿主注入的 @deepseek-ai 等包；独立 staging 目录彻底隔离依赖图，失败也能整体清理回滚。
    const staging = mkdtempSync(join(tmpdir(), 'dsh-qqbot-dep-'));
    try {
        writeFileSync(join(staging, 'package.json'), JSON.stringify({ name: 'dsh-qqbot-dep-staging', version: '1.0.0', private: true }), 'utf8');
        const args = ['install', '--no-save', '--ignore-scripts', '--no-audit', '--no-fund', '--fetch-retries=1', '--fetch-timeout=20000', '--prefix', staging];
        if (mirror) args.push('--registry', 'https://registry.npmmirror.com');
        args.push(...packages);
        // 优先用 node 直接执行 npm-cli.js：避免 Windows 下 npm.cmd 需要 cmd.exe 以及路径空格/中文引号转义问题
        const npmCli = findNpmCli();
        const res = npmCli
            ? await spawnCollect(process.execPath, [npmCli, ...args], { timeout })
            : await spawnCollect(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { timeout, shellCommand: process.platform === 'win32' ? 'npm.cmd' : undefined });
        const out = `${res.stdout}\n${res.stderr}`.trim();
        if (res.error || res.code !== 0) return { ...res, stdout: res.stdout, stderr: res.stderr };
        const stagedModules = join(staging, 'node_modules');
        if (!existsSync(stagedModules)) return { code: 1, error: new Error('npm 未生成 node_modules'), stdout: res.stdout, stderr: res.stderr, timedOut: false };
        // 安装成功才合并；先确认目标包确实存在，避免半成品写入插件目录
        const missing = packages.map(packageBaseName).filter((n) => !existsSync(join(stagedModules, ...n.split('/'), 'package.json')));
        if (missing.length) return { code: 1, error: new Error(`安装结果缺少包：${missing.join('、')}`), stdout: res.stdout, stderr: res.stderr, timedOut: false };
        mergeNodeModules(stagedModules, join(PLUGIN_ROOT, 'node_modules'));
        return { code: 0, error: null, stdout: `${out}\n— 已从临时目录合并到插件 node_modules —`, stderr: '', timedOut: false };
    } catch (err) {
        return { code: 1, error: err instanceof Error ? err : new Error(String(err)), stdout: '', stderr: '', timedOut: false };
    } finally {
        // 无论成功失败都清理临时目录；失败时插件目录未被写入，天然回滚
        try { rmSync(staging, { recursive: true, force: true }); } catch { /* ignore */ }
    }
}

/** 自动下载 Chromium 到插件托管目录（@puppeteer/browsers，官方 Chrome for Testing 源） */
async function installChromeToManaged() {
    const browsers = await import('@puppeteer/browsers');
    const { install, Browser, detectBrowserPlatform, resolveBuildId } = browsers;
    const platform = detectBrowserPlatform();
    if (!platform) throw new Error('当前系统/架构不在 Chrome for Testing 支持范围内，无法自动下载浏览器');
    const buildId = await resolveBuildId(Browser.CHROME, platform, 'stable');
    const result = await install({ browser: Browser.CHROME, buildId, cacheDir: join(managedToolsDir(), 'chrome') });
    return result?.executablePath || '';
}

/** 自动下载 rclone 官方二进制到插件托管目录 */
async function installRcloneToManaged() {
    const os = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
    const arch = process.arch === 'arm64' ? 'arm64' : process.arch === 'ia32' ? '386' : 'amd64';
    const url = `https://downloads.rclone.org/rclone-current-${os}-${arch}.zip`;
    const resp = await fetch(url, { signal: AbortSignal.timeout(120000) });
    if (!resp.ok) throw new Error(`下载 rclone 失败（HTTP ${resp.status}）`);
    const buf = new Uint8Array(await resp.arrayBuffer());
    const files = unzipSync(buf);
    const exe = process.platform === 'win32' ? 'rclone.exe' : 'rclone';
    const entry = Object.keys(files).find((n) => n.endsWith(`/${exe}`) || n === exe);
    if (!entry) throw new Error('下载的 rclone 压缩包里没有可执行文件');
    const dir = join(managedToolsDir(), 'rclone');
    mkdirSync(dir, { recursive: true });
    const dst = join(dir, exe);
    writeFileSync(dst, Buffer.from(files[entry]));
    try { if (process.platform !== 'win32') chmodSync(dst, 0o755); } catch { /* ignore */ }
    return dst;
}

/**
 * 用户确认后异步安装外部依赖（v0.52.0）。
 * 与同步版 installDependency 的区别：使用 spawn 子进程而不是 spawnSync，安装期间不阻塞宿主事件循环，
 * 设置页 RPC 不会因长时间 npm/pip 安装断开连接；npm 源网络失败时自动切 npmmirror 重试一次，
 * 并把失败原因翻译成中文分类。返回结构与 installDependency 兼容。
 */
export async function installDependencyAsync(id, options = {}) {
    const config = options.config ?? {};
    const def = dependencyDefinitions().find((d) => d.id === id);
    if (!def) return { ok: false, code: 'deps/unknown', error: `未知依赖：${id}` };
    if (!def.installer || def.installer.type === 'manual') {
        const guide = def.installer?.guide || def.installer?.command || '';
        return { ok: false, code: 'deps/manual', error: `该依赖无法由插件自动准备：${guide || '请按提示处理'}` };
    }
    if (options.confirmed !== true) {
        return { ok: false, code: 'deps/confirm-required', error: '外部依赖安装需要用户确认：请先在确认框中确认后再执行。' };
    }
    if (typeof options.onLog === 'function') { try { options.onLog(`开始准备 ${def.name}…`); } catch { /* ignore */ } }
    const installer = def.installer;
    if (installer.type === 'chrome') {
        try {
            const exe = await installChromeToManaged();
            if (!exe || !existsSync(exe)) return { ok: false, code: 'deps/install-failed', error: '浏览器下载完成但未找到可执行文件，请检查网络或磁盘空间后重试' };
            return { ok: true, detail: `已自动下载 Chromium 到插件托管目录：${exe}` };
        } catch (err) {
            return { ok: false, code: 'deps/install-failed', error: `自动下载 Chromium 失败：${err instanceof Error ? err.message : String(err)}（请检查网络能否访问 Google 存储，或手动安装 Chrome 后点重新检测）` };
        }
    }
    if (installer.type === 'rclone') {
        try {
            const exe = await installRcloneToManaged();
            const probe = probeTool(exe, ['version']);
            if (!probe.ok) return { ok: false, code: 'deps/install-failed', error: `rclone 已下载但无法运行：${probe.err || '未知原因'}` };
            return { ok: true, detail: `已自动下载 rclone 到插件托管目录：${exe}` };
        } catch (err) {
            return { ok: false, code: 'deps/install-failed', error: `自动下载 rclone 失败：${err instanceof Error ? err.message : String(err)}（请检查网络能否访问 downloads.rclone.org）` };
        }
    }
    if (installer.type === 'pip') {
        const python = findPython(config);
        if (!python.version) return { ok: false, code: 'deps/no-python', error: '未找到可用的 Python，无法执行 pip 安装。' };
        const res = await spawnCollect(python.bin, ['-m', 'pip', 'install', '--user', ...installer.packages], { timeout: 180000 });
        const out = `${res.stdout}\n${res.stderr}`.trim();
        if (res.error || res.code !== 0) {
            let error;
            if (res.timedOut) error = '安装超时（超过 180 秒）：请检查网络后重试';
            else if (res.error?.code === 'ENOENT') error = '未找到 Python 可执行文件，请检查 Python 安装';
            else if (/Could not find a version|No matching distribution/i.test(out)) error = `找不到包或版本（${installer.packages.join('、')}），请检查网络或 Python 版本`;
            else if (/Failed to establish a new connection|Read timed out|ProxyError|SSLError/i.test(out)) error = '网络超时：无法连接 pip 源，请检查网络或代理后重试';
            else if (/Permission denied|Access is denied/i.test(out)) error = '没有写入权限：请检查用户目录权限，或使用 --user 方式重试';
            else error = `安装失败：${firstLine(out) || String(res.error?.message || 'pip 退出码 ' + res.code)}`;
            return { ok: false, code: 'deps/install-failed', error, output: out.slice(-1500) };
        }
        return { ok: true, detail: `已按确认安装：${python.bin} -m pip install --user ${installer.packages.join(' ')}`, output: out.split(/\r?\n/).slice(-4).join(' ').slice(0, 400) };
    }
    if (installer.type === 'npm') {
        // 第一次默认源；只有网络类失败才自动切 npmmirror 镜像重试（版本不存在/依赖冲突不浪费时间重试）
        let last = await runNpmInstall(installer.packages, { timeout: 90000 });
        let usedMirror = false;
        let combined = `${last.stdout}\n${last.stderr}`;
        if ((last.error || last.code !== 0) && (last.timedOut || isNpmNetworkError(combined, last.error))) {
            if (typeof options.onLog === 'function') { try { options.onLog('默认 npm 源连接失败，自动切换 npmmirror 镜像重试…'); } catch { /* ignore */ } }
            usedMirror = true;
            last = await runNpmInstall(installer.packages, { mirror: true, timeout: 90000 });
            combined = `${combined}\n--- npmmirror retry ---\n${last.stdout}\n${last.stderr}`;
        }
        const out = `${last.stdout}\n${last.stderr}`.trim();
        if (last.error || last.code !== 0) {
            return { ok: false, code: 'deps/install-failed', error: classifyNpmFailure(out || combined, last.error, last.timedOut), output: `${combined}`.slice(-1500), usedMirror };
        }
        return { ok: true, detail: `已按确认安装${usedMirror ? '（使用 npmmirror 镜像）' : ''}：${installer.packages.join('、')}`, output: out.split(/\r?\n/).slice(-4).join(' ').slice(0, 400), usedMirror };
    }
    return { ok: false, code: 'deps/unsupported', error: `不支持的安装类型：${installer.type}` };
}

/**
 * 用户确认后安装外部依赖。仅允许目录内的 pip/npm 安装，绝不执行任意命令。
 * @param {string} id 依赖 id
 * @param {{confirmed?: boolean, config?: object}} options
 */
export function installDependency(id, options = {}) {
    const config = options.config ?? {};
    const def = dependencyDefinitions().find((d) => d.id === id);
    if (!def) return { ok: false, code: 'deps/unknown', error: `未知依赖：${id}` };
    if (!def.installer || def.installer.type === 'manual') {
        return { ok: false, code: 'deps/manual', error: `该依赖无法由插件自动准备：${def.installer?.guide || def.installer?.command || '请按设置页提示处理'}` };
    }
    if (options.confirmed !== true) {
        return { ok: false, code: 'deps/confirm-required', error: '外部依赖安装需要用户确认：请先在确认框中确认后再执行。' };
    }
    if (['chrome', 'rclone'].includes(def.installer?.type)) {
        return { ok: false, code: 'deps/async-required', error: '该依赖需要异步下载安装，请通过设置页「自动下载…」按钮执行（installDependencyAsync）' };
    }
    const installer = def.installer;
    if (installer.type === 'pip') {
        const python = findPython(config);
        if (!python.version) return { ok: false, code: 'deps/no-python', error: '未找到可用的 Python，无法执行 pip 安装。' };
        const res = spawnSync(python.bin, ['-m', 'pip', 'install', '--user', ...installer.packages], { encoding: 'utf8', timeout: 180000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
        const out = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim();
        if (res.error || res.status !== 0) return { ok: false, code: 'deps/install-failed', error: res.error?.message || firstLine(out) || `pip 退出码 ${res.status}`, output: out.slice(-1200) };
        return { ok: true, detail: `已按确认安装：${python.bin} -m pip install --user ${installer.packages.join(' ')}`, output: out.split(/\r?\n/).slice(-4).join(' ').slice(0, 400) };
    }
    if (installer.type === 'npm') {
        const res = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-save', '--ignore-scripts', '--prefix', PLUGIN_ROOT, ...installer.packages], { encoding: 'utf8', timeout: 180000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
        const out = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim();
        if (res.error || res.status !== 0) return { ok: false, code: 'deps/install-failed', error: res.error?.message || firstLine(out) || `npm 退出码 ${res.status}`, output: out.slice(-1200) };
        return { ok: true, detail: `已按确认安装内置组件：${installer.packages.join('、')}`, output: out.split(/\r?\n/).slice(-4).join(' ').slice(0, 400) };
    }
    return { ok: false, code: 'deps/unsupported', error: `不支持的安装类型：${installer.type}` };
}
