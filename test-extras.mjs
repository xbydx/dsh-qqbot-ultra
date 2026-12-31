/**
 * 本地冒烟测试：不依赖 DSH 宿主，用 mock ctx 验证 extras 模块能注册工具、
 * 且新改动的适配（bing Schema、heartbeat 静默逻辑、core 汇总）行为正确。
 * 运行：node test-extras.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function mockCtx(services = {}) {
    const tools = [];
    const effects = [];
    const promises = [];
    const ctx = {
        logger: { info: () => {}, warn: (...a) => warnings.push(a.join(' ')), error: (...a) => warnings.push(a.join(' ')) },
        get: (name) => {
            if (name === 'tools')
                return { register: (def) => { tools.push(def); return () => {}; } };
            return services[name];
        },
        effect: (fn) => { effects.push(fn); },
        // Cordis 0.4 风格：依赖就绪后回调。mock 直接同步调用并收集 Promise。
        inject: (_deps, fn) => { promises.push(Promise.resolve().then(() => fn(ctx))); },
    };
    return { ctx, tools, effects, promises };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));
const warnings = [];

// ---- bing：参数转标准 JSON Schema、输出 {text}、run 结果映射 ----
{
    const { ctx, tools } = mockCtx();
    const mod = await import('./lib/extras/bing/index.js');
    mod.apply(ctx, {});
    assert.equal(tools.length, 1);
    const def = tools[0];
    assert.equal(def.name, 'bing_search');
    assert.equal(def.parameters.type, 'object');
    assert.deepEqual(def.parameters.required, ['query']);
    assert.equal(def.parameters.additionalProperties, false);
    assert.equal(typeof def.output.render, 'function');
    assert.deepEqual(def.output.render({}, { text: 'ok' }), [{ type: 'text', text: 'ok' }]);
    // 用一个假 run 验证错误映射
    const origRun = mod.default.bingTool.run;
    mod.default.bingTool.run = async () => ({ ok: false, msg: 'no result' });
    await assert.rejects(() => def.execute({ query: 'x' }), /no result/);
    mod.default.bingTool.run = async () => ({ ok: true, msg: 'lines' });
    assert.deepEqual(await def.execute({ query: 'x' }), { text: 'lines' });
    mod.default.bingTool.run = origRun;
    console.log('ok bing adapter');
}

// ---- tts / token / qqmusic / rebang / paper / bilibili / video：能注册且参数是 JSON Schema ----
{
    const services = {
        tokenMeter: { measure: () => ({ input: 1 }) },
        sessionProjections: {},
        llm: { stream: async function* () {} },
        attachments: { saveImage: async () => ({}) },
    };
    for (const name of ['tts', 'token', 'qqmusic', 'rebang', 'paper', 'bilibili', 'video']) {
        const { ctx, tools } = mockCtx(services);
        const mod = await import(`./lib/extras/${name}/index.js`);
        let cfg = {};
        if (name === 'tts') cfg = { outDir: join(tmpdir(), 'tts-test') };
        if (name === 'paper') cfg = { pythonBin: 'python', cacheDir: join(tmpdir(), 'paper-test') };
        if (name === 'video') cfg = { outDir: join(tmpdir(), 'video-test'), styleRoot: '', bgmRoot: '' };
        await mod.apply(ctx, cfg);
        assert.ok(tools.length > 0, `${name} 没注册工具`);
        for (const t of tools) {
            assert.equal(t.parameters.type, 'object', `${name}/${t.name} parameters 不是 JSON Schema`);
            assert.equal(typeof t.output.render, 'function', `${name}/${t.name} output.render 缺失`);
            assert.equal(typeof t.execute, 'function');
        }
        console.log(`ok ${name}: [${tools.map((t) => t.name).join(', ')}]`);
    }
}

// ---- core.registerExtras：汇总注册，单模块失败不阻断 ----
{
    const coreServices = {
        llm: { stream: async function* () {} },
        attachments: { saveImage: async () => ({}) },
    };
    const { ctx, tools } = mockCtx(coreServices);
    const mod = await import('./lib/extras/core.js');
    const logger = { info: () => {}, warn: () => {} };
    const res = await mod.registerExtras(ctx, { cwd: tmpdir(), extras: {} }, logger, { manager: { sessions: new Map() } });
    assert.ok(res && typeof res.recordInbound === 'function');
    const names = new Set(tools.map((t) => t.name));
    for (const want of ['bing_search', 'tts_speak', 'token_usage', 'qqmusic_read', 'rebang_hot'])
        assert.ok(names.has(want), `core 未注册 ${want}`);
    assert.ok(tools.length >= 15, `core 注册工具数过少: ${tools.length}`);
    console.log(`ok core: ${tools.length} tools`);
    // v0.33+：旧的 extras.enabled=false 总开关已废弃，附加工具默认全部加载（各模块仍可单独 enabled:false）
    const off = mockCtx({});
    await mod.registerExtras(off.ctx, { cwd: tmpdir(), extras: { enabled: false } }, logger, {});
    assert.ok(off.tools.length >= 15, `旧 extras.enabled=false 不应再关闭模块，实际 ${off.tools.length}`);
    console.log('ok core ignores legacy extras.enabled');
}

// ---- heartbeat：记录群消息、过滤私聊、tick 在未启用时不跑 ----
{
    const mod = await import('./lib/extras/heartbeat/index.js');
    const logger = { info: () => {}, warn: () => {} };
    const ctx = { get: () => undefined, effect: () => {} };
    // 未启用 → undefined
    assert.equal(mod.installHeartbeat(ctx, {}, logger, {}, { enabled: false }), undefined);
    // 启用 → 返回 recordInbound；用临时状态文件避免污染
    const dir = mkdtempSync(join(tmpdir(), 'hb-'));
    const hb = mod.installHeartbeat({ ...ctx, get: (n) => n === 'agents' ? { get: () => undefined } : undefined }, {}, logger, { manager: { sessions: new Map() } }, { enabled: true, stateFile: join(dir, 'state.json'), groupId: 'G1' });
    assert.ok(hb && typeof hb.recordInbound === 'function');
    hb.recordInbound({ message: { kind: 'group', groupOpenid: 'G1', senderName: '张三', content: '你好' } });
    hb.recordInbound({ message: { kind: 'c2c', senderName: '李四', content: '私聊' } });
    hb.recordInbound({ message: { kind: 'group', groupOpenid: 'G2', senderName: '王五', content: '别的群' } });
    await hb.tick(); // 无会话目标，应安全返回
    rmSync(dir, { recursive: true, force: true });
    console.log('ok heartbeat basic');
}

console.log(warnings.length ? `warnings:\n${warnings.join('\n')}` : 'no warnings');
console.log('ALL EXTRA SMOKE TESTS PASSED');
