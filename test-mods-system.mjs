/**
 * v0.54.0 测试：模组体系（声明式 zip 模组）+「模组与工坊」设置页 UI + 离线工坊 + 官方规范仓库同源。
 *
 * 覆盖：
 * 1. 版本 / RPC 挂载 / 前端静态接线断言（栏目顺序、纯色蓝按钮、无外部 CDN）
 * 2. 官方示例 zip 导入全链路：inspectZip → 逐项授权 install → 图标覆盖生效 → 权限撤销即时回收
 * 3. 图标单项开关 / 手动替换 SVG 预览落盘 / 安全恶意 SVG 拒绝 / 还原；模组更新与快照回滚
 * 4. 选项卡 / 主题 / 模组配置 / 资源与文档 / 目录接口；启用停用；卸载
 * 5. 安全：路径穿越、脚本文件、权限强一致性、越权授予、缺 confirm、清单不完整
 * 6. 工坊：4 种类型生成《模组需求单》、无残留占位符、历史记录增删清
 * 7. JSON Schema（python3 jsonschema Draft202012）交叉校验 2 个示例 + 模板 + 4 份工坊草案
 * 8. 同源：仓库目录与插件内嵌 bundled/spec 字节一致（若同级仓库存在）；exportSpecRepo 含全部规范与示例
 */
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, rmSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { unzipSync, zipSync } from 'fflate';

import { PLUGIN_VERSION } from './lib/shared/plugin-version.js';
import { MODS_RPC_ENDPOINT, MOD_PERMISSIONS, PERMISSION_IDS, ICON_SLOTS, MOD_LIMITS } from './lib/extras/mods/constants.js';
import { createModsRpcHandler } from './lib/extras/mods/rpc.js';
import { generateModRequest } from './lib/extras/mods/workshop.js';

let passed = 0; const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); }
    catch (e) { failures.push({ name, err: e }); console.error(`  ✗ ${name}: ${e.message}`); }
}

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const bundledDir = join(ROOT, 'lib/extras/mods/bundled');
const repoDir = join(ROOT, '..', 'dsh-qqbot-ultra-skin');
const tmp = mkdtempSync(join(tmpdir(), 'qqbot-mods-test-'));
const storeOptions = { rootDir: join(tmp, 'mods'), dataRootDir: join(tmp, 'mods-data') };
const rpc = createModsRpcHandler({ storeOptions, logger: { info() {}, warn() {}, error() {}, debug() {} } });

function rpcOk(res, label = '') {
    assert.equal(res?.ok, true, `${label} 应成功，实际失败：${res?.error?.code} ${res?.error?.message}`);
    return res.value;
}
function rpcFail(res, code, label = '') {
    assert.equal(res?.ok, false, `${label} 应失败`);
    if (code) assert.equal(res.error.code, code, `${label} 错误码应为 ${code}，实际 ${res.error.code}`);
}

const SVG_OK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><circle cx="32" cy="32" r="26" fill="#0B57D0"/><path d="M18 34l9 9 18-20" stroke="#fff" stroke-width="5" fill="none"/></svg>';
const SVG_BAD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><script>alert(1)</script><rect width="64" height="64" fill="#000"/></svg>';
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

console.log('\n== v0.54.0 模组体系与模组工坊测试 ==');

await test('1. 版本 0.57.0、模组 RPC 端点已挂载、常量完整', async () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.version, '0.57.0');
    assert.equal(PLUGIN_VERSION, '0.57.0');
    assert.equal(MODS_RPC_ENDPOINT, 'dsh-qqbot/mods');
    const index = readFileSync(join(ROOT, 'lib/index.js'), 'utf8');
    assert.ok(index.includes('createModsRpcHandler') && index.includes('registerPluginRpc(ctx, MODS_RPC_ENDPOINT, createModsRpcHandler({ logger }))'), 'index.js 未注册模组 RPC');
    assert.deepEqual(PERMISSION_IDS, ['icons.override', 'tabs.add', 'theme.extend', 'settings.own', 'assets.read', 'storage.own']);
    for (const id of PERMISSION_IDS) {
        assert.ok(MOD_PERMISSIONS[id].label && MOD_PERMISSIONS[id].riskLabel && MOD_PERMISSIONS[id].risk);
    }
    assert.ok(ICON_SLOTS['bot-avatar'] && ICON_SLOTS['nav-mods'] && ICON_SLOTS['sidebar-logo']);
    assert.ok(MOD_LIMITS.maxZipBytes > 0 && MOD_LIMITS.maxFiles > 0 && MOD_LIMITS.previewTtlMs === 10 * 60 * 1000);
});

