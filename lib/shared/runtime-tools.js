/**
 * runtime-tools — 跨平台内置运行时与外部工具路径解析（v0.52.1）
 *
 * 目标：ffmpeg / ffprobe 改为外部安装依赖（不随插件 npm 包分发），
 * 优先使用设置页/环境变量显式指定的路径，其次探测系统安装位置与 PATH，
 * 再兼容旧版托管目录里的副本；Windows / macOS / Linux 统一通过 path.join 与
 * 参数数组调用，不依赖 shell 字符串；找不到时由调用方给出中文安装指引。
 */
import { existsSync, mkdirSync, copyFileSync, chmodSync, accessSync, constants, statSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, basename, delimiter, isAbsolute } from 'node:path';
import { spawn, spawnSync } from '../process/child-processes.js';

/** 平台数据根目录：%APPDATA% / ~/Library/Application Support / ~/.config */
export function platformDataDir(appName = 'dsh-qqbot') {
    const override = String(process.env.QQBOT_HOME || '').trim();
    if (override) return override;
    if (process.platform === 'win32') {
        const base = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming');
        return join(base, appName);
    }
    if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', appName);
    const base = process.env.XDG_DATA_HOME || process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
    return join(base, appName);
}

/** 插件托管工具目录（自动下载的二进制放这里，按平台/架构隔离） */
export function managedToolsDir() {
    return join(platformDataDir(), 'tools');
}

export function platformTag() {
    return `${process.platform}-${process.arch}`;
}

/** 确保 POSIX 文件可执行；node_modules 只读时复制到托管目录再 chmod */
export function ensureExecutable(file) {
    if (!file || !existsSync(file)) return file;
    if (process.platform === 'win32') return file;
    try {
        accessSync(file, constants.X_OK);
        return file;
    } catch { /* need chmod or copy */ }
    try {
        chmodSync(file, 0o755);
        accessSync(file, constants.X_OK);
        return file;
    } catch { /* fallback copy */ }
    try {
        const dstDir = join(managedToolsDir(), 'bin', platformTag());
        mkdirSync(dstDir, { recursive: true });
        const dst = join(dstDir, basename(file));
        if (!existsSync(dst)) copyFileSync(file, dst);
        chmodSync(dst, 0o755);
        return dst;
    } catch {
        return file;
    }
}

function findInDirs(names, dirs) {
    for (const dir of dirs) {
        if (!dir || !existsSync(dir)) continue;
        for (const name of names) {
            const p = join(dir, name);
            try {
                if (existsSync(p) && statSync(p).isFile()) return ensureExecutable(p);
            } catch { /* ignore */ }
        }
    }
    return '';
}

function findOnPath(names) {
    const envPath = process.env.PATH || process.env.Path || '';
    const dirs = envPath.split(delimiter).filter(Boolean);
    return findInDirs(names, dirs);
}

function systemDirs() {
    if (process.platform === 'win32') {
        const pf = process.env.ProgramFiles || 'C:\\Program Files';
        const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
        const local = process.env.LOCALAPPDATA || '';
        return [join(local, 'Microsoft', 'WinGet', 'Links'), join(pf, 'ffmpeg', 'bin'), join(pf86, 'ffmpeg', 'bin'), local];
    }
    if (process.platform === 'darwin') return ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/opt/local/bin'];
    return ['/usr/local/bin', '/usr/bin', '/snap/bin', '/usr/bin/local'];
}

/** 定位 ffmpeg（外部安装，统一顺序）：模块显式配置 → 环境变量 → 全局共享配置（如 decoder.ffmpegPath）→ 系统目录与 PATH → 旧版托管目录兼容副本 */
export function resolveFfmpegPath(explicit = '', sharedExplicit = '') {
    for (const cand of [explicit, process.env.FFMPEG_BIN, process.env.QQBOT_FFMPEG, sharedExplicit]) {
        const c = String(cand || '').trim();
        if (c && existsSync(c)) return ensureExecutable(c);
    }
    const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    const system = findInDirs([exe], systemDirs()) || findOnPath([exe]);
    if (system) return system;
    const managed = join(managedToolsDir(), 'ffmpeg', exe);
    if (existsSync(managed)) return ensureExecutable(managed);
    return findInDirs([exe], [join(managedToolsDir(), 'ffmpeg'), join(managedToolsDir(), 'bin', platformTag())]) || '';
}

/** 定位 ffprobe（外部安装）：显式配置/环境变量 → 已解析 ffmpeg 同目录兄弟文件 → 全局共享路径同目录 → 系统目录与 PATH → 旧版托管目录兼容副本 */
export function resolveFfprobePath(explicit = '', sharedFfmpegExplicit = '') {
    const cfg = String(explicit || process.env.FFPROBE_BIN || '').trim();
    if (cfg && existsSync(cfg)) return ensureExecutable(cfg);
    const exe = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
    const siblingDirs = [];
    const ff = resolveFfmpegPath('', sharedFfmpegExplicit);
    if (ff) siblingDirs.push(dirname(ff));
    const sibling = findInDirs([exe], siblingDirs);
    if (sibling) return sibling;
    const system = findInDirs([exe], systemDirs()) || findOnPath([exe]);
    if (system) return system;
    const managed = join(managedToolsDir(), 'ffprobe', exe);
    if (existsSync(managed)) return ensureExecutable(managed);
    return findInDirs([exe], [join(managedToolsDir(), 'ffprobe'), join(managedToolsDir(), 'bin', platformTag())]) || '';
}

