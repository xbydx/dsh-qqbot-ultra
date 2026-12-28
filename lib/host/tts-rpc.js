/**
 * 语音合成设置页 RPC 端点（v0.10.0）
 *
 * 设置页「语音合成」主题用：
 *   - tts.providers : 列出六个引擎的元数据 + 是否已配置（缺什么）+ 当前引擎
 *   - tts.voices    : 查询某引擎音色列表（优先用设置页草稿里的凭据，未保存也能查；
 *                     edge / 豆包(填了 AK/SK) 向服务器实时查询，其余用官方音色表或本地预设）
 *   - tts.preview   : 用草稿里的引擎/音色/语速合成一段试听音频，返回 dataUrl 给设置页直接播放
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { resolveSettings, listVoices, synthesize, TTS_PROVIDERS, providerNeedsConfig } from '../extras/tts/index.js'
import { rpcOk, rpcFailure } from '../rpc-carrier.js'

const MIME_BY_EXT = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.silk': 'audio/silk' }
const PREVIEW_TEXT = '你好呀，这是一段试听语音，听听这个音色和语速合不合适。'

function buildSettings(config, creds) {
    const base = (config && config.extras && config.extras.tts) || {}
    const draft = creds && typeof creds === 'object' && !Array.isArray(creds) ? creds : {}
    const merged = { ...base }
    for (const [k, v] of Object.entries(draft)) {
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
            merged[k] = v
    }
    return resolveSettings(merged)
}

export function createTtsRpcHandler(config) {
    // v0.15.2：config 可传函数 (appId) => 该机器人的配置；不传 appId 时沿用主机器人配置
    const cfgOf = typeof config === 'function' ? config : () => config;
    return async (method, payload) => {
        const config = cfgOf(payload?.appId);
        try {
            if (method === 'tts.providers') {
                const cfg = buildSettings(config, {})
                const providers = TTS_PROVIDERS.map(p => {
                    const st = providerNeedsConfig(p.id, cfg)
                    return {
                        id: p.id, label: p.label, short: p.short, defaultVoice: p.defaultVoice,
                        hint: p.hint, speedMode: p.speedMode, speedNote: p.speedNote, voicesSource: p.voicesSource,
                        ready: st.ready, missing: st.missing,
                    }
                })
                return rpcOk({ providers, current: cfg.provider, voice: cfg.voice, speed: cfg.speed })
            }
            if (method === 'tts.voices') {
                const cfg = buildSettings(config, payload.creds)
                const provider = typeof payload.provider === 'string' && payload.provider.trim() ? payload.provider.trim() : cfg.provider
                const res = await listVoices(provider, cfg, { refresh: payload.refresh === true })
                return rpcOk(res)
            }
            if (method === 'tts.preview') {
                const cfg = buildSettings(config, payload.creds)
                const dir = mkdtempSync(join(tmpdir(), 'qqbot-tts-preview-'))
                try {
                    cfg.directory = dir
                cfg.cacheDir = join(dir, 'cache')
                cfg.cacheEnabled = false
                    const text = typeof payload.text === 'string' && payload.text.trim()
                        ? [...payload.text.trim()].slice(0, 120).join('')
                        : PREVIEW_TEXT
                    const args = { text, format: 'mp3' }
                    if (typeof payload.provider === 'string' && payload.provider.trim()) args.provider = payload.provider.trim()
                    if (typeof payload.voice === 'string' && payload.voice.trim()) args.voice = payload.voice.trim()
                    if (payload.speed !== undefined && payload.speed !== null && payload.speed !== '') args.speed = payload.speed
                    const res = await synthesize(args, cfg)
                    const buf = readFileSync(res.path)
                    const mime = MIME_BY_EXT[extname(res.path).toLowerCase()] || 'application/octet-stream'
                    return rpcOk({
                        dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
                        mime, bytes: buf.length,
                        provider: res.provider, voice: res.voice, format: res.format,
                        speed: res.speed, note: res.note || '',
                    })
                }
                finally {
                    try { rmSync(dir, { recursive: true, force: true }) } catch { /* 忽略清理失败 */ }
                }
            }
            return rpcFailure('qqbot/unknown-method', `未知的方法：${String(method)}`)
        }
        catch (err) {
            return rpcFailure('qqbot/tts-error', err instanceof Error ? err.message : String(err))
        }
    }
}