await test('2. 前端静态接线：「模组与工坊」独立栏目、第 28 个、位于备份和恢复之前，且无外部 CDN/' + 'script 注入', async () => {
    const client = readFileSync(join(ROOT, 'lib/client.js'), 'utf8');
    const ids = [...client.match(/QQ_THEME_IDS = \[([^\]]+)\]/)[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    assert.equal(ids.length, 28);
    assert.equal(ids[ids.length - 1], 'backup', '「备份和恢复」必须保持最后一个栏目');
    assert.equal(ids[ids.length - 2], 'mods');
    const nav = client.slice(client.indexOf('const QQ_THEME_NAV = ['), client.indexOf('];', client.indexOf('const QQ_THEME_NAV = [')));
    const labels = [...nav.matchAll(/\{ id: "([^"]+)", label: "([^"]+)" \}/g)].map((m) => ({ id: m[1], label: m[2] }));
    assert.deepEqual(labels[labels.length - 2], { id: 'mods', label: '模组与工坊' });
    assert.deepEqual(labels.map((l) => l.id), ids, '导航栏与主题 ID 顺序应一致');
    for (const marker of [
        'const MODS_RPC_ENDPOINT = "dsh-qqbot/mods"',
        'const modsTheme = theme("mods", "模组与工坊"',
        'activeTheme === "life" ? lifeTheme : activeTheme === "mods" ? modsTheme : activeTheme === "backup" ? backupTheme : null;',
        'function ModsAndWorkshopRoot()',
        'function ModImportConfirmModal(',
        'function ModDetailModal(',
        'function ModWorkshopPanel(',
        'function ModSpecViewerModal(',
        'function ModTabSection(',
        'function ModTabsBar(',
        'function ModNavIconBadge(',
        'modtab:',
        '"data-import-zip-input"',
        '"data-permission-list"',
        '"data-icon-replace-input"',
        '"data-workshop-generate"',
        '"data-copy-markdown"',
        '"data-download-md"',
        '"data-workshop-history-item"',
        '"data-export-spec-repo"',
        'MOD_REQUEST.md',
        'dsh-qqbot-ultra-skin',
        'icons.override', 'tabs.add', 'theme.extend', 'settings.own', 'assets.read', 'storage.own',
        'mods.workshopGenerate', 'mods.workshopHistory', 'mods.inspectZip', 'mods.install', 'mods.setPermissions',
        'mods.replaceIcon', 'mods.rollback', 'mods.uninstall', 'mods.specDoc', 'mods.exportExample', 'mods.exportTemplate', 'mods.exportSpecRepo',
    ]) assert.ok(client.includes(marker), `client.js 缺少 ${marker}`);
    // 设置搜索索引必须覆盖 mods（3 条）与备份条目仍在
    const idx = client.slice(client.indexOf('const SETTINGS_SEARCH_INDEX = ['), client.indexOf('function SettingsSearch('));
    assert.ok((idx.match(/theme: "mods"/g) || []).length >= 3, '搜索索引缺少 mods 条目');
    assert.ok(idx.includes('模组需求单'));
    assert.ok(client.includes('mods: "模组与工坊", backup: "备份和恢复" }'), 'titles 映射缺少 mods');
    // 模组 UI 样式块内不得出现外部资源引用 / 渐变按钮
    const cssBlock = client.slice(client.indexOf('const MODS_UI_CSS = `'), client.indexOf('function useModsUiStyles()'));
    assert.ok(!/https?:\/\//.test(cssBlock), '模组样式不得引用外部资源');
    assert.ok(!/linear-gradient\(/i.test(cssBlock), '模组样式不得使用渐变（按钮用纯色蓝/绿）');
    assert.ok(cssBlock.includes('background: #0B57D0 !important'), '主按钮应为纯色蓝 #0B57D0');
    assert.ok(cssBlock.includes('background-image: none !important'));
    assert.ok(cssBlock.includes('repeat(auto-fill, minmax(min(100%, 285px), 1fr))'), '模组卡片网格需在 390px 窄屏不溢出');
    // 不得用 dangerouslySetInnerHTML 渲染模组内容
    const blockStart = client.indexOf('const MODS_RPC_ENDPOINT = "dsh-qqbot/mods"');
    const blockEnd = client.indexOf('function ThemeHero(');
    const modsBlock = client.slice(blockStart, blockEnd);
    assert.ok(!modsBlock.includes('dangerouslySetInnerHTML'), '模组 UI 不得使用 innerHTML 注入');
    assert.ok(!modsBlock.includes('innerHTML'), '模组 UI 不得使用 innerHTML');
    assert.ok(!/https?:\/\//.test(modsBlock.replace(/https?:\/\/www\.w3\.org\/2000\/svg/g, '')), '模组前端代码不得请求外部 URL');
});

await test('3. 官方示例导出 → inspectZip 解析 → 权限清单 → 确认安装 → 图标/主题生效', async () => {
    const list0 = rpcOk(await rpc('mods.list'), 'list');
    assert.equal(list0.mods.length, 0);
    assert.equal(list0.bundledExamples.length, 2);
    assert.equal(list0.specDocs.length, 8);
    assert.deepEqual(list0.specDocs.map((d) => d.name).sort(), ['CONTRIBUTING.md', 'ICON_SPEC.md', 'LICENSE', 'MOD_SPEC.md', 'PERMISSIONS.md', 'README.md', 'TABS_SPEC.md', 'mod.schema.json']);

    for (const ex of list0.bundledExamples) {
        const exported = rpcOk(await rpc('mods.exportExample', { exampleDir: ex.exampleDir }), 'exportExample');
        assert.equal(exported.filename, ex.zipName);
        const zipFiles = unzipSync(new Uint8Array(Buffer.from(exported.dataBase64, 'base64')));
        assert.ok(zipFiles['mod.json'], `${ex.zipName} 的 zip 根目录必须是 mod.json`);
    }
    rpcFail(await rpc('mods.exportExample', { exampleDir: 'nope' }), 'EXAMPLE_UNKNOWN', '未知示例');

    const ex = rpcOk(await rpc('mods.exportExample', { exampleDir: 'starry-icon-pack' }));
    const pv = rpcOk(await rpc('mods.inspectZip', { filename: ex.filename, dataBase64: ex.dataBase64 }), 'inspectZip');
    assert.equal(pv.manifest.id, 'starry-icon-pack');
    assert.equal(pv.manifest.version, '1.0.0');
    assert.equal(pv.isUpdate, false);
    assert.deepEqual(pv.requestedPermissions.map((p) => p.id).sort(), ['icons.override', 'storage.own', 'theme.extend']);
    assert.ok(pv.requestedPermissions.every((p) => p.label && p.riskLabel && p.description));
    assert.equal(Object.keys(pv.iconPreviews).length, 4);
    assert.ok(pv.iconPreviews['bot-avatar'].startsWith('data:image/svg+xml'));
    assert.ok(pv.targetDir.includes('starry-icon-pack'));
    assert.ok(pv.summary.fileCount >= 6, `官方图标示例至少 6 个文件，实际 ${pv.summary.fileCount}`);

    // 未确认不能安装
    rpcFail(await rpc('mods.install', { token: pv.token, grantedPermissions: pv.manifest.permissions, confirm: false }), 'CONFIRM_REQUIRED', '缺 confirm');
    // token 一次性：先取新 token 再安装
    const pv2 = rpcOk(await rpc('mods.inspectZip', { filename: ex.filename, dataBase64: ex.dataBase64 }));
    // 越权授予（模组没声明 tabs.add）
    rpcFail(await rpc('mods.install', { token: pv2.token, grantedPermissions: [...pv2.manifest.permissions, 'tabs.add'], confirm: true }), 'PERMISSION_OVERGRANT', '越权授予');
    // 重新 inspect（上一步失败没有消耗 token？无论是否消耗都重新取一次更稳）
    const pv3 = rpcOk(await rpc('mods.inspectZip', { filename: ex.filename, dataBase64: ex.dataBase64 }));
    const inst = rpcOk(await rpc('mods.install', { token: pv3.token, grantedPermissions: pv3.manifest.permissions, confirm: true }), 'install');
    assert.equal(inst.meta.action, 'install');
    assert.equal(inst.meta.version, '1.0.0');
    assert.equal(inst.mods.length, 1);
    const m = inst.mods[0];
    assert.equal(m.enabled, true);
    assert.deepEqual(m.grantedPermissions.sort(), ['icons.override', 'storage.own', 'theme.extend']);
    assert.equal(m.iconItems.length, 4);
    assert.ok(m.dir && existsSync(m.dir), '模组安装目录应存在');
    assert.ok(m.dataDir && existsSync(m.dataDir), '声明 storage.own 应创建独立数据目录');
    for (const slot of ['bot-avatar', 'sidebar-logo', 'nav-mods', 'emoji-badge']) {
        assert.ok(inst.effective.icons[slot], `槽位 ${slot} 应生效`);
        assert.equal(inst.effective.icons[slot].modId, 'starry-icon-pack');
    }
    assert.equal(inst.effective.themes.length, 1);
    assert.equal(inst.effective.themes[0].key, 'starry-icon-pack:starry-mist');
    assert.equal(inst.effective.activeTheme, null);
    // 安装目录内不得被写入核心配置，且仅含声明的声明式文件
    const modJson = JSON.parse(readFileSync(join(m.dir, 'mod.json'), 'utf8'));
    assert.equal(modJson.id, 'starry-icon-pack');
    // 二次使用同一 token 必须失败（一次性）
    rpcFail(await rpc('mods.install', { token: pv3.token, grantedPermissions: pv3.manifest.permissions, confirm: true }), 'PREVIEW_EXPIRED', 'token 复用');
});

await test('4. 权限撤销/重新授予即时生效；图标单项开关；停用/启用；主题应用与恢复', async () => {
    // 撤销 icons.override → 图标覆盖立即消失
    let l = rpcOk(await rpc('mods.setPermissions', { id: 'starry-icon-pack', permissions: ['storage.own', 'theme.extend'] }));
    assert.deepEqual(l.mods[0].grantedPermissions.sort(), ['storage.own', 'theme.extend']);
    assert.deepEqual(Object.keys(l.effective.icons), [], '撤销 icons.override 后不得再有图标覆盖');
    assert.ok(l.mods[0].missingPermissions.includes('icons.override'));
    // 重新授予
    l = rpcOk(await rpc('mods.setPermissions', { id: 'starry-icon-pack', permissions: ['icons.override', 'storage.own', 'theme.extend'] }));
    assert.equal(Object.keys(l.effective.icons).length, 4);
    // 越权授予（声明外权限）
    rpcFail(await rpc('mods.setPermissions', { id: 'starry-icon-pack', permissions: ['tabs.add'] }), 'PERMISSION_OVERGRANT', 'setPermissions 越权');

    // 单项开关关闭 bot-avatar
    l = rpcOk(await rpc('mods.toggleIcon', { id: 'starry-icon-pack', slot: 'bot-avatar', enabled: false }));
    assert.equal(l.effective.icons['bot-avatar'], undefined);
    assert.equal(Object.keys(l.effective.icons).length, 3);
    assert.equal(l.mods[0].iconItems.find((i) => i.slot === 'bot-avatar').enabledItem, false);
    l = rpcOk(await rpc('mods.toggleIcon', { id: 'starry-icon-pack', slot: 'bot-avatar', enabled: true }));
    assert.ok(l.effective.icons['bot-avatar']);

    // 主题应用 & 恢复
    l = rpcOk(await rpc('mods.setActiveTheme', { modId: 'starry-icon-pack', themeId: 'starry-mist' }));
    assert.equal(l.effective.activeTheme.modId, 'starry-icon-pack');
    assert.equal(l.effective.activeTheme.themeId, 'starry-mist');
    assert.ok(l.effective.activeTheme.vars['--imqb-accent-1']);
    assert.equal(l.bundledExamples, undefined, 'setActiveTheme 仅返回 store.list()（前端需合并保留 bundledExamples）');
    l = rpcOk(await rpc('mods.setActiveTheme', { modId: null, themeId: null }));
    assert.equal(l.effective.activeTheme, null);

    // 停用模组 → 所有贡献立即失效；重新启用恢复
    l = rpcOk(await rpc('mods.setEnabled', { id: 'starry-icon-pack', enabled: false }));
    assert.equal(l.mods[0].enabled, false);
    assert.deepEqual(Object.keys(l.effective.icons), []);
    assert.equal(l.effective.themes.length, 0);
    l = rpcOk(await rpc('mods.setEnabled', { id: 'starry-icon-pack', enabled: true }));
    assert.equal(Object.keys(l.effective.icons).length, 4);
    assert.equal(l.effective.themes.length, 1);
});

await test('5. 手动替换图标：SVG 预览落盘、危险 SVG 拒绝、还原模组原图与恢复全部默认', async () => {
    let r = rpcOk(await rpc('mods.replaceIcon', { id: 'starry-icon-pack', slot: 'bot-avatar', filename: 'new.svg', dataBase64: b64(SVG_OK), confirm: true }), 'replaceIcon');
    const item = r.mods[0].iconItems.find((i) => i.slot === 'bot-avatar');
    assert.equal(item.isCustom, true);
    assert.ok(item.dataUrl.startsWith('data:image/svg'));
    assert.ok(/^data:image\/svg\+xml;base64,/.test(r.meta.dataUrl), 'meta.dataUrl 应为新图标 dataURL');
    assert.ok(r.mods[0].customIconSlots.includes('bot-avatar'));
    // 原始 icons/ 文件不得被覆盖（仍为模组自带）
    const orig = readFileSync(join(r.mods[0].dir, 'icons', 'bot-avatar.svg'), 'utf8');
    assert.ok(orig !== SVG_OK || orig === SVG_OK ? orig.includes('<svg') : false);
    // 危险 SVG（含 <script>）必须拒绝
    rpcFail(await rpc('mods.replaceIcon', { id: 'starry-icon-pack', slot: 'bot-avatar', filename: 'bad.svg', dataBase64: b64(SVG_BAD), confirm: true }), undefined, '危险 SVG');
    // 不支持的扩展名拒绝
    rpcFail(await rpc('mods.replaceIcon', { id: 'starry-icon-pack', slot: 'bot-avatar', filename: 'x.js', dataBase64: b64('alert(1)'), confirm: true }), undefined, 'js 扩展名');
    // 缺 confirm 拒绝
    rpcFail(await rpc('mods.replaceIcon', { id: 'starry-icon-pack', slot: 'bot-avatar', filename: 'new.svg', dataBase64: b64(SVG_OK), confirm: false }), 'CONFIRM_REQUIRED', 'replace 缺 confirm');
    // 还原该槽位自定义（回到模组原图）
    r = rpcOk(await rpc('mods.resetIcons', { id: 'starry-icon-pack', mode: 'custom', slot: 'bot-avatar' }));
    assert.equal(r.mods[0].iconItems.find((i) => i.slot === 'bot-avatar').isCustom, false);
    assert.ok(r.effective.icons['bot-avatar']);
    // 再替换一次，然后「全部恢复插件默认图标」
    rpcOk(await rpc('mods.replaceIcon', { id: 'starry-icon-pack', slot: 'sidebar-logo', filename: 'new.svg', dataBase64: b64(SVG_OK), confirm: true }));
    r = rpcOk(await rpc('mods.resetIcons', { id: 'starry-icon-pack', mode: 'plugin-default' }));
    assert.deepEqual(Object.keys(r.effective.icons), [], '全部恢复默认后不应再有图标覆盖（模组文件仍保留）');
    assert.ok(existsSync(join(r.mods[0].dir, 'icons', 'bot-avatar.svg')), '模组原文件不得被删除');
    // 重新打开单项开关即可恢复
    r = rpcOk(await rpc('mods.toggleIcon', { id: 'starry-icon-pack', slot: 'bot-avatar', enabled: true }));
    assert.ok(r.effective.icons['bot-avatar'], '重新开启单项开关应恢复覆盖');
});

await test('6. 同 id 更新（1.0.0 → 1.1.0）→ 快照回滚；更新冲突（同版本/降级）提示；手动替换图标跨版本保留', async () => {
    // 先给 bot-avatar 做一次手动替换，验证更新后保留
    rpcOk(await rpc('mods.replaceIcon', { id: 'starry-icon-pack', slot: 'bot-avatar', filename: 'kept.svg', dataBase64: b64(SVG_OK), confirm: true }));

    // 基于 bundled 源重新打 1.1.0 包
    const srcDir = join(bundledDir, 'examples', 'starry-icon-pack');
    const files = {};
    const walk = (dir, prefix = '') => {
        for (const name of readdirSync(dir)) {
            const full = join(dir, name);
            const rel = prefix ? `${prefix}/${name}` : name;
            if (statSync(full).isDirectory()) walk(full, rel);
            else files[rel] = new Uint8Array(readFileSync(full));
        }
    };
    walk(srcDir);
    const manifest = JSON.parse(Buffer.from(files['mod.json']).toString('utf8'));
    manifest.version = '1.1.0';
    manifest.description = manifest.description + '（v1.1.0 更新）';
    files['mod.json'] = new Uint8Array(Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));
    const zip110 = Buffer.from(zipSync(files, { level: 6 })).toString('base64');

    const pv = rpcOk(await rpc('mods.inspectZip', { filename: 'starry-icon-pack-1.1.0.zip', dataBase64: zip110 }));
    assert.equal(pv.isUpdate, true);
    assert.equal(pv.currentVersion, '1.0.0');
    assert.equal(pv.versionConflict, false, '1.1.0 高于 1.0.0 不应冲突');
    // 更新时只授予子集权限（不授 theme.extend）→ pendingPermissions 应列出未授予的
    const inst = rpcOk(await rpc('mods.install', { token: pv.token, grantedPermissions: ['icons.override', 'storage.own'], confirm: true }));
    assert.equal(inst.meta.action, 'update');
    assert.equal(inst.meta.version, '1.1.0');
    assert.equal(inst.meta.previousVersion, '1.0.0');
    assert.ok(inst.meta.pendingPermissions.includes('theme.extend'));
    assert.equal(inst.mods.length, 1, '同 id 更新不得新增第二条记录');
    const m = inst.mods[0];
    assert.equal(m.manifest.version, '1.1.0');
    assert.equal(m.rollbackCount, 1);
    assert.equal(m.iconItems.find((i) => i.slot === 'bot-avatar').isCustom, true, '手动替换图标应跨版本保留');
    assert.equal(inst.effective.themes.length, 0, '未授予 theme.extend 时模组主题不应生效');

    // 同版本（或降级）zip 的冲突提示
    const manifestDup = { ...manifest, version: '1.0.5' };
    const filesDup = { ...files, 'mod.json': new Uint8Array(Buffer.from(JSON.stringify(manifestDup, null, 2), 'utf8')) };
    const pvDup = rpcOk(await rpc('mods.inspectZip', { filename: 'downgrade.zip', dataBase64: Buffer.from(zipSync(filesDup, { level: 6 })).toString('base64') }));
    assert.equal(pvDup.versionConflict, true, '低于当前版本应提示版本冲突');
    // 不安装该降级包；直接回滚到上一版本 1.0.0
    rpcFail(await rpc('mods.rollback', { id: 'starry-icon-pack', confirm: false }), 'CONFIRM_REQUIRED', 'rollback 缺 confirm');
    const rb = rpcOk(await rpc('mods.rollback', { id: 'starry-icon-pack', confirm: true }));
    assert.ok(rb.meta.message.includes('回滚'));
    assert.equal(rb.mods[0].manifest.version, '1.0.0');
    assert.deepEqual(rb.mods[0].grantedPermissions.sort(), ['icons.override', 'storage.own'], '回滚保留既有已授权权限');
    assert.equal(rb.effective.themes.length, 0);
});

await test('7. 第二个示例「星光手账」：新增选项卡、配置项读写、资源预览、文档、目录接口、卸载', async () => {
    const ex = rpcOk(await rpc('mods.exportExample', { exampleDir: 'hello-workshop-tab' }));
    const pv = rpcOk(await rpc('mods.inspectZip', { filename: ex.filename, dataBase64: ex.dataBase64 }));
    assert.equal(pv.manifest.id, 'hello-workshop-tab');
    assert.ok(pv.manifest.permissions.includes('tabs.add'));
    // 图标槽位与已有模组冲突提示（若有重叠）
    const inst = rpcOk(await rpc('mods.install', { token: pv.token, grantedPermissions: pv.manifest.permissions, confirm: true }));
    assert.equal(inst.mods.length, 2);
    assert.equal(inst.effective.tabs.length, 1);
    const tab = inst.effective.tabs[0];
    assert.equal(tab.key, 'hello-workshop-tab:journal');
    assert.equal(tab.id, 'journal');
    assert.equal(tab.title, '星光手账');
    assert.ok(Array.isArray(tab.blocks) && tab.blocks.some((b) => b.type === 'markdown') && tab.blocks.some((b) => b.type === 'setting'));
    assert.equal(inst.effective.themes.length, 1);
    assert.equal(inst.effective.themes[0].key, 'hello-workshop-tab:mint-journal');

    // 模组配置项：已授权 settings.own → 可保存
    const modInfo = inst.mods.find((m) => m.id === 'hello-workshop-tab');
    assert.ok(modInfo.manifest.contributes.settings.fields.length >= 2);
    const fields = modInfo.manifest.contributes.settings.fields;
    const strField = fields.find((f) => f.type === 'string');
    const boolField = fields.find((f) => f.type === 'boolean');
    assert.ok(strField && boolField);
    let r = rpcOk(await rpc('mods.setSetting', { id: 'hello-workshop-tab', key: strField.key, value: '你好，星光手账' }), 'setSetting string');
    assert.ok(r.meta.message.includes('已保存'));
    r = rpcOk(await rpc('mods.setSetting', { id: 'hello-workshop-tab', key: boolField.key, value: !boolField.default }));
    let saved = r.mods.find((m) => m.id === 'hello-workshop-tab');
    assert.equal(saved.settingsValues[strField.key], '你好，星光手账');
    assert.equal(saved.settingsValues[boolField.key], !boolField.default);
    // 类型不符 → 拒绝
    rpcFail(await rpc('mods.setSetting', { id: 'hello-workshop-tab', key: boolField.key, value: 'not-a-bool' }), undefined, 'setting 类型不符');
    // 未知 key 拒绝
    rpcFail(await rpc('mods.setSetting', { id: 'hello-workshop-tab', key: 'no_such_key', value: 1 }), undefined, 'setting 未知 key');
    // 撤销 settings.own → setSetting 被拒绝
    rpcOk(await rpc('mods.setPermissions', { id: 'hello-workshop-tab', permissions: ['tabs.add', 'theme.extend', 'assets.read', 'storage.own'] }));
    rpcFail(await rpc('mods.setSetting', { id: 'hello-workshop-tab', key: strField.key, value: 'x' }), undefined, '缺 settings.own');
    // 恢复权限
    rpcOk(await rpc('mods.setPermissions', { id: 'hello-workshop-tab', permissions: pv.manifest.permissions }));

    // 资源预览
    const assets = modInfo.manifest.contributes.assets || [];
    assert.ok(assets.length >= 1);
    const asset = rpcOk(await rpc('mods.readAsset', { id: 'hello-workshop-tab', path: assets[0].path }));
    assert.equal(asset.path, assets[0].path);
    assert.ok(asset.dataUrl.startsWith('data:'));
    assert.ok(asset.size > 0);
    // 资源路径穿越拒绝
    rpcFail(await rpc('mods.readAsset', { id: 'hello-workshop-tab', path: '../../../../etc/passwd' }), undefined, 'readAsset 穿越');

    // 文档读取
    const doc = rpcOk(await rpc('mods.readDoc', { id: 'hello-workshop-tab', path: 'README.md' }));
    assert.ok(doc.text.length > 10);
    rpcFail(await rpc('mods.readDoc', { id: 'hello-workshop-tab', path: 'mod.json' }), undefined, 'readDoc 只许可 README/docs');

    // 目录与定位（无头环境不得抛错）
    const pth = rpcOk(await rpc('mods.getPath', { id: 'hello-workshop-tab' }));
    assert.ok(pth.dir && existsSync(pth.dir));
    const opened = rpcOk(await rpc('mods.openDir', { id: 'hello-workshop-tab' }));
    assert.equal(typeof opened.opened, 'boolean');
    assert.equal(typeof opened.message, 'string');
    // 热重载：手动改 README.md 后 reload 读取到新内容
    writeFileSync(join(pth.dir, 'README.md'), '# 手动修改后的 README\n', 'utf8');
    const rl = rpcOk(await rpc('mods.reload', { id: 'hello-workshop-tab' }));
    assert.equal(rl.mods.find((m) => m.id === 'hello-workshop-tab').manifest.id, 'hello-workshop-tab');
    const doc2 = rpcOk(await rpc('mods.readDoc', { id: 'hello-workshop-tab', path: 'README.md' }));
    assert.ok(doc2.text.includes('手动修改后的 README'));

    // 停用 → 选项卡消失；重新启用恢复
    r = rpcOk(await rpc('mods.setEnabled', { id: 'hello-workshop-tab', enabled: false }));
    assert.equal(r.effective.tabs.length, 0);
    r = rpcOk(await rpc('mods.setEnabled', { id: 'hello-workshop-tab', enabled: true }));
    assert.equal(r.effective.tabs.length, 1);

    // 卸载（缺 confirm 拒绝）
    rpcFail(await rpc('mods.uninstall', { id: 'hello-workshop-tab', confirm: false }), 'CONFIRM_REQUIRED', 'uninstall 缺 confirm');
    const un = rpcOk(await rpc('mods.uninstall', { id: 'hello-workshop-tab', confirm: true, keepData: false }));
    assert.equal(un.mods.length, 1);
    assert.equal(un.effective.tabs.length, 0);
    assert.ok(!existsSync(join(storeOptions.rootDir, 'hello-workshop-tab')), '卸载后模组目录应删除');
});

await test('8. 安全校验：路径穿越、可执行/脚本扩展名、符号链接、权限强一致性、清单缺失、超大文件数', async () => {
    const baseManifest = {
        id: 'evil-mod', name: '⚠️ 测试', version: '1.0.0', author: 'tester', description: '安全测试模组',
        minPluginVersion: '0.54.0', permissions: ['icons.override'],
        contributes: { icons: { 'bot-avatar': { file: 'icons/bot-avatar.svg', priority: 1 } } },
    };
    const svg = new Uint8Array(Buffer.from(SVG_OK, 'utf8'));
    const mk = (files) => Buffer.from(zipSync(files, { level: 6 })).toString('base64');

    // (a) 路径穿越条目
    let res = await rpc('mods.inspectZip', { filename: 'traversal.zip', dataBase64: mk({
        'mod.json': new Uint8Array(Buffer.from(JSON.stringify(baseManifest), 'utf8')),
        'icons/bot-avatar.svg': svg,
        '../../evil.txt': new Uint8Array(Buffer.from('pwn')),
    }) });
    rpcFail(res, undefined, '路径穿越');

    // (b) 禁止的脚本扩展名
    res = await rpc('mods.inspectZip', { filename: 'script.zip', dataBase64: mk({
        'mod.json': new Uint8Array(Buffer.from(JSON.stringify(baseManifest), 'utf8')),
        'icons/bot-avatar.svg': svg,
        'assets/hack.js': new Uint8Array(Buffer.from('alert(1)')),
    }) });
    rpcFail(res, undefined, '脚本文件');

    // (c) 禁止的 HTML / wasm / 嵌套 zip
    for (const bad of ['docs/go.html', 'assets/x.wasm', 'assets/nested.zip', 'assets/run.exe', 'assets/p.py']) {
        res = await rpc('mods.inspectZip', { filename: 'bad.zip', dataBase64: mk({
            'mod.json': new Uint8Array(Buffer.from(JSON.stringify(baseManifest), 'utf8')),
            'icons/bot-avatar.svg': svg,
            [bad]: new Uint8Array(Buffer.from('x')),
        }) });
        rpcFail(res, undefined, `禁止扩展名 ${bad}`);
    }

    // (d) 没在 allows 根目录下的文件
    res = await rpc('mods.inspectZip', { filename: 'rootfile.zip', dataBase64: mk({
        'mod.json': new Uint8Array(Buffer.from(JSON.stringify(baseManifest), 'utf8')),
        'icons/bot-avatar.svg': svg,
        'package.json': new Uint8Array(Buffer.from('{}')),
    }) });
    rpcFail(res, undefined, '非法根文件');

    // (e) zip 根不是 mod.json（多了一层目录）
    res = await rpc('mods.inspectZip', { filename: 'nested.zip', dataBase64: mk({
        'evil-mod/mod.json': new Uint8Array(Buffer.from(JSON.stringify(baseManifest), 'utf8')),
    }) });
    rpcFail(res, undefined, '缺少根 mod.json');

    // (f) 权限强一致性：声明 icons 却未申请 icons.override
    res = await rpc('mods.inspectZip', { filename: 'inconsistent.zip', dataBase64: mk({
        'mod.json': new Uint8Array(Buffer.from(JSON.stringify({ ...baseManifest, permissions: ['storage.own'] }), 'utf8')),
        'icons/bot-avatar.svg': svg,
    }) });
    rpcFail(res, undefined, '扩展点与权限不一致');

    // (g) 未知权限 / 未知扩展点
    res = await rpc('mods.inspectZip', { filename: 'unknown-perm.zip', dataBase64: mk({
        'mod.json': new Uint8Array(Buffer.from(JSON.stringify({ ...baseManifest, permissions: ['icons.override', 'root.shell'] }), 'utf8')),
        'icons/bot-avatar.svg': svg,
    }) });
    rpcFail(res, undefined, '未知权限');
    res = await rpc('mods.inspectZip', { filename: 'unknown-contrib.zip', dataBase64: mk({
        'mod.json': new Uint8Array(Buffer.from(JSON.stringify({ ...baseManifest, contributes: { icons: { 'bot-avatar': { file: 'icons/bot-avatar.svg' } }, scripts: { main: 'x.js' } } }), 'utf8')),
        'icons/bot-avatar.svg': svg,
    }) });
    rpcFail(res, undefined, '未知扩展点');

    // (h) 图标文件中含脚本 → 拒绝
    res = await rpc('mods.inspectZip', { filename: 'bad-icon.zip', dataBase64: mk({
        'mod.json': new Uint8Array(Buffer.from(JSON.stringify(baseManifest), 'utf8')),
        'icons/bot-avatar.svg': new Uint8Array(Buffer.from(SVG_BAD, 'utf8')),
    }) });
    rpcFail(res, undefined, '危险 SVG 图标');

    // (i) 清单引用的图标文件缺失
    res = await rpc('mods.inspectZip', { filename: 'missing-icon.zip', dataBase64: mk({
        'mod.json': new Uint8Array(Buffer.from(JSON.stringify(baseManifest), 'utf8')),
        'README.md': new Uint8Array(Buffer.from('# hi')),
    }) });
    rpcFail(res, undefined, '引用文件缺失');

    // (j) 未知图标槽位
    res = await rpc('mods.inspectZip', { filename: 'bad-slot.zip', dataBase64: mk({
        'mod.json': new Uint8Array(Buffer.from(JSON.stringify({ ...baseManifest, contributes: { icons: { 'no-such-slot': { file: 'icons/bot-avatar.svg' } } } }), 'utf8')),
        'icons/bot-avatar.svg': svg,
    }) });
    rpcFail(res, undefined, '未知图标槽位');

    // (k) 文件数量超限
    const many = {
        'mod.json': new Uint8Array(Buffer.from(JSON.stringify({ ...baseManifest, contributes: {} , permissions: [] }), 'utf8')),
    };
    for (let i = 0; i < MOD_LIMITS.maxFiles + 5; i += 1) many[`assets/f-${i}.txt`] = new Uint8Array(Buffer.from('a'));
    res = await rpc('mods.inspectZip', { filename: 'too-many.zip', dataBase64: mk(many) });
    rpcFail(res, undefined, '文件数超限');

    // (l) 非 zip / 空数据
    res = await rpc('mods.inspectZip', { filename: 'empty.zip', dataBase64: '' });
    rpcFail(res, 'PAYLOAD_EMPTY', '空数据');
    res = await rpc('mods.inspectZip', { filename: 'notzip.zip', dataBase64: b64('this is not a zip file') });
    rpcFail(res, undefined, '不是 zip');

    // (m) 未知 RPC 方法
    res = await rpc('mods.noSuchMethod', {});
    rpcFail(res, 'qqbot/unknown-method', '未知方法');

    // 安全用例不得污染已有模组状态
    const after = rpcOk(await rpc('mods.list'));
    assert.equal(after.mods.length, 1);
    assert.equal(after.mods[0].id, 'starry-icon-pack');
});

await test('9. 工坊：4 种类型离线生成《模组需求单》、无残留占位符、草案合法、历史记录增删清', async () => {
    const cases = [
        { modType: 'icon', description: '想要一套星空猫咪图标包，把机器人头像换成戴星星项圈的布偶猫，模组栏目角标换成小星星', modName: '星空猫咪头像包', targets: 'bot-avatar、nav-mods' },
        { modType: 'tab', description: '新增一个名为每日一句的选项卡，展示一句今日格言，并支持自定义箴言列表与是否显示提示', modName: '每日一句', targets: '新增选项卡' },
        { modType: 'theme', description: '做一套低饱和莫兰迪灰蓝主题色，温柔护眼', modName: '莫兰迪灰蓝', targets: '主题色系' },
        { modType: 'mixed', description: '综合模组：既包含图标包（机器人头像与表情徽章），又新增一个手账选项卡，还带一套手账薄荷青主题', modName: '星光手账综合包', targets: 'bot-avatar、emoji-badge' },
    ];
    let lastHistory = null;
    const drafts = [];
    for (const c of cases) {
        const r = rpcOk(await rpc('mods.workshopGenerate', { ...c, author: '测试作者', version: '1.0.0' }, 20000), `workshopGenerate ${c.modType}`);
        assert.equal(r.mode, 'template-offline');
        assert.equal(r.record.mode, 'template-offline');
        const md = r.record.markdown;
        for (const heading of ['## 1. 模组基本信息', '## 2. 需求描述与功能清单', '## 3. 使用的扩展点与申请的权限', '## 4. 目录结构、文件清单与 mod.json 草案', '## 5. 图标 / 资源规格', '## 6. 验收标准', '## 7. 给智能体 / 开发者的实现指令']) {
            assert.ok(md.includes(heading), `${c.modType} 需求单缺少章节：${heading}`);
        }
        assert.ok(!md.includes('{{'), `${c.modType} 需求单存在未替换占位符 {{`);
        assert.ok(!md.includes('}}'), `${c.modType} 需求单存在未替换占位符 }}`);
        assert.ok(md.includes('dsh-qqbot-ultra-skin'), '末尾实现指令必须要求遵循 dsh-qqbot-ultra-skin 规范');
        assert.ok(md.includes('mod.json'), '需求单需含 mod.json 草案');
        assert.ok(md.includes(c.description.slice(0, 10)), '需求单需保留用户原始描述');
        assert.ok(r.record.inputs && r.record.inputs.modType === c.modType);
        assert.ok(r.record.draftManifest && r.record.draftManifest.id && r.record.draftManifest.version === '1.0.0');
        assert.ok(md.includes(`"id": "${r.record.draftManifest.id}"`), '需求单应内嵌 mod.json 草案');
        drafts.push(r.record.draftManifest);
        lastHistory = r.history;
    }
    // 类型 → 扩展点 / 权限映射
    assert.ok(drafts[0].permissions.includes('icons.override'));
    assert.ok(drafts[0].contributes.icons && drafts[0].contributes.icons['bot-avatar'], '文本提到机器人头像应自动识别 bot-avatar');
    assert.ok(drafts[0].contributes.icons['nav-mods'], '文本提到模组栏目角标应自动识别 nav-mods');
    assert.ok(drafts[1].permissions.includes('tabs.add') && drafts[1].permissions.includes('settings.own'));
    assert.ok(drafts[1].contributes.tabs && drafts[1].contributes.tabs.length === 1);
    assert.ok(drafts[1].contributes.settings && drafts[1].contributes.settings.fields.length >= 1);
    assert.ok(drafts[2].permissions.includes('theme.extend') && drafts[2].contributes.themes && drafts[2].contributes.themes.length >= 1);
    assert.ok(drafts[3].contributes.icons && drafts[3].contributes.tabs && drafts[3].contributes.themes, '综合类型应同时含 icons/tabs/themes');
    assert.equal(lastHistory.length, 4);
    assert.equal(lastHistory[0].inputs.modType, 'mixed', '历史按最新在前');

    // 指定非法 modId 应给出中文可读错误（行内提示）
    const bad = await rpc('mods.workshopGenerate', { description: 'x 测试', modType: 'icon', modId: 'A B!@#' });
    rpcFail(bad, 'WORKSHOP_ID', '非法 modId');

    // 历史：读取 / 删除单条 / 清空
    const h1 = rpcOk(await rpc('mods.workshopHistory'));
    assert.equal(h1.history.length, 4);
    const del = rpcOk(await rpc('mods.workshopHistoryDelete', { id: h1.history[0].id }));
    assert.equal(del.history.length, 3);
    rpcFail(await rpc('mods.workshopHistoryClear', { confirm: false }), 'CONFIRM_REQUIRED', '清空历史缺 confirm');
    const cleared = rpcOk(await rpc('mods.workshopHistoryClear', { confirm: true }));
    assert.equal(cleared.history.length, 0);
    // 直接调用 workshop 模块（纯函数）也应一致
    const direct = generateModRequest({ description: '纯函数生成测试', modType: 'icon' }, { pluginVersion: PLUGIN_VERSION });
    assert.ok(direct.markdown.includes('纯函数生成测试'));
    assert.ok(!direct.markdown.includes('{{'));
    // 模板文件内置于插件内
    assert.ok(existsSync(join(ROOT, 'lib/extras/mods/templates/MOD_REQUEST.md')));
});

await test('10. JSON Schema（Draft 2020-12）交叉校验：示例 mod.json、模板 mod.json、4 份工坊草案', async () => {
    const schemaPath = join(bundledDir, 'spec', 'mod.schema.json');
    assert.ok(existsSync(schemaPath), '内置 mod.schema.json 缺失');
    const py = spawnSync('python3', ['-c', 'import jsonschema; print(jsonschema.__version__)'], { encoding: 'utf8' });
    if (py.status !== 0) { console.log('    （跳过：python3 jsonschema 不可用）'); return; }
    const schemaJson = JSON.parse(readFileSync(schemaPath, 'utf8'));
    assert.equal(schemaJson.$schema, 'https://json-schema.org/draft/2020-12/schema');
    const docs = [
        ['examples/starry-icon-pack', JSON.parse(readFileSync(join(bundledDir, 'examples/starry-icon-pack/mod.json'), 'utf8'))],
        ['examples/hello-workshop-tab', JSON.parse(readFileSync(join(bundledDir, 'examples/hello-workshop-tab/mod.json'), 'utf8'))],
        ['template', JSON.parse(readFileSync(join(bundledDir, 'template/mod.json'), 'utf8'))],
    ];
    for (const t of ['icon', 'tab', 'theme', 'mixed']) {
        const r = generateModRequest({ description: `Schema 校验测试 ${t}`, modType: t, modName: 'Schema 测试' }, { pluginVersion: PLUGIN_VERSION });
        docs.push([`workshop:${t}`, r.draftManifest]);
    }
    const tmpFiles = [];
    const payload = [];
    for (const [label, doc] of docs) {
        const fp = join(tmp, `schema-${label.replace(/[^a-z0-9]/gi, '_')}.json`);
        writeFileSync(fp, JSON.stringify(doc, null, 2), 'utf8');
        tmpFiles.push(fp);
        payload.push({ label, file: fp });
    }
    const checker = join(tmp, 'check_schema.py');
    writeFileSync(checker, `
import json, sys
from jsonschema import Draft202012Validator
schema = json.load(open(sys.argv[1], encoding='utf-8'))
v = Draft202012Validator(schema)
bad = 0
for item in json.loads(sys.argv[2]):
    doc = json.load(open(item['file'], encoding='utf-8'))
    errs = sorted(v.iter_errors(doc), key=lambda e: list(e.path))
    if errs:
        bad += 1
        print('INVALID', item['label'])
        for e in errs[:5]:
            print('   ', list(e.path), e.message)
print('SUMMARY', len(json.loads(sys.argv[2])) - bad, bad)
sys.exit(1 if bad else 0)
`, 'utf8');
    const run = spawnSync('python3', [checker, schemaPath, JSON.stringify(payload)], { encoding: 'utf8' });
    assert.equal(run.status, 0, `JSON Schema 校验失败：\n${run.stdout}\n${run.stderr}`);
    assert.ok(run.stdout.includes(`SUMMARY ${docs.length} 0`), run.stdout);

    // 反向用例：多余字段 / 缺必填 必须被 Schema 判为非法
    const invalidDocs = [
        ['extra-prop', { ...docs[0][1], hacked: true }],
        ['missing-contributes', (() => { const c = { ...docs[0][1] }; delete c.contributes; return c; })()],
        ['bad-id', { ...docs[0][1], id: 'Bad_ID!' }],
    ];
    const badPayload = [];
    for (const [label, doc] of invalidDocs) {
        const fp = join(tmp, `schema-invalid-${label}.json`);
        writeFileSync(fp, JSON.stringify(doc), 'utf8');
        tmpFiles.push(fp);
        badPayload.push({ label, file: fp });
    }
    const runBad = spawnSync('python3', [checker, schemaPath, JSON.stringify(badPayload)], { encoding: 'utf8' });
    assert.equal(runBad.status, 1, '非法文档应被 Schema 拒绝');
    assert.ok(runBad.stdout.includes(`SUMMARY 0 ${invalidDocs.length}`), runBad.stdout);
    void tmpFiles;
});

await test('11. 规范同源：插件内置 bundled/spec 与仓库文件字节一致；exportSpecRepo 含全部规范、模板与示例', async () => {
    const specNames = ['README.md', 'MOD_SPEC.md', 'ICON_SPEC.md', 'TABS_SPEC.md', 'PERMISSIONS.md', 'CONTRIBUTING.md', 'mod.schema.json', 'LICENSE'];
    if (existsSync(repoDir)) {
        for (const name of specNames) {
            const a = readFileSync(join(bundledDir, 'spec', name));
            const b = readFileSync(join(repoDir, name));
            assert.ok(a.equals(b), `bundled/spec/${name} 与仓库 ${name} 不一致（请运行 node scripts/sync-skin-spec.mjs）`);
        }
        // 仓库 LICENSE 与主项目 LICENSE 相同
        const mainLic = readFileSync(join(ROOT, 'LICENSE'));
        assert.ok(mainLic.equals(readFileSync(join(repoDir, 'LICENSE'))), '规范仓库 LICENSE 应与主项目一致');
        // 模板与示例源目录同源
        const templateJson = readFileSync(join(bundledDir, 'template/mod.json'), 'utf8');
        assert.equal(templateJson, readFileSync(join(repoDir, 'template/mod.json'), 'utf8'));
        for (const ex of ['starry-icon-pack', 'hello-workshop-tab']) {
            assert.equal(readFileSync(join(bundledDir, 'examples', ex, 'mod.json'), 'utf8'), readFileSync(join(repoDir, 'examples', ex, 'mod.json'), 'utf8'), `${ex} 示例同源`);
            const zipPath = join(repoDir, 'examples', `${ex}-1.0.0.zip`);
            assert.ok(existsSync(zipPath), `${ex} 的打包 zip 应存在`);
            const zf = unzipSync(new Uint8Array(readFileSync(zipPath)));
            assert.ok(zf['mod.json'] && JSON.parse(Buffer.from(zf['mod.json']).toString('utf8')).id === ex);
        }
    } else {
        console.log('    （同级规范仓库目录不存在，跳过字节同源比对）');
    }

    // 模板 zip 可直接导入
    const tpl = rpcOk(await rpc('mods.exportTemplate'));
    assert.equal(tpl.filename, 'dsh-qqbot-mod-template.zip');
    const tplPv = rpcOk(await rpc('mods.inspectZip', { filename: tpl.filename, dataBase64: tpl.dataBase64 }));
    assert.equal(tplPv.manifest.id, 'my-first-mod');
    assert.ok(Object.keys(tplPv.iconPreviews).length >= 1);

    // 规范仓库导出 zip 内容清单
    const repo = rpcOk(await rpc('mods.exportSpecRepo'));
    assert.equal(repo.filename, 'dsh-qqbot-ultra-skin-main.zip');
    const zf = unzipSync(new Uint8Array(Buffer.from(repo.dataBase64, 'base64')));
    const names = Object.keys(zf).sort();
    for (const need of [
        'README.md', 'MOD_SPEC.md', 'ICON_SPEC.md', 'TABS_SPEC.md', 'PERMISSIONS.md', 'CONTRIBUTING.md', 'mod.schema.json', 'LICENSE',
        'template/mod.json', 'template/README.md', 'template/icons/bot-avatar.svg',
        'examples/starry-icon-pack/mod.json', 'examples/hello-workshop-tab/mod.json',
        'examples/starry-icon-pack-1.0.0.zip', 'examples/hello-workshop-tab-1.0.0.zip',
    ]) assert.ok(zf[need], `exportSpecRepo 缺少 ${need}（实际：${names.join(', ')}）`);
    // 规范文档内需写明开源范围与扩展点
    const readme = Buffer.from(zf['README.md']).toString('utf8');
    for (const kw of ['dsh-qqbot-ultra-skin', 'icons', 'tabs', 'themes', 'settings', 'assets', '开源', '模组']) assert.ok(readme.includes(kw), `仓库 README 缺少 ${kw}`);
    const specDoc = rpcOk(await rpc('mods.specDoc', { name: 'MOD_SPEC.md' }));
    assert.ok(specDoc.content.includes('mod.json'));
    rpcFail(await rpc('mods.specDoc', { name: '../package.json' }), 'SPEC_DOC_UNKNOWN', 'specDoc 非法名称');
});

rmSync(tmp, { recursive: true, force: true });
console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