/** 三平台外部 FFmpeg 安装中文提示（供依赖面板、诊断、解码器、TTS/ASR 共用同一口径） */
export function ffmpegInstallHint() {
    if (process.platform === 'win32') return 'Windows 可在终端执行 winget install --id Gyan.FFmpeg -e，或到 https://www.gyan.dev/ffmpeg/builds/ 下载 release 版并把 bin 目录加入系统 PATH';
    if (process.platform === 'darwin') return 'macOS 可在终端执行 brew install ffmpeg，或到 https://evermeet.cx/ffmpeg/ 下载后放入 /usr/local/bin';
    return 'Ubuntu/Debian 可执行 sudo apt-get update && sudo apt-get install -y ffmpeg；Fedora 执行 sudo dnf install -y ffmpeg；Arch 执行 sudo pacman -S ffmpeg';
}

export function resolveRclonePath(explicit = '') {
    const cfg = String(explicit || process.env.RCLONE_BIN || '').trim();
    if (cfg && existsSync(cfg)) return ensureExecutable(cfg);
    const exe = process.platform === 'win32' ? 'rclone.exe' : 'rclone';
    const managed = findInDirs([exe], [join(managedToolsDir(), 'rclone'), join(managedToolsDir(), 'bin', platformTag())]);
    if (managed) return managed;
    return findInDirs([exe], systemDirs()) || findOnPath([exe]) || '';
}

/** 托管 Chromium/Chrome 可执行文件查找（@puppeteer/browsers 安装到托管目录后） */
export function findManagedChrome() {
    const root = join(managedToolsDir(), 'chrome');
    if (!existsSync(root)) return '';
    const names = process.platform === 'win32' ? ['chrome.exe', 'chrome-headless-shell.exe'] : process.platform === 'darwin' ? ['Google Chrome for Testing', 'Chromium', 'chrome-headless-shell'] : ['chrome', 'chrome-headless-shell'];
    const stack = [root];
    let guard = 0;
    while (stack.length && guard < 2000) {
        guard += 1;
        const dir = stack.pop();
        let entries = [];
        try { entries = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
        for (const ent of entries) {
            const p = join(dir, ent.name);
            if (ent.isDirectory()) {
                if (ent.name.includes('chrome') || ent.name.includes('Chrome') || ent.name.includes('Chromium')) {
                    // macOS .app bundle
                    if (process.platform === 'darwin' && ent.name.endsWith('.app')) {
                        const mac = join(p, 'Contents', 'MacOS', ent.name.replace(/\.app$/, ''));
                        if (existsSync(mac)) return ensureExecutable(mac);
                    }
                    stack.push(p);
                }
            } else if (names.includes(ent.name)) {
                return ensureExecutable(p);
            }
        }
    }
    return '';
}

/** 启动时快速校验一个二进制是否可执行（返回首行版本信息） */
export function probeTool(bin, args = ['-version'], timeout = 6000) {
    if (!bin) return { ok: false, out: '', err: '未找到可执行文件' };
    try {
        const r = spawnSync(bin, args, { encoding: 'utf8', timeout, windowsHide: true });
        if (r.error) return { ok: false, out: '', err: r.error.code === 'ENOENT' ? '未找到命令' : r.error.message };
        const out = `${r.stdout || ''}\n${r.stderr || ''}`.trim();
        return { ok: r.status === 0, out, err: r.status === 0 ? '' : (out.split(/\r?\n/)[0] || `exit ${r.status}`) };
    } catch (err) {
        return { ok: false, out: '', err: err instanceof Error ? err.message : String(err) };
    }
}

/** 通用子进程执行：参数数组、超时强杀、收集 stdout/stderr（不经过 shell） */
export function runCollect(cmd, args = [], { timeout = 120000, cwd, maxBuffer = 8 * 1024 * 1024 } = {}) {
    return new Promise((resolvePromise) => {
        let stdout = ''; let stderr = ''; let done = false; let timedOut = false;
        let child;
        const finish = (result) => { if (done) return; done = true; clearTimeout(timer); resolvePromise({ ...result, stdout, stderr, timedOut }); };
        const timer = setTimeout(() => {
            timedOut = true;
            try { child?.kill('SIGKILL'); } catch { /* ignore */ }
            finish({ code: null, error: new Error('ETIMEDOUT') });
        }, timeout);
        try {
            child = spawn(cmd, args, { cwd, windowsHide: true });
        } catch (err) { finish({ code: null, error: err }); return; }
        child.stdout?.on('data', (d) => { stdout += String(d); if (stdout.length > maxBuffer) stdout = stdout.slice(-maxBuffer); });
        child.stderr?.on('data', (d) => { stderr += String(d); if (stderr.length > maxBuffer) stderr = stderr.slice(-maxBuffer); });
        child.on('error', (err) => finish({ code: null, error: err }));
        child.on('close', (code) => finish({ code, error: null }));
    });
}

export function isAbsolutePathLike(p) { return isAbsolute(String(p || '')); }
