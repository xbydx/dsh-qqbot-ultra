/**
 * qqbot-token-tool — 汇报当前 QQ 会话的 token 用量与上下文压力。
 *
 * 数据来源彼此独立容错：
 *   - ctx.tokenMeter.measure(session)    当前上下文测量结果
 *   - sessionProjections tokenUsage      累计 provider 用量与最近一次请求
 *   - sessionProjections contextPressure 预计 prompt 大小 / 上下文窗口
 * 先采集快照，再由渲染函数拼成 { text }。
 */
export const name = 'qqbot-token-tool'
export const inject = ['tools']

const TOOL = 'token_usage'
const TAG = '[qqbot-token-tool]'
const NO_SESSION = '拿不到当前会话，无法统计 token。'
const NO_BACKEND = 'Token 统计服务不可用（tokenMeter / sessionProjections 未挂载）。'
const REPORT_HEAD = '【Token 用量】本会话'
const REPORT_FOOT = '注：累计值来自 provider 上报的 usage；上下文压力是 DSH 的估算值，不是账单。'
const TEXT_SCHEMA = Object.freeze({ type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false })

const DESCRIPTION = 'Report token usage for the current QQ session and the current context pressure. Use this when the user asks how many tokens this conversation used, how much context is left, or what the current turn/request cost. Returns session cumulative usage, the last request, and the projected prompt size versus the context window. Numbers are estimates from the DSH token meter; do not invent other numbers.'

const objectSchema = (properties, required) => ({ type: 'object', properties, ...(required ? { required } : {}), additionalProperties: false })
const textOutput = (toText) => ({ schema: TEXT_SCHEMA, render: (_args, value) => [{ type: 'text', text: toText(value) }] })
const formatInteger = (value) => (Number.isFinite(Number(value)) ? Math.round(Number(value)).toLocaleString('en-US') : '0')
const percentSuffix = (part, whole) => {
  const numerator = Number(part)
  const denominator = Number(whole)
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return ''
  return ` (${((numerator / denominator) * 100).toFixed(1)}%)`
}
const bucketSum = (b) => b.uncachedInputTokens + b.outputTokens + b.cacheReadTokens + b.cacheWriteTokens

const PARAMETERS = objectSchema({
  detail: { type: 'string', enum: ['summary', 'full'], description: 'summary=one compact report; full=include cache buckets and last-request details.' },
})

/** 读取三个可选来源；任一抛错都折算成 null */
function takeSnapshot(ctx, session) {
  const usageProjection = ctx.get('sessionProjections')
  const pressureGauge = ctx.get('tokenMeter')
  const attempt = (fn) => { try { return fn() ?? null } catch { return null } }
  return {
    usage: attempt(() => usageProjection?.stateOf?.(session, 'tokenUsage')),
    pressure: attempt(() => usageProjection?.stateOf?.(session, 'contextPressure')),
    measurement: attempt(() => pressureGauge?.measure?.(session)),
  }
}

/** 快照 → 文本行；full 模式追加缓存写入、prompt 实测与 surface 节点数 */
function composeReport(snapshot, full) {
  const { usage, pressure, measurement } = snapshot
  const rows = []
  const totals = usage?.totals

  if (totals) {
    const parts = [
      `未缓存输入 ${formatInteger(totals.uncachedInputTokens)}`,
      `缓存读 ${formatInteger(totals.cacheReadTokens)}`,
      `输出 ${formatInteger(totals.outputTokens)}`,
      `合计 ${formatInteger(bucketSum(totals))}`,
    ]
    rows.push(`累计：${parts.join('｜')}`)
    if (full) rows.push(`缓存：读 ${formatInteger(totals.cacheReadTokens)}｜写 ${formatInteger(totals.cacheWriteTokens)}`)
  }
  if (!totals && measurement) {
    rows.push(`累计：约 ${formatInteger(measurement.totalTokens)}（按当前上下文估算）`)
  }

  const last = usage?.last
  if (last) {
    const bucket = last.buckets
    const requestParts = [
      `turn ${last.turn} / step ${last.step}`,
      `未缓存输入 ${formatInteger(bucket.uncachedInputTokens)}`,
      `缓存读 ${formatInteger(bucket.cacheReadTokens)}`,
      `输出 ${formatInteger(bucket.outputTokens)}`,
      `合计 ${formatInteger(bucketSum(bucket))}`,
    ]
    rows.push(`最近一次请求：${requestParts.join('｜')}`)
  }

  const estimate = pressure?.projectedTokens ?? pressure?.surfaceTokens ?? measurement?.totalTokens
  const capacity = pressure?.contextWindow
  if (estimate !== undefined) {
    const windowPart = capacity ? ` / ${formatInteger(capacity)}${percentSuffix(estimate, capacity)}` : ''
    rows.push(`当前上下文：约 ${formatInteger(estimate)} tokens${windowPart}`)
  }
  if (full && pressure?.pressureTokens !== undefined) {
    rows.push(`最近一次 prompt 实测：${formatInteger(pressure.pressureTokens)} tokens`)
  }
  if (full && measurement?.surfaceTokens !== undefined) {
    const nodeCount = measurement.nodes?.length ?? 0
    rows.push(`当前 surface：${formatInteger(measurement.surfaceTokens)} tokens（${nodeCount} 个节点）`)
  }

  return [REPORT_HEAD, ...rows, '', REPORT_FOOT].join('\n')
}

export const apply = (ctx) => {
  const registry = ctx.get('tools')
  if (!registry?.register) {
    ctx.logger?.warn(`${TAG} tools 服务不可用，工具未注册`)
    return
  }

  registry.register({
    name: TOOL,
    description: DESCRIPTION,
    parameters: PARAMETERS,
    output: textOutput((value) => value.text),
    execute: async (args, exec) => {
      const chat = exec?.agent?.session
      if (!chat) return { text: NO_SESSION }
      const snapshot = takeSnapshot(ctx, chat)
      const nothing = !snapshot.usage && !snapshot.pressure && !snapshot.measurement
      if (nothing) return { text: NO_BACKEND }
      return { text: composeReport(snapshot, args?.detail === 'full') }
    },
  })

  console.log(`${TAG} ${TOOL} 已注册`)
  ctx.logger?.info(`${TAG} ${TOOL} 已注册`)
}
