// v0.52.0 测试：新增「备份和恢复」独立栏目（顶部最后一项）+ 备份与效率总开关解耦
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
function mockCtx() {
  const tools = [];
  const disposers = [];
  const ctx = {
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    get: (name) => name === 'tools' ? { register: (def) => { tools.push(def); return () => {}; } } : undefined,
    effect: (fn) => { const d = fn(); if (typeof d === 'function') disposers.push(d); return () => {}; }
  };
  return { ctx, tools, dispose: () => { for (const d of disposers.splice(0)) { try { d(); } catch {} } } };
}
const execTool = async (defs, name, args = {}) => { const def = defs.find((d) => d.name === name); assert.ok(def, `工具 ${name} 未注册`); const out = await def.execute(args, { session: { senderId: 'admin-1' } }); return typeof out === 'string' ? out : (out?.text ?? JSON.stringify(out)); };
console.log('\n== v0.52.0 备份和恢复独立栏目测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const lifeSrc = readFileSync(new URL('./lib/extras/life/index.js', import.meta.url), 'utf8');

await test('1. 版本统一为 0.52.0，顶部栏目 26 项且最后一个为「备份和恢复」', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(pkg.version, '0.57.0');
  assert.equal(PLUGIN_VERSION, '0.57.0');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.57.0";'));
  const ids = [...client.match(/QQ_THEME_IDS = \[([^\]]+)\]/)[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  assert.equal(ids.length, 28);
  assert.equal(ids[ids.length - 1], 'backup');
  const nav = client.slice(client.indexOf('const QQ_THEME_NAV = ['), client.indexOf('];', client.indexOf('const QQ_THEME_NAV = [')));
  const labels = [...nav.matchAll(/\{ id: "([^"]+)", label: "([^"]+)" \}/g)].map((m) => ({ id: m[1], label: m[2] }));
  assert.equal(labels.length, 28);
  assert.deepEqual(labels[labels.length - 1], { id: 'backup', label: '备份和恢复' });
});

await test('2. 新栏目集中备份与恢复：原效率与记忆中的备份子块迁移，整机导出/导入面板一并放入', async () => {
  assert.ok(client.includes('const backupTheme = theme("backup", "备份和恢复"'));
  assert.ok(client.includes('activeTheme === "backup" ? backupTheme : null'));
  const backup = client.slice(client.indexOf('const backupTheme = theme("backup"'), client.indexOf('const securityTheme = theme("security"'));
  for (const s of ['subblock("数据自动备份与恢复"', 'lifeSwitch("backup", "enabled"', 'lifeSwitch("backup", "auto"', 'lifeNum("backup", "intervalHours"', 'lifeNum("backup", "keep"', 'lifeSwitch("backup", "includeMedia"', 'lifeNum("backup", "maxMB"', 'lifeInput("backup", "target"', 'subblock("整机备份与恢复"', 'FullBackupPanel', 'backup_create / backup_list / backup_restore / backup_prune']) assert.ok(backup.includes(s), `backupTheme 缺少 ${s}`);
  assert.ok(client.includes('function FullBackupPanel()'));
  assert.ok(client.includes('导出整机备份') && client.includes('导入整机备份'));
  const life = client.slice(client.indexOf('const lifeTheme = theme("life"'), client.indexOf('const backupTheme = theme("backup"'));
  assert.ok(!life.includes('lifeSwitch("backup"'), '效率与记忆不应再包含备份开关');
  assert.ok(!life.includes('subblock("数据自动备份与恢复"'), '效率与记忆不应再包含备份子块');
  assert.ok(life.includes('备份与恢复已独立为最后一个栏目'));
});

await test('3. 全局搜索：备份条目归入 backup 栏目，标题映射含备份和恢复', async () => {
  const idx = client.slice(client.indexOf('const SETTINGS_SEARCH_INDEX = ['), client.indexOf('function SettingsSearch('));
  assert.ok(idx.includes('{ theme: "backup", label: "数据自动备份与恢复（ZIP / 保留策略）"'));
  assert.ok(idx.includes('{ theme: "backup", label: "整机备份与恢复（全部机器人与凭据）"'));
  assert.ok(!idx.includes('{ theme: "life", label: "数据自动备份与恢复'));
  assert.ok(client.includes('backup: "备份和恢复"'));
  const lifeTotal = idx.slice(idx.indexOf('效率与记忆总开关'), idx.indexOf('番茄专注计时'));
  assert.ok(!lifeTotal.includes('备份'), '效率与记忆总开关关键词不应再包含备份');
  assert.ok(idx.includes('"备份 恢复 和恢复 自动备份'));
});

await test('4. 备份功能与效率与记忆总开关解耦：enabled=false 仍可创建/列出/恢复备份', async () => {
  assert.ok(lifeSrc.includes("const backupOn = () => cfg.backup?.enabled !== false;"));
  assert.ok(!lifeSrc.includes("featureOn('backup')"));
  const lifeMod = await import('./lib/extras/life/index.js');
  const root = mkdtempSync(join(tmpdir(), 'qqbot-v0500-'));
  const { ctx, tools, dispose } = mockCtx();
  let handle;
  try {
    const botDir = join(root, 'bots', 'test-app'); const dir = join(botDir, 'life');
    mkdirSync(join(botDir, 'memory'), { recursive: true });
    handle = lifeMod.apply(ctx, {
      dir, appId: 'test-app', botDataDir: botDir, workspace: join(root, 'ws'), downloads: join(root, 'ws', 'downloads'), exportsDir: join(root, 'exports'),
      enabled: false, tickSeconds: 600,
      backup: { enabled: true, auto: false, intervalHours: 24, keep: 3, includeMedia: false, maxMB: 50, target: '' },
      focus: { enabled: false }, flashcards: { enabled: false }, countdown: { enabled: false }, dedupe: { enabled: false }, share: { enabled: false, host: '127.0.0.1', port: 0 }
    }, { sender: { sendMarkdown: async () => {} }, manager: { findByAgent: () => undefined }, permissions: { roleOf: () => 'admin' }, services: { pro: { isQuietNow: () => false } } });
    const created = await execTool(tools, 'backup_create', { include_media: false, label: 'decoupled' });
    assert.match(created, /备份完成/);
    const list = await execTool(tools, 'backup_list');
    assert.match(list, /backup-.*-decoupled\.zip/);
    assert.ok(existsSync(join(dir, 'backups')));
    // 番茄仍受总开关停用
    const focus = tools.find((d) => d.name === 'focus_start');
    await assert.rejects(() => Promise.resolve(focus.execute({}, { session: { senderId: 'admin-1' } })), /未启用/);
    // 关闭备份开关后确实停用
    const handle2 = lifeMod.apply(ctx, { dir: join(root, 'x'), appId: 'x', botDataDir: join(root, 'x'), enabled: true, tickSeconds: 600, backup: { enabled: false, auto: false }, share: { enabled: false } }, { sender: { sendMarkdown: async () => {} }, permissions: { roleOf: () => 'admin' } });
    const t2 = ctx.get('tools');
    // 重新检索最后一次注册的工具（backup_create 可能重名，取最后一个）
    const list2 = tools.filter((d) => d.name === 'backup_create');
    await assert.rejects(() => Promise.resolve(list2[list2.length - 1].execute({}, { session: { senderId: 'admin-1' } })), /备份功能未启用/);
    handle2.dispose();
  } finally { handle?.dispose?.(); dispose(); rmSync(root, { recursive: true, force: true }); }
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) { for (const f of failures) console.error(f.err?.stack || f.err); process.exit(1); }
