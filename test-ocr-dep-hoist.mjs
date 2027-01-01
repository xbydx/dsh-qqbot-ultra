/**
 * OCR / 内置依赖路径探测单测：覆盖依赖被提升到上级 node_modules（插件目录内无 node_modules）的布局，
 * 防止再次出现「功能可用但依赖面板误报内置 OCR 组件缺失」。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

let pass = 0, fail = 0;
const test = async (name, fn) => {
  try { await fn(); console.log(`  ✅ ${name}`); pass++; }
  catch (e) { console.error(`  ❌ ${name}\n     ${e.stack || e.message}`); fail++; }
};

const tmp = mkdtempSync(join(tmpdir(), 'qqbot-dep-hoist-'));
try {
  const { findNodePackageDir } = await import('./lib/host/dependency-manager.js');
  const { listDependencies } = await import('./lib/host/dependency-manager.js');

  await test('1. 依赖被提升到上级 node_modules（插件子目录内无 node_modules）时仍能向上找到', () => {
    const profileDir = join(tmp, 'profile');
    const pkgs = ['tesseract.js', '@tesseract.js-data/eng', '@tesseract.js-data/chi_sim'];
    for (const spec of pkgs) {
      const dir = join(profileDir, 'node_modules', ...spec.split('/'));
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: spec, version: '1.0.0', main: 'index.js' }));
      writeFileSync(join(dir, 'index.js'), 'module.exports = {};');
    }
    const fakeHostDir = join(profileDir, 'node_modules', 'dsh-qqbot-ultra', 'lib', 'host');
    mkdirSync(fakeHostDir, { recursive: true });
    // 确认插件本地没有 node_modules
    for (const spec of pkgs) {
      const found = findNodePackageDir(spec, fakeHostDir);
      assert.ok(found, `${spec} 未从 ${fakeHostDir} 向上找到`);
      assert.equal(found, join(profileDir, 'node_modules', ...spec.split('/')));
    }
  });

  await test('2. 包 exports 不导出 package.json 时通过主入口或向上目录查找也能定位', () => {
    const profileDir = join(tmp, 'profile-exports');
    const dir = join(profileDir, 'node_modules', 'fake-esm-pkg');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fake-esm-pkg', version: '2.0.0', main: 'index.js', exports: { '.': './index.js' } }));
    writeFileSync(join(dir, 'index.js'), 'export default 1;');
    const start = join(profileDir, 'node_modules', 'host-plugin', 'lib');
    mkdirSync(start, { recursive: true });
    assert.equal(findNodePackageDir('fake-esm-pkg', start), dir);
  });

  await test('3. 真正不存在的包返回 null，不误报已就绪', () => {
    assert.equal(findNodePackageDir('definitely-not-installed-qqbot-pkg-xyz', join(tmp, 'profile', 'node_modules', 'x', 'lib')), null);
  });

  await test('4. 当前开发环境 listDependencies 中 OCR 状态为 ready（与 jimp 图片库一致）', () => {
    const res = listDependencies({});
    const items = res?.items || res?.dependencies || [];
    const ocr = items.find((i) => i.id === 'tesseract-ocr');
    assert.ok(ocr, '未找到 tesseract-ocr 项');
    assert.equal(ocr.status, 'ready', `OCR 状态异常: ${ocr.status} ${ocr.detail}`);
  });

  await test('5. 前端内置项仅在 ready 时显示「随插件可用」，未就绪时引导重启并重新检测', () => {
    const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
    assert.ok(client.includes('item.status === "ready"') && client.includes('再点上方「重新检测」刷新状态'));
    const depSrc = readFileSync(new URL('./lib/host/dependency-manager.js', import.meta.url), 'utf8');
    assert.equal(depSrc.includes("!existsSync(join(PLUGIN_ROOT, 'node_modules', ...s.split('/')))"), false, 'OCR 不应再只查插件本地 node_modules');
  });
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
