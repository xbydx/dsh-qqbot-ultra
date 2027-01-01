/**
 * F10 重复文件与相似图片查重（纯本地 SHA-256 + dHash 感知哈希，0 Token）：
 *  安全铁律：
 *  1. 扫描永远只读，绝不移动或删除任何文件；
 *  2. 清理必须由调用方显式传入 confirmed=true，且文件必须在允许的根目录白名单内；
 *  3. 清理前逐个重新核对 SHA-256 与文件大小——自扫描后被修改过的文件一律跳过；
 *  4. 保留每个分组的 keep（首个保留项）绝不动，只处理勾选的 duplicates；
 *  5. 默认把重复项移动到本机器人隔离区 `dedupe-quarantine/<批次>/` 并写入恢复清单，支持一键还原，
 *     不永久抹除用户文件（确需彻底清空隔离区需单独二次确认）。
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, copyFileSync, unlinkSync, statSync, lstatSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { readJimp } from './media-extra.js';

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif']);
const SKIP_DIRS = new Set(['.git', 'node_modules', '.trash', '__MACOSX', '.idea', '.vscode']);

export function isInsidePath(root, target) {
    const r = resolve(root), t = resolve(target);
    return t === r || t.startsWith(r.endsWith(sep) ? r : r + sep);
}

export function sha256File(filePath) {
    return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

async function dhashHex(filePath) {
    try {
        const img = await readJimp(filePath);
        img.grayscale().resize(9, 8);
        const d = img.bitmap.data;
        let hex = '';
        let bits = '';
        for (let y = 0; y < 8; y += 1) {
            for (let x = 0; x < 8; x += 1) {
                const left = d[(y * 9 + x) * 4];
                const right = d[(y * 9 + x + 1) * 4];
                bits += left > right ? '1' : '0';
            }
        }
        for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
        return hex;
    } catch { return ''; }
}

export function hammingHex(a, b) {
    if (!a || !b || a.length !== b.length) return 999;
    let n = 0;
    for (let i = 0; i < a.length; i += 1) {
        let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
        while (x) { n += x & 1; x >>= 1; }
    }
    return n;
}

function walkFiles(root, maxFiles) {
    const out = [];
    const visit = (dir) => {
        if (out.length >= maxFiles) return;
        let entries = [];
        try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const ent of entries) {
            if (out.length >= maxFiles) break;
            if (ent.name.startsWith('.') || SKIP_DIRS.has(ent.name) || ent.name === 'dedupe-quarantine') continue;
            const p = join(dir, ent.name);
            try {
                const st = lstatSync(p);
                if (st.isSymbolicLink()) continue; // 不跟随软链接，防止越界或死循环
                if (st.isDirectory()) visit(p);
                else if (st.isFile()) out.push({ path: p, size: st.size });
            } catch { /* 权限不足等跳过 */ }
        }
    };
    visit(resolve(root));
    return out;
}

