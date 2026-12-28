/**
 * 诊断报告生成与导出（v0.17.0）。
 * 报告尽量详细：运行环境、所选范围、汇总统计、每个大项/子项的状态与说明、
 * 修复动作与结果、修复模型给出的备注、脱敏后的相关配置、数据路径清单。
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ALL_REPAIR_ITEMS } from './catalog.js';

const SECRET_KEY_RE = /(secret|token|password|apiKey|appSecret|key)$/i;

const STATUS_ICON = { ok: '✅ 正常', warn: '⚠️ 警告', fail: '❌ 异常' };

function stripSecrets(value, depth = 0) {
    if (depth > 6) return '[depth-limit]';
    if (Array.isArray(value)) return value.slice(0, 200).map((v) => stripSecrets(v, depth + 1));
    if (!value || typeof value !== 'object') return value;
    const out = {};
    for (const [k, v] of Object.entries(value)) {
        if (SECRET_KEY_RE.test(k) && typeof v === 'string' && v.trim()) {
            out[k] = v.length <= 8 ? '***' : `${v.slice(0, 3)}***${v.slice(-2)}（长度 ${v.length}）`;
        } else {
            out[k] = stripSecrets(v, depth + 1);
        }
    }
    return out;
}

function fmtTime(ts) {
    try {
        const d = new Date(ts);
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    } catch { return String(ts); }
}

function summarize(results) {
    const s = { total: 0, ok: 0, warn: 0, fail: 0 };
    for (const r of results ?? []) {
        const res = r.result ?? r.check ?? r;
        s.total += 1;
        if (res.status === 'ok') s.ok += 1;
        else if (res.status === 'warn') s.warn += 1;
        else if (res.status === 'fail') s.fail += 1;
    }
    return s;
}

export function buildRepairReport(input = {}) {
    const generatedAt = input.generatedAt ?? Date.now();
    const appId = String(input.appId ?? 'default');
    const mode = input.mode ?? 'diagnose';
    const selections = Array.isArray(input.selections) ? input.selections : [];
    const diagResults = input.diagnosticResults ?? [];
    const repairResults = input.repairResults ?? [];
    const model = input.model ?? null;
    const modelNotes = Array.isArray(input.modelNotes) ? input.modelNotes : [];
    const config = input.config ?? {};
    const paths = input.paths ?? null;
    const journalTail = input.journalTail ?? [];

    const diagById = new Map(diagResults.map((r) => [r.id, r.result ?? r]));
    const repairById = new Map(repairResults.map((r) => [r.id, r]));
    const stats = summarize(diagResults);
    const repairStats = {
        attempted: repairResults.length,
        fixed: repairResults.filter((r) => r.repair?.ok && !r.repair?.skipped).length,
        skipped: repairResults.filter((r) => r.repair?.skipped).length,
        manual: repairResults.filter((r) => r.repair?.manual).length,
        failed: repairResults.filter((r) => r.repair && !r.repair.ok && !r.repair.manual).length,
    };

    const lines = [];
    lines.push(`# dsh-qqbot-ultra 诊断报告`);
    lines.push('');
    lines.push(`- **机器人（appId）**：${appId}`);
    lines.push(`- **操作类型**：${mode === 'repair' ? '诊断并自动修复' : '诊断'}`);
    lines.push(`- **生成时间**：${fmtTime(generatedAt)}`);
    lines.push(`- **插件版本**：${input.pluginVersion ?? 'unknown'}`);
    lines.push(`- **运行环境**：Node ${process.version} / ${process.platform} ${process.arch}`);
    lines.push(`- **诊断范围**：${selections.length ? selections.join('、') : `全部 ${ALL_REPAIR_ITEMS.length} 项`}`);
    lines.push(`- **修复模型**：${model && model.provider && model.model ? `${model.provider}/${model.model}` : '未使用'}`);
    lines.push('');
    lines.push(`## 一、诊断汇总`);
    lines.push('');
    lines.push('| 检查项总数 | ✅ 正常 | ⚠️ 警告 | ❌ 异常 |');
    lines.push('| --- | --- | --- | --- |');
    lines.push(`| ${stats.total} | ${stats.ok} | ${stats.warn} | ${stats.fail} |`);
    lines.push('');
    if (mode === 'repair') {
        lines.push('| 修复尝试 | 已修复 | 无需修复 | 需手动处理 | 修复失败 |');
        lines.push('| --- | --- | --- | --- | --- |');
        lines.push(`| ${repairStats.attempted} | ${repairStats.fixed} | ${repairStats.skipped} | ${repairStats.manual} | ${repairStats.failed} |`);
        lines.push('');
    }

    lines.push('## 二、逐项明细');
    lines.push('');
    let sectionIndex = 0;
    for (const cat of (input.catalog ?? [])) {
        const catItems = cat.items.filter((it) => diagById.has(it.id) || selections.length === 0 || selections.includes(it.id));
        if (!catItems.length) continue;
        sectionIndex += 1;
        lines.push(`### ${sectionIndex}. ${cat.icon ? `${cat.icon} ` : ''}${cat.title}`);
        lines.push('');
        lines.push(`${cat.subtitle ?? ''}`);
        lines.push('');
        for (const it of catItems) {
            const res = diagById.get(it.id);
            const rep = repairById.get(it.id)?.repair;
            lines.push(`#### ${STATUS_ICON[res?.status] ?? '❔ 未检查'} — ${it.label}（\`${it.id}\`）`);
            lines.push('');
            lines.push(`- 说明：${it.description}`);
            lines.push(`- 结果：${res?.detail ?? '本次未执行'}`);
            if (res?.hint) lines.push(`- 建议：${res.hint}`);
            if (rep) {
                if (rep.skipped) lines.push(`- 修复：检查通过，无需修复`);
                else if (rep.manual) lines.push(`- 修复：未自动修复（需手动处理）— ${rep.detail}`);
                else lines.push(`- 修复：${rep.ok ? '✅' : '❌'} ${rep.detail}`);
            }
            lines.push('');
        }
    }

    if (modelNotes.length) {
        lines.push('## 三、修复模型备注');
        lines.push('');
        for (const note of modelNotes) lines.push(`- ${note}`);
        lines.push('');
    }

    lines.push(`## ${modelNotes.length ? '四' : '三'}、数据与配置快照`);
    lines.push('');
    lines.push('### 数据路径');
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(paths ?? {}, null, 2));
    lines.push('```');
    lines.push('');
    lines.push('### 插件配置（已脱敏）');
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(stripSecrets(config), null, 2));
    lines.push('```');
    lines.push('');
    if (journalTail.length) {
        lines.push('### 最近修复日志');
        lines.push('');
        lines.push('```json');
        lines.push(JSON.stringify(journalTail, null, 2));
        lines.push('```');
        lines.push('');
    }
    lines.push('---');
    lines.push('');
    lines.push('> 报告由 dsh-qqbot-ultra「诊断与修复」自动生成。配置快照中的敏感字段已脱敏。');
    lines.push('');

    const markdown = lines.join('\n');
    const json = {
        schema: 'dsh-qqbot-ultra/repair-report@1',
        generatedAt,
        appId,
        mode,
        pluginVersion: input.pluginVersion ?? 'unknown',
        environment: { node: process.version, platform: process.platform, arch: process.arch },
        model,
        selections,
        stats,
        repairStats,
        diagnostics: diagResults.map((r) => ({ id: r.id, ...(r.result ?? r) })),
        repairs: repairResults.map((r) => ({ id: r.id, check: r.check, repair: r.repair })),
        modelNotes,
        paths,
        config: stripSecrets(config),
        journalTail,
    };
    return { markdown, json };
}

function tailJsonl(file, maxLines = 20) {
    try {
        if (!existsSync(file)) return [];
        const lines = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean);
        return lines.slice(-maxLines).map((line) => {
            try { return JSON.parse(line); } catch { return { raw: line }; }
        });
    } catch { return []; }
}

/** 把报告写入 <PLUGIN_HOME>/exports，返回绝对路径。 */
export function exportRepairReport(input, paths, home) {
    const dir = paths?.exports ?? join(home, 'exports');
    mkdirSync(dir, { recursive: true });
    const { markdown, json } = buildRepairReport({ ...input, paths, journalTail: input.journalTail ?? tailJsonl(paths?.repairJournal) });
    const stamp = new Date(input.generatedAt ?? Date.now()).toISOString().replace(/[:.]/g, '-');
    const base = `repair-report-${String(input.appId ?? 'default').replace(/[^a-zA-Z0-9_-]/g, '_')}-${stamp}`;
    const mdFile = join(dir, `${base}.md`);
    const jsonFile = join(dir, `${base}.json`);
    writeFileSync(mdFile, markdown, 'utf8');
    writeFileSync(jsonFile, JSON.stringify(json, null, 2), 'utf8');
    return { mdFile, jsonFile, dir, markdown, json, relativeDir: home ? relative(home, dir) : dir };
}