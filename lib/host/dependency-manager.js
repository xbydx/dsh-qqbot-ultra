/**
 * 运行环境与依赖管理（v0.51.0）。
 *
 * 目标：把插件全部功能依赖逐个列清，标明「内置 / 需外部安装 / 第三方服务」与当前是否就绪；
 *  - 内置依赖随插件安装（package.json dependencies + 内置脚本），无需用户操作；
 *  - 外部依赖（Python 包、系统命令）绝不静默安装，必须由用户在设置页确认框中确认后才执行；
 *  - 第三方服务只检查配置状态，不下载、不安装、不代替用户做启用决策。
 */
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBotDataDir } from '../shared/bot-storage.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = dirname(dirname(HERE));

export const DEPENDENCY_GROUPS = [
    { id: 'bundled', title: '内置组件', subtitle: '随插件安装或内置脚本，用户拿到手即可用' },
    { id: 'system', title: '系统组件与独立引擎', subtitle: '必须外部安装；插件不会静默安装，需在弹框确认后执行或按说明手动安装' },
    { id: 'python', title: 'Python 扩展库', subtitle: '由本机 Python 提供；缺失时在弹框确认后执行 pip install --user' },
    { id: 'services', title: '第三方服务与授权', subtitle: '网络服务与账号凭据，按需配置；不安装任何程序' },
];

const PY_MODULES = {
    pillow: ['PIL'],
    numpy: ['numpy'],
    pythonDocx: ['docx'],
    openpyxl: ['openpyxl'],
    pythonPptx: ['pptx'],
    pypdf: ['pypdf'],
    pymupdf: ['pymupdf', 'fitz'],
    pytesseract: ['pytesseract'],
    cmcloud: ['requests', 'Crypto', 'keyring'],
};

function str(v) { return String(v ?? '').trim(); }
function uniq(list) { return [...new Set(list.filter(Boolean))]; }
function firstLine(s) { return String(s ?? '').trim().split(/\r?\n/)[0]?.trim() ?? ''; }

function probeBinary(cmd, args, timeout = 6000) {
    if (!cmd) return { ok: false, out: '', err: '未配置命令' };
    try {
        const res = spawnSync(cmd, args, { encoding: 'utf8', timeout, windowsHide: true });
        if (res.error) return { ok: false, out: '', err: res.error.code === 'ENOENT' ? '未找到命令' : res.error.message };
        const out = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim();
        return { ok: res.status === 0, out, err: res.status === 0 ? '' : firstLine(out) || `exit ${res.status}` };
    } catch (err) {
        return { ok: false, out: '', err: err instanceof Error ? err.message : String(err) };
    }
}

function pythonCandidates(config = {}) {
    const configured = str(config?.extras?.pythonBin);
    const envBin = str(process.env.QQBOT_PYTHON);
    const defaults = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
    return uniq([configured, envBin, ...defaults]);
}

function findPython(config = {}) {
    for (const bin of pythonCandidates(config)) {
        const r = spawnSync(bin, ['-c', 'import sys;print(sys.version.split()[0])'], { encoding: 'utf8', timeout: 6000, windowsHide: true });
        if (!r.error && r.status === 0) return { bin, version: firstLine(r.stdout) || '未知' };
    }
    return { bin: pythonCandidates(config)[0] || 'python3', version: '' };
}