/** 扫描精确重复与相似图片（只读） */
export async function scanDuplicates({ roots = [], minBytes = 0, maxFiles = 3000, includeSimilar = true, hammingThreshold = 6 } = {}) {
    const cleanRoots = (Array.isArray(roots) ? roots : [roots]).map((r) => resolve(String(r))).filter(Boolean);
    const seenPath = new Set();
    const allFiles = [];
    for (const r of cleanRoots) {
        for (const f of walkFiles(r, maxFiles)) {
            if (seenPath.has(f.path)) continue;
            seenPath.add(f.path);
            if (f.size >= Math.max(0, Number(minBytes) || 0)) allFiles.push(f);
            if (allFiles.length >= maxFiles) break;
        }
        if (allFiles.length >= maxFiles) break;
    }

    const hashes = {}; // path -> sha256（仅组内参与比对的文件，清理时复核）
    const sizes = {}; // path -> size
    const groups = [];
    const exactDupSet = new Set();

    // 按文件大小分组，大小相同再算 SHA-256
    const bySize = new Map();
    for (const f of allFiles) {
        if (!bySize.has(f.size)) bySize.set(f.size, []);
        bySize.get(f.size).push(f.path);
    }
    for (const [size, paths] of bySize) {
        if (paths.length < 2) continue;
        const byHash = new Map();
        for (const p of paths) {
            try {
                const h = sha256File(p);
                if (!byHash.has(h)) byHash.set(h, []);
                byHash.get(h).push(p);
            } catch { /* 文件读取中消失则跳过 */ }
        }
        for (const [hash, list] of byHash) {
            if (list.length < 2) continue;
            // 文件名短、路径浅的优先作为保留项
            const sorted = [...list].sort((a, b) => basename(a).length - basename(b).length || a.length - b.length);
            const keep = sorted[0];
            const duplicates = sorted.slice(1);
            hashes[keep] = hash; sizes[keep] = size;
            for (const d of duplicates) { hashes[d] = hash; sizes[d] = size; exactDupSet.add(d); }
            groups.push({ kind: 'exact', hash: hash.slice(0, 12), size, keep, duplicates, files: sorted });
        }
    }

    // 相似图片（dHash 汉明距离 ≤ 阈值），以非重复主图或精确组保留项为代表对比
    const similarGroups = [];
    if (includeSimilar) {
        const imageFiles = allFiles.filter((f) => IMAGE_EXT.has(extname(f.path).toLowerCase()) && f.size >= 2048 && !exactDupSet.has(f.path));
        const sample = imageFiles.slice(0, 800);
        const sigs = [];
        for (const f of sample) {
            const h = await dhashHex(f.path);
            if (h) sigs.push({ path: f.path, size: f.size, h });
        }
        const parent = sigs.map((_, i) => i);
        const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
        for (let i = 0; i < sigs.length; i += 1) {
            for (let j = i + 1; j < sigs.length; j += 1) {
                if (Math.abs(sigs[i].size - sigs[j].size) / Math.max(sigs[i].size, 1) > 1.5) continue; // 尺寸量级差太大直接跳过，减少误判
                if (hammingHex(sigs[i].h, sigs[j].h) <= hammingThreshold) {
                    const ri = find(i), rj = find(j);
                    if (ri !== rj) parent[rj] = ri;
                }
            }
        }
        const clusters = new Map();
        for (let i = 0; i < sigs.length; i += 1) {
            const r = find(i);
            if (!clusters.has(r)) clusters.set(r, []);
            clusters.get(r).push(sigs[i]);
        }
        let idx = 0;
        for (const list of clusters.values()) {
            if (list.length < 2) continue;
            const sorted = list.map((s) => s.path).sort((a, b) => a.length - b.length);
            for (const p of sorted) {
                try { if (!hashes[p]) hashes[p] = sha256File(p); sizes[p] = statSync(p).size; } catch { /* skip */ }
            }
            idx += 1;
            similarGroups.push({ kind: 'similar', id: `sim-${idx}`, keep: sorted[0], duplicates: sorted.slice(1), files: sorted, note: '感知哈希相似（可能为缩放/压缩/轻微裁剪版本），请人工预览确认后再勾选' });
        }
    }

    const totalExactBytes = groups.reduce((s, g) => s + g.duplicates.reduce((a, p) => a + (sizes[p] || 0), 0), 0);
    return {
        scannedFiles: allFiles.length,
        truncated: allFiles.length >= maxFiles,
        groups,
        similarGroups,
        summary: { exactGroups: groups.length, similarGroups: similarGroups.length, exactDuplicateBytes: totalExactBytes },
        manifest: { hashes, sizes, roots: cleanRoots, createdAt: Date.now() },
    };
}

/** 执行清理：把勾选确认的重复副本移入隔离区（绝不永久删除） */

/** 跨分区/跨盘安全移动文件：优先 renameSync，遇 EXDEV/EPERM 自动回退「复制后删除源文件」，绝不丢失数据 */
export function moveFileSafeSync(from, to) {
    try {
        renameSync(from, to);
    } catch (err) {
        if (err && (err.code === 'EXDEV' || err.code === 'EPERM')) {
            if (!statSync(from).isFile()) throw err;
            copyFileSync(from, to);
            try { unlinkSync(from); } catch { /* 源删除失败时保留双份也不丢数据 */ }
        } else {
            throw err;
        }
    }
}

