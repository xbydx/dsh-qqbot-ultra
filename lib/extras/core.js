/**
 * extras — optional extension modules.
 *
 * 由 bootstrap 在主机器人工具注册点调用；每个模块互相隔离，单个模块失败只记录
 * 警告，不影响网关与其他工具。配置位于 `config.extras`（设置页「扩展功能」分区可编辑，
 * 也可在 cordis.patch.yml 手写）。
 */
import { join } from 'node:path';
import { resolveAgentCwd } from '../shared/dirs.js';
import { installHeartbeat } from './heartbeat/index.js';
import * as tts from './tts/index.js';
import * as bilibili from './bilibili/index.js';
import * as token from './token/index.js';
import * as paper from './paper/index.js';
import * as qqmusic from './qqmusic/index.js';
import * as rebang from './rebang/index.js';
import * as video from './video/index.js';
import * as bing from './bing/index.js';

/** 把候选值中 undefined 的键去掉，避免覆盖模块自带默认值 */
function compact(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
        if (v !== undefined)
            out[k] = v;
    }
    return out;
}

export async function registerExtras(ctx, config, logger, deps = {}) {
    const log = logger ?? console;
    const extras = config?.extras ?? {};
    if (extras.enabled === false) {
        log.info('im-qqbot: extras 已关闭（extras.enabled=false）');
        return undefined;
    }
    const cwd = resolveAgentCwd(config.cwd);
    const downloads = join(cwd, 'downloads');
    const python = extras.pythonBin ?? process.env.QQBOT_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
    const vision = config?.vision ?? {};
    const hasVision = Boolean(vision.provider && vision.model);
    const plan = [
        ['tts', tts, compact({ ...(extras.tts ?? {}), outDir: extras.tts?.outDir ?? join(downloads, 'tts') })],
        ['bilibili', bilibili, compact({
            ...(hasVision ? { visionProvider: vision.provider, visionModel: vision.model } : {}),
            ...(extras.bilibili ?? {}),
        })],
        ['token', token, {}],
        ['paper', paper, compact({
            ...(extras.paper ?? {}),
            pythonBin: extras.paper?.pythonBin ?? python,
            cacheDir: extras.paper?.cacheDir ?? join(downloads, 'papers'),
        })],
        ['qqmusic', qqmusic, {}],
        ['rebang', rebang, {}],
        ['video', video, compact({
            ...(config.provider ? { provider: config.provider } : {}),
            ...(config.model ? { model: config.model } : {}),
            ...(hasVision ? { visionProvider: vision.provider, visionModel: vision.model } : {}),
            ...(extras.video ?? {}),
            outDir: extras.video?.outDir ?? join(downloads, 'videos'),
            python: extras.video?.python ?? python,
        })],
        ['bing', bing, compact(extras.bing ?? {})],
    ];
    const registered = [];
    const unavailable = [];
    // DSH 0.4 起 tools / llm 等服务的 fiber 激活晚于插件 apply：启动时直接
    // ctx.get('tools') 会拿到 undefined。用 ctx.inject 声明依赖，服务就绪后
    // 再由 Cordis 回调注册；插件卸载时子 fiber 随之销毁，工具自动注销。
    const registerWhenReady = (mod, modConfig, dependencies) => {
        try {
            ctx.inject(dependencies, async (scopedCtx) => {
                try {
                    await mod.apply(scopedCtx, modConfig);
                }
                catch (err) {
                    unavailable.push(mod.name ?? 'extras');
                    log.warn(`im-qqbot: extras 注册失败: ${err instanceof Error ? err.message : String(err)}`);
                }
            });
        }
        catch (err) {
            log.warn(`im-qqbot: extras 依赖 ${dependencies.join('/')} 不可用: ${err instanceof Error ? err.message : String(err)}`);
        }
    };
    for (const [name, mod, modConfig] of plan) {
        // 单独关闭某个工具模块：extras.<name>.enabled === false。未设时默认开启。
        if (extras[name]?.enabled === false) {
            log.info(`im-qqbot: extras/${name} 已关闭（extras.${name}.enabled=false）`);
            continue;
        }
        // video 调用 llm.stream 写脚本，其余仅需 tools；服务未激活时等 inject 回调。
        const dependencies = name === 'video' ? ['tools', 'llm'] : ['tools'];
        registerWhenReady(mod, modConfig, dependencies);
        registered.push(name);
    }
    let heartbeat;
    try {
        heartbeat = installHeartbeat(ctx, config, log, deps, extras.heartbeat ?? {});
        if (heartbeat)
            registered.push('heartbeat');
    }
    catch (err) {
        log.warn(`im-qqbot: extras/heartbeat 初始化失败: ${err instanceof Error ? err.message : String(err)}`);
    }
    log.info(`im-qqbot: extras 已排队注册 [${registered.join(', ')}]`);
    return {
        recordInbound: (messageCtx) => heartbeat?.recordInbound?.(messageCtx),
    };
}

export default { registerExtras };