function probePythonModules(bin) {
    const code = `import importlib.util,json\nmods=${JSON.stringify(PY_MODULES)}\nprint(json.dumps({k:any(importlib.util.find_spec(n) is not None for n in v) for k,v in mods.items()}))`;
    try {
        const r = spawnSync(bin, ['-c', code], { encoding: 'utf8', timeout: 8000, windowsHide: true });
        if (r.error || r.status !== 0) return null;
        const line = String(r.stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '{}';
        return JSON.parse(line);
    } catch { return null; }
}

function nodeCanResolve(spec) {
    try {
        if (typeof import.meta.resolve === 'function') {
            const url = import.meta.resolve(spec);
            return Boolean(url);
        }
    } catch { /* fall through */ }
    try {
        // 仅作为旧版 Node 的兜底探测
        const r = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(spec)}).then(()=>process.exit(0)).catch(()=>process.exit(2))`], { timeout: 5000, windowsHide: true });
        return r.status === 0;
    } catch { return false; }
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
    const direct = chromeCandidates(config);
    for (const p of direct) if (p && existsSync(p)) return { path: p, version: probeBinary(p, ['--version']).out };
    const cmds = process.platform === 'win32' ? [] : ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable'];
    for (const c of cmds) {
        const r = probeBinary(c, ['--version']);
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

/** 返回静态目录（不含运行时检查结果） */
export function dependencyDefinitions() {
    const pipImpact = '仅以当前用户身份安装到用户级 Python 目录（pip install --user），不改动系统目录、插件配置与机器人数据；卸载可用 pip uninstall。';
    const npmImpact = '仅安装到插件运行目录的 node_modules，不下载浏览器或其他系统组件，不改动机器人配置与数据。';
    const manualImpact = '这是系统级软件，插件不会自动执行安装命令；请复制命令并在终端中按你自己的系统包管理器执行，不会自动改动本插件配置。';
    return [
        // ── 内置组件 ──
        { id: 'core-sdk', group: 'bundled', name: 'QQ 官方机器人 SDK', kind: 'bundled', requiredBy: ['接入与绑定', '私聊/群聊收发', '群聊增强', '用户管理'], why: '连接 QQ 开放平台、收发消息与事件；同时内置配置解析（yaml/js-yaml）与二维码生成。', impact: '随插件安装，无需额外操作。', check: 'core-sdk' },
        { id: 'silk-wasm', group: 'bundled', name: 'silk-wasm（语音 SILK 编解码）', kind: 'bundled', requiredBy: ['语音合成（silk 语音条）', '语音转文字（silk 解码）', '语音对话'], why: 'QQ 原生语音条为 SILK 格式；内置该 WASM 模块后可直接编码/解码语音条，不依赖系统 ffmpeg 的 silk 支持。', impact: npmImpact, installer: { type: 'npm', packages: ['silk-wasm'] }, check: 'silk-wasm' },
        { id: 'puppeteer-core', group: 'bundled', name: 'puppeteer-core（浏览器自动化库）', kind: 'bundled', requiredBy: ['代码动画视频', '视频预览与质检'], why: '驱动本机 Chromium/Chrome 逐帧渲染 canvas 动画并截图；本库为纯 JS 驱动，不下载浏览器。', impact: npmImpact, installer: { type: 'npm', packages: ['puppeteer-core'] }, check: 'puppeteer-core' },
        { id: 'cloud-scripts', group: 'bundled', name: '网盘官方 Skill 内置脚本', kind: 'bundled', requiredBy: ['中国移动云盘', '夸克网盘'], why: '插件内置移动云盘 cm-cloud-manage 与夸克网盘官方 Skill 的 CLI 脚本，无需另外下载脚本。', impact: '随插件安装；中国移动云盘另需 Python 扩展库（见下方）。', check: 'cloud-scripts' },

        // ── 系统组件与独立引擎 ──
        { id: 'python', group: 'system', name: 'Python 3', kind: 'external', requiredBy: ['办公文件工具箱', '表情包处理/去重/转 GIF', '论文全文提取', '知识库文本解析', '音视频转写', '代码动画视频', '中国移动云盘'], why: '多个本地处理脚本用 Python 执行（文档生成、图像处理、PDF 解析、视频音频床等）。建议 3.10 及以上。', impact: manualImpact, installer: { type: 'manual', command: process.platform === 'win32' ? 'winget install Python.Python.3.12' : 'sudo apt-get update && sudo apt-get install -y python3 python3-pip' }, check: 'python' },
        { id: 'ffmpeg', group: 'system', name: 'ffmpeg', kind: 'external', requiredBy: ['语音合成转码', '语音转文字', '音视频转写摘要', '代码动画视频合成/混音/预览'], why: '音频格式转换、视频编码合成与混音；同时提供 ffprobe。', impact: manualImpact, installer: { type: 'manual', command: process.platform === 'win32' ? 'winget install Gyan.FFmpeg' : 'sudo apt-get update && sudo apt-get install -y ffmpeg' }, check: 'ffmpeg' },
        { id: 'ffprobe', group: 'system', name: 'ffprobe', kind: 'external', requiredBy: ['音视频转写摘要', '视频时长识别'], why: '读取音视频时长与媒体信息，通常随 ffmpeg 一起安装。', impact: manualImpact, installer: { type: 'manual', command: process.platform === 'win32' ? 'winget install Gyan.FFmpeg' : 'sudo apt-get update && sudo apt-get install -y ffmpeg' }, check: 'ffprobe' },
        { id: 'edge-tts', group: 'system', name: 'edge-tts（微软 Edge 语音命令）', kind: 'external', requiredBy: ['语音合成（免费 edge 引擎）', '自动语音回复', '代码动画视频旁白'], why: '免费在线语音合成命令行工具，默认语音引擎依赖它；不配置任何 API Key 也能出声。', impact: pipImpact, installer: { type: 'pip', packages: ['edge-tts'] }, check: 'edge-tts' },
        { id: 'chromium', group: 'system', name: 'Chromium / Chrome 浏览器', kind: 'external', requiredBy: ['代码动画视频渲染', '视频预览'], why: '代码动画视频需要无头浏览器逐帧渲染 canvas；puppeteer-core 只负责驱动，浏览器本体需系统提供。', impact: manualImpact, installer: { type: 'manual', command: process.platform === 'win32' ? 'winget install Google.Chrome' : 'sudo apt-get update && sudo apt-get install -y chromium' }, check: 'chromium' },
        { id: 'rclone', group: 'system', name: 'rclone', kind: 'external', requiredBy: ['网盘接入（rclone 远程）'], why: '接入 OneDrive / Google Drive / Dropbox / S3 等 rclone 远程网盘并导入知识库。不使用 rclone 网盘时无需安装。', impact: manualImpact, installer: { type: 'manual', command: process.platform === 'win32' ? 'winget install Rclone.Rclone' : 'sudo apt-get update && sudo apt-get install -y rclone' }, check: 'rclone' },
        { id: 'tesseract', group: 'system', name: 'Tesseract OCR', kind: 'external', requiredBy: ['办公文件工具箱（PDF OCR）'], why: '扫描版 PDF 做 OCR 文字识别时需要 tesseract 命令及语言包（如 chi_sim+eng）。', impact: manualImpact, installer: { type: 'manual', command: process.platform === 'win32' ? 'winget install UB-Mannheim.TesseractOCR' : 'sudo apt-get update && sudo apt-get install -y tesseract-ocr tesseract-ocr-chi-sim' }, check: 'tesseract' },

        // ── Python 扩展库 ──
        { id: 'py-pillow', group: 'python', name: 'Pillow', kind: 'external', requiredBy: ['表情包转 GIF/取首帧/感知去重', '图片加字/转 GIF', '办公图片压缩与格式转换', '视频质检'], why: 'Python 图像处理基础库。', impact: pipImpact, installer: { type: 'pip', packages: ['pillow'] }, check: 'pillow' },
        { id: 'py-numpy', group: 'python', name: 'NumPy', kind: 'external', requiredBy: ['代码动画视频（音频床与质检）'], why: '合成视频环境音床与逐帧亮度/冻结检测。', impact: pipImpact, installer: { type: 'pip', packages: ['numpy'] }, check: 'numpy' },
        { id: 'py-docx', group: 'python', name: 'python-docx', kind: 'external', requiredBy: ['办公文件工具箱（生成 Word）'], why: '创建 .docx 文档。', impact: pipImpact, installer: { type: 'pip', packages: ['python-docx'] }, check: 'pythonDocx' },
        { id: 'py-openpyxl', group: 'python', name: 'openpyxl', kind: 'external', requiredBy: ['办公文件工具箱（生成 Excel）'], why: '创建 .xlsx 表格。', impact: pipImpact, installer: { type: 'pip', packages: ['openpyxl'] }, check: 'openpyxl' },
        { id: 'py-pptx', group: 'python', name: 'python-pptx', kind: 'external', requiredBy: ['办公文件工具箱（生成 PPT）'], why: '创建 .pptx 演示文稿。', impact: pipImpact, installer: { type: 'pip', packages: ['python-pptx'] }, check: 'pythonPptx' },
        { id: 'py-pypdf', group: 'python', name: 'pypdf', kind: 'external', requiredBy: ['办公文件工具箱（PDF 合并/拆分/提取/压缩）', '知识库 PDF 解析'], why: '纯 Python 的 PDF 读写与抽取库。', impact: pipImpact, installer: { type: 'pip', packages: ['pypdf'] }, check: 'pypdf' },
        { id: 'py-pymupdf', group: 'python', name: 'PyMuPDF', kind: 'external', requiredBy: ['论文全文提取', '办公 PDF OCR 页面渲染', '知识库 PDF 解析'], why: '高质量解析 PDF 全文并把 PDF 页面渲染为图片。', impact: pipImpact, installer: { type: 'pip', packages: ['pymupdf'] }, check: 'pymupdf' },
        { id: 'py-pytesseract', group: 'python', name: 'pytesseract', kind: 'external', requiredBy: ['办公文件工具箱（PDF OCR）'], why: '调用本机 Tesseract 做 PDF 文字识别的 Python 封装。', impact: pipImpact, installer: { type: 'pip', packages: ['pytesseract'] }, check: 'pytesseract' },
        { id: 'py-cmcloud', group: 'python', name: '中国移动云盘 Python 依赖', kind: 'external', requiredBy: ['中国移动云盘浏览/下载/授权'], why: '内置移动云盘官方 CLI 需要 requests、pycryptodome、keyring 三个 Python 库。', impact: pipImpact, installer: { type: 'pip', packages: ['requests', 'pycryptodome', 'keyring'] }, check: 'cmcloud' },

        // ── 第三方服务与授权 ──
        { id: 'svc-qq', group: 'services', name: 'QQ 开放平台机器人凭据', kind: 'service', requiredBy: ['机器人上下线', '私聊/群聊消息', '扫码绑定'], why: '需要 AppID 与 AppSecret 才能连接 QQ 开放平台。', impact: '在设置页「接入与绑定」填写或扫码授权。', check: 'svc-qq' },
        { id: 'svc-llm', group: 'services', name: '大语言模型服务（DSH 宿主默认模型）', kind: 'service', requiredBy: ['日常对话', '翻译', '定时 AI 任务', '修复模型', '群聊摘要'], why: '对话与 AI 任务由 DeepSeek Harness 当前默认模型提供。', impact: '在 DeepSeek Harness 的模型设置中配置 provider 与 API Key。', check: 'svc-llm' },
        { id: 'svc-vision', group: 'services', name: '视觉理解 / 表情包管理模型', kind: 'service', optional: true, requiredBy: ['看图理解', '表情包自动命名打标签', '视频抽帧质检'], why: '多模态模型按 token 计费；不配置不影响文字聊天，表情包自动标注保持关闭也可正常使用。', impact: '在「模型与提示词」选择视觉模型或表情包管理模型。', check: 'svc-vision' },
        { id: 'svc-tts', group: 'services', name: '语音合成引擎凭据', kind: 'service', requiredBy: ['语音合成', '自动语音回复', '语音对话'], why: 'edge 引擎免费无需密钥；doubao / mimo / bailian / gpt-sovits / openai 兼容引擎需要各自 API Key 或本地服务地址。', impact: '在「语音与对话」选择引擎并填写对应密钥/地址。', check: 'svc-tts' },
        { id: 'svc-asr', group: 'services', name: '语音转文字接口', kind: 'service', optional: true, requiredBy: ['语音转文字', '语音对话模式', '音视频转写摘要'], why: '需要 OpenAI 兼容的 /audio/transcriptions 接口（如硅基流动 SenseVoice / Whisper）。', impact: '在「语音与对话」填写 ASR 接口地址、API Key 与模型。', check: 'svc-asr' },
        { id: 'svc-imagegen', group: 'services', name: '图片生成服务', kind: 'service', requiredBy: ['文生图/图生图', '表情包生成工坊', '表情包审图'], why: '默认可使用免费无 Key 的 Pollinations；图片编辑与自有模型需 OpenAI 兼容接口地址与 API Key。', impact: '在「图片与文件」配置图片生成服务；不配置时文生图仍可用免费通道。', check: 'svc-imagegen' },
        { id: 'svc-web', group: 'services', name: '公开网页/AI 公开接口', kind: 'service', requiredBy: ['联网搜索（Bing）', 'B 站视频解析', '热榜', 'QQ 音乐', '网页阅读', 'GitHub/版本检查'], why: '通过公网公开接口获取信息，不需要安装程序或填写密钥（需机器可联网）。', impact: '保持机器可访问公网；部分站点可能因网络或风控不可达。', check: 'svc-web' },
        { id: 'svc-drives', group: 'services', name: '网盘接入授权', kind: 'service', optional: true, requiredBy: ['AI 知识库网盘导入', '存储与缓存清理中心'], why: 'WebDAV 需填写地址与账号；rclone 需先配置远程；中国移动云盘/夸克网盘需在设置页扫码或粘贴授权码完成官方 OAuth。', impact: '在「文件与知识库」或「存储与缓存清理中心」按需配置。', check: 'svc-drives' },
    ];
}

function computeChecks(config = {}) {
    const python = findPython(config);
    const pyMods = python.version ? probePythonModules(python.bin) : null;
    const tts = config?.extras?.tts ?? {};
    const vendor = tts.vendor && typeof tts.vendor === 'object' ? tts.vendor : {};
    const edgeBin = str(tts.edgeTts) || str(process.env.EDGE_TTS_BIN) || 'edge-tts';
    const ffmpegBin = str(tts.ffmpegPath) || str(process.env.FFMPEG_BIN) || 'ffmpeg';
    const ffprobeBin = str(config?.extras?.mediaInsight?.ffprobePath) || 'ffprobe';
    const chrome = findChrome(config);
    const result = {};

    const set = (id, status, detail, extra = {}) => { result[id] = { status, detail, ...extra }; };
    const okMissing = (ok, okText, missingText) => ok ? ['ready', okText] : ['missing', missingText];

    // 内置组件
    {
        const specs = ['@tencent-connect/qqbot-connector', '@tencent-connect/qqbot-nodejs', 'qrcode', 'yaml', 'js-yaml'];
        const missing = specs.filter((s) => !nodeCanResolve(s));
        const [status, detail] = okMissing(missing.length === 0, `已随插件安装（${specs.length} 个依赖包均可加载）`, `缺少内置依赖：${missing.join('、')}；请重新安装插件`);
        set('core-sdk', status, detail);
    }
    {
        const ok = nodeCanResolve('silk-wasm');
        const [status, detail] = okMissing(ok, '已内置并可加载', '未检测到 silk-wasm（内置组件）；可在下方确认安装');
        set('silk-wasm', status, detail);
    }
    {
        const ok = nodeCanResolve('puppeteer-core');
        const [status, detail] = okMissing(ok, '已内置并可加载（仍需本机 Chromium/Chrome 浏览器本体）', '未检测到 puppeteer-core（内置组件）；可在下方确认安装');
        set('puppeteer-core', status, detail);
    }
    {
        const ok = existsSync(join(PLUGIN_ROOT, 'lib', 'extras', 'knowledge', 'cmcloud', 'scripts')) && existsSync(join(PLUGIN_ROOT, 'lib', 'extras', 'knowledge', 'quarkcloud', 'scripts', 'quark-drive.cjs'));
        const [status, detail] = okMissing(ok, '内置脚本完整（移动云盘 + 夸克网盘）', '内置网盘脚本缺失，请重新安装插件');
        set('cloud-scripts', status, detail);
    }

    // 系统组件与独立引擎
    {
        const [status, detail] = okMissing(Boolean(python.version), `Python ${python.version}（${python.bin}）`, `未找到可用的 Python（尝试过：${pythonCandidates(config).join(' / ')}）`);
        set('python', status, detail, { command: null });
    }
    {
        const r = probeBinary(ffmpegBin, ['-version']);
        const [status, detail] = okMissing(r.ok, firstLine(r.out).slice(0, 100) || 'ffmpeg 可用', r.err || '未找到 ffmpeg');
        set('ffmpeg', status, detail);
    }
    {
        const r = probeBinary(ffprobeBin, ['-version']);
        const [status, detail] = okMissing(r.ok, firstLine(r.out).slice(0, 100) || 'ffprobe 可用', r.err || '未找到 ffprobe（通常随 ffmpeg 安装）');
        set('ffprobe', status, detail);
    }
    {
        const r = probeBinary(edgeBin, ['--version']);
        let ok = r.ok;
        let version = firstLine(r.out);
        if (!ok && python.version) {
            const mod = pyMods?.pillow === undefined ? false : Boolean(spawnSync(python.bin, ['-c', 'import edge_tts'], { timeout: 5000 }).status === 0);
            if (mod) { ok = true; version = '可通过 python -m edge_tts 调用'; }
        }
        const [status, detail] = okMissing(ok, `${version || 'edge-tts 可用'}（${edgeBin}）`, `未找到 edge-tts 命令（当前：${edgeBin}）`);
        set('edge-tts', status, detail);
    }
    {
        const [status, detail] = okMissing(Boolean(chrome), chrome ? `${firstLine(chrome.version) || '浏览器可用'}（${chrome.path}）` : '未找到 Chromium / Chrome（可通过环境变量 CHROME_PATH 指定）');
        set('chromium', status, detail);
    }
    {
        const r = probeBinary('rclone', ['version']);
        const [status, detail] = okMissing(r.ok, firstLine(r.out).slice(0, 100) || 'rclone 可用', r.err || '未找到 rclone（仅 rclone 网盘接入需要）');
        set('rclone', status, detail);
    }
    {
        const r = probeBinary('tesseract', ['--version']);
        const [status, detail] = okMissing(r.ok, firstLine(r.out).slice(0, 100) || 'tesseract 可用', r.err || '未找到 tesseract（仅 PDF OCR 需要）');
        set('tesseract', status, detail);
    }

    // Python 扩展库
    {
        const pyOk = Boolean(python.version) && pyMods !== null;
        const pyDetail = !python.version ? '需要先安装 Python 3' : (!pyMods ? '无法探测 Python 模块' : '');
        const mod = (key, label, pkg) => {
            const ok = pyOk && pyMods[key] === true;
            set(pkg, ok ? 'ready' : 'missing', ok ? `已安装（${python.bin}）` : (pyDetail || `未安装（在 ${python.bin} 中未找到）`));
        };
        mod('pillow', 'Pillow', 'pillow');
        mod('numpy', 'NumPy', 'numpy');
        mod('pythonDocx', 'python-docx', 'pythonDocx');
        mod('openpyxl', 'openpyxl', 'openpyxl');
        mod('pythonPptx', 'python-pptx', 'pythonPptx');
        mod('pypdf', 'pypdf', 'pypdf');
        mod('pymupdf', 'PyMuPDF', 'pymupdf');
        mod('pytesseract', 'pytesseract', 'pytesseract');
        mod('cmcloud', 'requests / pycryptodome / keyring', 'cmcloud');
        if (!pyMods && pyOk) for (const key of ['pillow', 'numpy', 'pythonDocx', 'openpyxl', 'pythonPptx', 'pypdf', 'pymupdf', 'pytesseract', 'cmcloud']) set(key, 'missing', '无法探测 Python 模块');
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
        const provider = str(tts.provider) || 'edge';
        let ok = true; let why = '';
        if (provider === 'edge') {
            const er = probeBinary(edgeBin, ['--version']);
            ok = er.ok || result['edge-tts']?.status === 'ready';
            why = ok ? 'edge 免费引擎可用（无需 API Key）' : 'edge 引擎需要 edge-tts 命令（见上方）';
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
        if (installer?.type === 'pip') installer.command = `${python.bin} -m pip install --user ${installer.packages.join(' ')}`;
        if (installer?.type === 'npm') installer.command = `npm install --no-save --ignore-scripts --prefix "${PLUGIN_ROOT}" ${installer.packages.join(' ')}`;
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
            installer: installer ? { type: installer.type, packages: installer.packages ?? [], command: installer.command, canAutoExec: installer.type === 'pip' || installer.type === 'npm' } : null,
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
    };
    return { generatedAt: new Date().toISOString(), summary, groups: DEPENDENCY_GROUPS, items };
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
        return { ok: false, code: 'deps/manual', error: '这是系统组件或第三方服务，插件不会自动安装；请按安装说明手动执行或到对应设置中配置。' };
    }
    if (options.confirmed !== true) {
        return { ok: false, code: 'deps/confirm-required', error: '外部依赖安装需要用户确认：请先在确认框中确认后再执行。' };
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
