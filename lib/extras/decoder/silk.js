/**
 * silk.js — SILK 编解码加载器（v0.52.0）
 *
 * 优先加载 npm 依赖 silk-wasm；如果宿主安装环境没有安装该依赖，则回退到
 * 插件内置的 vendor/silk-wasm（MIT 许可，随插件分发），保证 QQ 语音条编解码
 * 不需要用户额外安装任何第三方软件。
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const VENDOR_ENTRY = join(HERE, 'vendor', 'silk-wasm', 'lib', 'index.mjs');

/** 加载 silk-wasm 模块（npm 依赖优先，其次内置 vendor） */
export async function loadSilk() {
    try {
        const mod = await import('silk-wasm');
        if (mod?.encode && mod?.decode) return { ...mod, source: 'npm:silk-wasm' };
    } catch { /* fall through to bundled copy */ }
    if (existsSync(VENDOR_ENTRY)) {
        const mod = await import(pathToFileURL(VENDOR_ENTRY).href);
        if (mod?.encode && mod?.decode) return { ...mod, source: 'bundled:silk-wasm' };
    }
    throw new Error('SILK 编解码组件缺失：插件内置 silk-wasm 未找到，请重新安装插件（无需单独安装第三方软件）');
}

export { VENDOR_ENTRY };
