import { createManagedInterval, stopManagedTimer } from '../../process/supervisor.js';
/**
 * F8 本地自动投递箱（热文件夹）：监控指定文件夹，丢进文件自动转换为目标格式。
 *  - 转换完成：原文件移入「已完成」子目录，转换产物同时保存到解码器输出目录与「已完成」子目录；
 *  - 转换失败：原文件移入「失败」子目录，并在旁边写出中文原因 `<文件名>.失败原因.txt`；
 *  - 稳定性判断：文件大小与修改时间连续两次扫描保持一致才处理，避免复制到一半被截断；
 *  - 多机器人隔离：每个机器人使用各自的投递目录；定时器调用 unref() 且提供 close()，绝不阻塞进程退出；
 *  - 纯本地转换，不调用模型、不消耗 Token。
 */
import { existsSync, mkdirSync, readdirSync, statSync, renameSync, copyFileSync, writeFileSync } from 'node:fs';
import { moveFileSafeSync } from './dedupe.js';
import { basename, extname, join, resolve } from 'node:path';

const IGNORE_EXT = new Set(['.part', '.crdownload', '.download', '.tmp', '.partial', '.swp']);

export function createHotFolderWatcher({ dir, to = 'txt', convertFile, intervalMs = 1500, onEvent, logger = console } = {}) {
    const rootDir = resolve(String(dir || '').trim());
    if (!dir || !rootDir) throw new Error('投递箱目录不能为空');
    mkdirSync(rootDir, { recursive: true });
    const doneDir = join(rootDir, '已完成');
    const failDir = join(rootDir, '失败');
    mkdirSync(doneDir, { recursive: true });
    mkdirSync(failDir, { recursive: true });

    const pending = new Map(); // name -> { size, mtimeMs, firstSeen }
    const inFlight = new Set();
    const recentLogs = [];
    let timer = null;
    let closed = false;
    let running = false;

    const record = (entry) => {
        const row = { at: Date.now(), ...entry };
        recentLogs.unshift(row);
        if (recentLogs.length > 50) recentLogs.length = 50;
        try { onEvent?.(row); } catch { /* 回调异常不影响投递 */ }
        logger?.info?.(`[decoder hotfolder] ${entry.status}: ${entry.name}`);
    };

    const uniqueIn = (folder, fileName) => {
        const ext = extname(fileName), stem = basename(fileName, ext);
        let candidate = join(folder, fileName), n = 1;
        while (existsSync(candidate)) { candidate = join(folder, `${stem}-${n++}${ext}`); }
        return candidate;
    };

    async function processFile(filePath) {
        const key = resolve(filePath);
        if (inFlight.has(key)) return { ok: false, skipped: true, name, reason: '该文件正在转换中' };
        inFlight.add(key);
        const name = basename(filePath);
        try {
            const target = String(to || 'txt').trim() || 'txt';
            const res = await convertFile(filePath, target, {});
            // 原文件移入已完成目录（不覆盖同名原文件）
            let archivedSrc = '';
            try {
                archivedSrc = uniqueIn(doneDir, name);
                moveFileSafeSync(filePath, archivedSrc);
            } catch (moveErr) {
                record({ name, status: 'archived-warn', message: `转换成功，但原文件归档失败：${moveErr.message}` });
            }
            // 把转换产物复制一份到投递箱「已完成」目录，方便用户在固定位置直接拿走
            let delivered = res.output;
            try {
                if (res.output && existsSync(res.output)) {
                    delivered = uniqueIn(doneDir, basename(res.output));
                    copyFileSync(res.output, delivered);
                }
            } catch { /* 输出目录里的结果仍在 */ }
            pending.delete(name);
            record({ name, status: 'ok', target: res.to || target, output: delivered || res.output, message: `已转换为 ${target.toUpperCase()}（耗时 ${res.elapsedMs ?? '?'}ms）` });
            return { ok: true, name, output: delivered || res.output, archivedSrc };
        } catch (err) {
            const reason = err instanceof Error ? err.message : String(err);
            try {
                const targetFail = uniqueIn(failDir, name);
                if (existsSync(filePath)) {
                    moveFileSafeSync(filePath, targetFail);
                    writeFileSync(`${targetFail}.失败原因.txt`, `文件：${name}\n时间：${new Date().toLocaleString('zh-CN')}\n目标格式：${to}\n失败原因：${reason}\n处理建议：请根据上方原因调整文件或安装/配置所需外部工具后，把文件重新放入投递箱根目录。\n`, 'utf8');
                }
            } catch { /* 归档失败也要保证提示已记录 */ }
            pending.delete(name);
            record({ name, status: 'failed', error: reason, message: `转换失败：${reason}` });
            return { ok: false, name, error: reason };
        } finally {
            inFlight.delete(key);
        }
    }

    async function tick({ force = false } = {}) {
        if (closed || running) return [];
        running = true;
        const results = [];
        try {
            const entries = readdirSync(rootDir, { withFileTypes: true });
            const now = Date.now();
            const currentNames = new Set();
            for (const ent of entries) {
                if (!ent.isFile()) continue;
                const name = ent.name;
                if (name.startsWith('.') || name.endsWith('.失败原因.txt')) continue;
                if (IGNORE_EXT.has(extname(name).toLowerCase())) continue;
                currentNames.add(name);
                const p = join(rootDir, name);
                if (inFlight.has(p)) continue;
                let st;
                try { st = statSync(p); } catch { continue; }
                const prev = pending.get(name);
                if (!prev || prev.size !== st.size || prev.mtimeMs !== st.mtimeMs) {
                    pending.set(name, { size: st.size, mtimeMs: st.mtimeMs, firstSeen: now });
                    continue;
                }
                // 连续两次观察到一致，且至少稳定了 intervalMs 毫秒（或手动强制）
                if (!force && now - prev.firstSeen < Math.min(intervalMs, 1500)) continue;
                results.push(await processFile(p));
            }
            // 清理已经不在根目录里的待处理记录
            for (const name of [...pending.keys()]) if (!currentNames.has(name)) pending.delete(name);
        } catch (err) {
            logger?.warn?.(`[decoder hotfolder] 扫描投递箱异常：${err instanceof Error ? err.message : err}`);
        } finally {
            running = false;
        }
        return results;
    }

    const start = () => {
        if (timer || closed) return;
        timer = createManagedInterval('external', () => { void tick(); }, Math.max(500, Number(intervalMs) || 1500), { label: 'decoderHotFolder' });
    };
    const close = () => {
        closed = true;
        if (timer) stopManagedTimer(timer);
        timer = null;
    };

    start();
    return { dir: rootDir, doneDir, failDir, targetFormat: to, tick, processFile, status: () => ({ enabled: !closed, dir: rootDir, doneDir, failDir, targetFormat: to, closed, recentLogs: recentLogs.slice(0, 20) }), close };
}
