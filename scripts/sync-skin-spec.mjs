#!/usr/bin/env node
/**
 * 同步官方开源规范仓库 dsh-qqbot-ultra-skin → 插件内置同源副本
 *
 * 用法：
 *   node scripts/sync-skin-spec.mjs [--repo /path/to/dsh-qqbot-ultra-skin]
 * 默认 --repo 取主项目同级目录 ../dsh-qqbot-ultra-skin。
 *
 * 同步后：
 *   lib/extras/mods/bundled/spec/       与仓库根目录规范文档 + mod.schema.json 字节级一致
 *   lib/extras/mods/bundled/template/   与仓库 template/ 目录字节级一致
 *   lib/extras/mods/bundled/examples/   与仓库 examples/<各示例目录>/ 字节级一致
 *   同时把每个 examples/<name>/ 打包为仓库内可直接导入的 examples/<id>-<version>.zip
 */
import { existsSync, readdirSync, mkdirSync, cpSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';

export const SPEC_FILES = ['README.md', 'MOD_SPEC.md', 'ICON_SPEC.md', 'TABS_SPEC.md', 'PERMISSIONS.md', 'CONTRIBUTING.md', 'mod.schema.json', 'LICENSE'];

export function readDirAsMap(dir) {
    const out = {};
    function walk(cur, prefix) {
        for (const name of readdirSync(cur).sort()) {
            const full = join(cur, name);
            const rel = prefix ? `${prefix}/${name}` : name;
            if (name === '.git' || name.startsWith('.versions') || name === 'node_modules') continue;
            if (requireStatIsDir(full)) walk(full, rel);
            else out[rel] = new Uint8Array(readFileSync(full));
        }
    }
    walk(dir, '');
    return out;
}

function requireStatIsDir(p) {
    return (awaitImportStatSync(p)).isDirectory();
}
import { statSync as awaitImportStatSync } from 'node:fs';

export function zipDirDeterministic(dir, filterRel) {
    const raw = readDirAsMap(dir);
    const filtered = {};
    for (const k of Object.keys(raw).sort()) {
        if (!filterRel || filterRel(k)) filtered[k] = raw[k];
    }
    return Buffer.from(zipSync(filtered, { level: 6 }));
}

export function syncSkinSpec(repoDir) {
    const pluginRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
    const bundled = join(pluginRoot, 'lib', 'extras', 'mods', 'bundled');
    const repo = resolve(repoDir);
    if (!existsSync(join(repo, 'MOD_SPEC.md')) || !existsSync(join(repo, 'mod.schema.json'))) {
        throw new Error(`规范仓库目录不完整：${repo}（应包含 MOD_SPEC.md 与 mod.schema.json）`);
    }

    const specOut = join(bundled, 'spec');
    rmSync(specOut, { recursive: true, force: true });
    mkdirSync(specOut, { recursive: true });
    for (const f of SPEC_FILES) {
        cpSync(join(repo, f), join(specOut, f));
    }

    const templateOut = join(bundled, 'template');
    rmSync(templateOut, { recursive: true, force: true });
    cpSync(join(repo, 'template'), templateOut, { recursive: true });

    const examplesOut = join(bundled, 'examples');
    rmSync(examplesOut, { recursive: true, force: true });
    mkdirSync(examplesOut, { recursive: true });
    const examplesSrc = join(repo, 'examples');
    const builtZips = [];
    for (const name of readdirSync(examplesSrc).sort()) {
        const srcDir = join(examplesSrc, name);
        if (!statSyncDir(srcDir)) continue;
        const mf = JSON.parse(readFileSync(join(srcDir, 'mod.json'), 'utf8'));
        cpSync(srcDir, join(examplesOut, name), { recursive: true });
        const zipName = `${mf.id}-${mf.version}.zip`;
        const zipBuf = zipDirDeterministic(srcDir);
        writeFileSync(join(examplesSrc, zipName), zipBuf);
        builtZips.push({ exampleDir: name, zipName, id: mf.id, version: mf.version, bytes: zipBuf.length });
    }

    const manifestMeta = {
        repoName: 'dsh-qqbot-ultra-skin',
        specFiles: SPEC_FILES,
        builtZips,
        syncedAt: new Date().toISOString(),
    };
    writeFileSync(join(bundled, 'bundled-manifest.json'), JSON.stringify(manifestMeta, null, 2), 'utf8');
    return { bundled, builtZips, specFiles: SPEC_FILES };
}

function statSyncDir(p) {
    try { return statSyncPath(p).isDirectory(); } catch { return false; }
}
import { statSync as statSyncPath } from 'node:fs';

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const ri = args.indexOf('--repo');
    const pluginRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
    const repo = ri >= 0 && args[ri + 1] ? resolve(args[ri + 1]) : resolve(pluginRoot, '..', 'dsh-qqbot-ultra-skin');
    const res = syncSkinSpec(repo);
    console.log(JSON.stringify(res, null, 2));
}
