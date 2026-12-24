/**
 * extras — optional tool pack ported from dsh-qqbot-plus (zaofan, MIT).
 *
 * 由 bootstrap 在主机器人工具注册点调用；每个模块互相隔离，单个模块失败只记录
 * 警告，不影响网关与其他工具。配置位于 `config.extras`（cordis.patch.yml 手写，
 * 设置页暂不暴露）。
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
    const tools = ctx.get('tools');
    if (!tools?.register) {
        log.warn('im-qqbot: extras 未注册（tools 服务不可用）');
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
    for (const [name, mod, modConfig] of plan) {
        try {
            await mod.apply(ctx, modConfig);
            registered.push(name);
        }
        catch (err) {
            log.warn(`im-qqbot: extras/${name} 注册失败: ${err instanceof Error ? err.message : String(err)}`);
        }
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
    log.info(`im-qqbot: extras 已加载 [${registered.join(', ')}]`);
    return {
        recordInbound: (messageCtx) => heartbeat?.recordInbound?.(messageCtx),
    };
}

export default { registerExtras };