export function quarantineDuplicates({ paths = [], protectedPaths = [], manifest = {}, allowedRoots = [], quarantineDir, confirmed = false } = {}) {
    if (confirmed !== true) return { ok: false, error: '查重清理需要明确确认（confirmed=true）才会移动文件；本次未做任何改动。' };
    const allowed = (Array.isArray(allowedRoots) ? allowedRoots : [allowedRoots]).filter(Boolean).map((r) => resolve(String(r)));
    const protect = new Set((protectedPaths || []).map((p) => resolve(String(p))));
    const hashes = manifest.hashes || {}, sizes = manifest.sizes || {};
    const batchId = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const qDir = resolve(quarantineDir || join(allowed[0] || process.cwd(), 'dedupe-quarantine', batchId));
    mkdirSync(qDir, { recursive: true });

    const moved = [], skipped = [];
    let reclaimedBytes = 0;
    for (const raw of [...new Set(paths)].slice(0, 2000)) {
        const p = resolve(String(raw || ''));
        if (!p || !allowed.some((r) => isInsidePath(r, p))) { skipped.push({ path: p, reason: '不在允许扫描的机器人目录范围内，已拒绝处理' }); continue; }
        if (protect.has(p)) { skipped.push({ path: p, reason: '属于保留项，保护不处理' }); continue; }
        if (!existsSync(p)) { skipped.push({ path: p, reason: '文件已不存在（可能已被移动）' }); continue; }
        try {
            const st = statSync(p);
            if (!st.isFile()) { skipped.push({ path: p, reason: '不是普通文件' }); continue; }
            if (sizes[p] !== undefined && st.size !== sizes[p]) { skipped.push({ path: p, reason: '文件大小与扫描时不一致，已安全跳过' }); continue; }
            const curHash = sha256File(p);
            if (hashes[p] && curHash !== hashes[p]) { skipped.push({ path: p, reason: '文件内容自扫描后已变化，已安全跳过' }); continue; }
            // 移入隔离区，保留原名防重名
            const ext = extname(p), stem = basename(p, ext);
            let dest = join(qDir, basename(p)), n = 1;
            while (existsSync(dest)) dest = join(qDir, `${stem}-${n++}${ext}`);
            moveFileSafeSync(p, dest);
            moved.push({ from: p, to: dest, bytes: st.size });
            reclaimedBytes += st.size;
        } catch (err) {
            skipped.push({ path: p, reason: `移动失败：${err instanceof Error ? err.message : String(err)}` });
        }
    }
    writeFileSync(join(qDir, 'quarantine-manifest.json'), JSON.stringify({ batchId, createdAt: Date.now(), moved }, null, 2), 'utf8');
    return { ok: true, batchId, quarantineDir: qDir, movedCount: moved.length, skippedCount: skipped.length, reclaimedBytes, moved, skipped };
}

/** 还原某次隔离批次到原位置（若原位置已有新文件，自动改名恢复，绝不覆盖现有文件） */
export function restoreQuarantine({ quarantineDir, allowedRoots = [], confirmed = false } = {}) {
    if (confirmed !== true) return { ok: false, error: '还原文件需要明确确认。' };
    const qDir = resolve(String(quarantineDir || ''));
    const manifestPath = join(qDir, 'quarantine-manifest.json');
    if (!existsSync(manifestPath)) return { ok: false, error: '未找到该隔离批次的恢复清单（quarantine-manifest.json）' };
    const allowed = (Array.isArray(allowedRoots) ? allowedRoots : [allowedRoots]).filter(Boolean).map((r) => resolve(String(r)));
    const list = JSON.parse(readFileSync(manifestPath, 'utf8'))?.moved || [];
    const restored = [], skipped = [];
    for (const m of list) {
        const orig = resolve(String(m.from || ''));
        if (!allowed.some((r) => isInsidePath(r, orig))) { skipped.push({ from: orig, reason: '原路径不在允许的机器人目录内' }); continue; }
        if (!existsSync(m.to)) { skipped.push({ from: orig, reason: '隔离区中的文件已被取走' }); continue; }
        try {
            mkdirSync(resolve(orig, '..'), { recursive: true });
            let target = orig;
            if (existsSync(target)) {
                const ext = extname(orig), stem = basename(orig, ext);
                let n = 1;
                while (existsSync(target)) target = join(resolve(orig, '..'), `${stem}-restored-${n++}${ext}`);
            }
            moveFileSafeSync(m.to, target);
            restored.push({ from: m.to, to: target });
        } catch (err) {
            skipped.push({ from: orig, reason: err instanceof Error ? err.message : String(err) });
        }
    }
    return { ok: true, restoredCount: restored.length, skippedCount: skipped.length, restored, skipped };
}
