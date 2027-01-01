/**
 * v0.52.0 插件一键升级与回滚工具（纯 Node，无第三方依赖）。
 * 只用 npm registry 元数据 + tarball；升级前自动把当前 lib/locale/资源/package.json 等打包成回滚 ZIP。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { createZip } from '../../shared/zip.js';

export const UPDATER_FILES = ['package.json', 'README.md', 'README_EN.md', 'CHANGELOG.md', 'CHANGELOG_EN.md', 'LICENSE', 'INSTALL_GITHUB.md', 'cordis.yml', 'cordis.patch.yml', 'install.sh'];
export const UPDATER_DIRS = ['lib', 'locale', 'assets'];

export function compareVersions(a, b) {
    const parse = (v) => String(v ?? '').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; });
    const pa = parse(a), pb = parse(b);
    for (let i = 0; i < 3; i += 1) {
        if ((pa[i] || 0) > (pb[i] || 0)) return 1;
        if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    }
    return 0;
}

export function readRootVersion(root) {
    try { return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version || '0.0.0'; } catch { return '0.0.0'; }
}

function walkFiles(base, rel, out) {
    const abs = join(base, rel);
    if (!existsSync(abs)) return;
    const st = statSync(abs);
    if (st.isFile()) { out.push(rel); return; }
    if (!st.isDirectory()) return;
    for (const e of readdirSync(abs, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === '.git' || e.name === '__pycache__' || e.name.endsWith('.pyc')) continue;
        walkFiles(base, join(rel, e.name), out);
    }
}

/** 打包当前插件代码为回滚 ZIP（store-only，体积可控）。 */
export function backupPluginFiles(root) {
    const entries = [];
    for (const f of UPDATER_FILES) {
        const p = join(root, f);
        if (existsSync(p) && statSync(p).isFile()) entries.push({ name: f.replace(/\\/g, '/'), data: readFileSync(p) });
    }
    for (const d of UPDATER_DIRS) {
        const list = [];
        walkFiles(root, d, list);
        for (const rel of list) entries.push({ name: rel.replace(/\\/g, '/'), data: readFileSync(join(root, rel)) });
    }
    return createZip(entries);
}

/** 解压 store-only ZIP（与 shared/zip.js 对称，支持 restore）。 */
export function extractStoredZip(buf) {
    const out = [];
    let offset = 0;
    const b = Buffer.from(buf);
    while (offset + 30 <= b.length && b.readUInt32LE(offset) === 0x04034b50) {
        const method = b.readUInt16LE(offset + 8);
        const crc = b.readUInt32LE(offset + 14);
        const size = b.readUInt32LE(offset + 18);
        const nameLen = b.readUInt16LE(offset + 26);
        const extraLen = b.readUInt16LE(offset + 28);
        const name = b.slice(offset + 30, offset + 30 + nameLen).toString('utf8');
        const dataStart = offset + 30 + nameLen + extraLen;
        const data = b.slice(dataStart, dataStart + size);
        if (method !== 0) throw new Error(`回滚包包含非 store 压缩条目（method=${method}）：${name}`);
        out.push({ name, data });
        offset = dataStart + size;
    }
    return out;
}

/** 解析 npm tarball（.tgz）为 [{name, data}]，只保留 package/ 下文件。 */
export function extractTarGz(buf) {
    const tar = gunzipSync(Buffer.from(buf));
    const out = [];
    let offset = 0;
    while (offset + 512 <= tar.length) {
        const header = tar.slice(offset, offset + 512);
        let empty = true;
        for (const byte of header) if (byte !== 0) { empty = false; break; }
        if (empty) break;
        const rawName = header.slice(0, 100).toString('utf8').replace(/\0.*$/, '');
        const prefix = header.slice(345, 500).toString('utf8').replace(/\0.*$/, '');
        const name = (prefix ? `${prefix}/${rawName}` : rawName).replace(/\\/g, '/');
        const sizeText = header.slice(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
        const size = parseInt(sizeText, 8) || 0;
        const type = header[156] === 0 ? '0' : String.fromCharCode(header[156]);
        offset += 512;
        const data = tar.slice(offset, offset + size);
        offset += Math.ceil(size / 512) * 512;
        if (type !== '0' && type !== '\0') continue;
        const rel = name.replace(/^package\//, '');
        if (!rel || rel.startsWith('/') || rel.includes('..')) continue;
        out.push({ name: rel, data });
    }
    return out;
}

function writeEntry(root, rel, data) {
    const target = resolve(root, rel);
    const rootAbs = resolve(root);
    if (target !== rootAbs && !target.startsWith(rootAbs + sep)) throw new Error(`非法更新路径：${rel}`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
}

/** 把 staging 条目覆盖到插件根目录（仅白名单顶层文件/目录）。 */
export function applyStagedFiles(root, entries) {
    const allowedTop = new Set([...UPDATER_FILES, ...UPDATER_DIRS]);
    let written = 0;
    for (const e of entries) {
        const top = String(e.name).split('/')[0];
        if (!allowedTop.has(top)) continue;
        writeEntry(root, e.name, e.data);
        written += 1;
    }
    return written;
}

export function restoreBackupZip(root, zipBuf) {
    const entries = extractStoredZip(zipBuf);
    let written = 0;
    for (const e of entries) { writeEntry(root, e.name, e.data); written += 1; }
    return written;
}

export function verifyIntegrity(buf, integrity) {
    if (!integrity || !String(integrity).startsWith('sha512-')) return true;
    const expected = String(integrity).slice('sha512-'.length);
    const actual = createHash('sha512').update(buf).digest('base64');
    return expected === actual;
}

export async function fetchLatestMetadata(fetchImpl = globalThis.fetch) {
    if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持 fetch');
    const r = await fetchImpl('https://registry.npmjs.org/dsh-qqbot-ultra/latest', { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`查询 npm registry 失败：HTTP ${r.status}`);
    const j = await r.json();
    return {
        name: j.name || 'dsh-qqbot-ultra',
        version: String(j.version || ''),
        tarball: String(j.dist?.tarball || ''),
        integrity: String(j.dist?.integrity || ''),
        shasum: String(j.dist?.shasum || ''),
        description: String(j.description || ''),
        homepage: String(j.homepage || ''),
        repository: j.repository?.url || '',
    };
}
