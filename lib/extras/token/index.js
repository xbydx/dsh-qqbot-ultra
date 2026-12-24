/**
 * qqbot-token-tool — 汇报当前 QQ 会话的 token 用量与上下文压力。
 *
 * 数据来源：
 *   - ctx.tokenMeter.measure(session)    当前上下文压力估算
 *   - sessionProjections tokenUsage      由 provider 上报的累计用量
 *   - sessionProjections contextPressure 预计 prompt 大小 / 上下文窗口
 * 所有数据读取都做了容错，任一服务缺失或抛错都不影响其它字段。
 */
export const name = 'qqbot-token-tool'
export const inject = ['tools']

const TOOL_NAME = 'token_usage'

function formatInt(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0'
  return Math.round(n).toLocaleString('en-US')
}

/** 返回 " (xx.x%)"，分母无效时返回空串 */
function ratioSuffix(part, whole) {
  const a = Number(part)
  const b = Number(whole)
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return ''
  return ` (${((a / b) * 100).toFixed(1)}%)`
}

function sumBuckets(bucket) {
  return bucket.uncachedInputTokens + bucket.outputTokens + bucket.cacheReadTokens + bucket.cacheWriteTokens
}

export function apply(ctx) {
  const tools = ctx.get('tools')
  if (!tools?.register) {
    ctx.logger?.warn('[qqbot-token-tool] tools 服务不可用，工具未注册')
    return
  }

  tools.register({
    name: TOOL_NAME,
    description:
      'Report token usage for the current QQ session and the current context pressure. '
      + 'Use this when the user asks how many tokens this conversation used, how much context is left, '
      + 'or what the current turn/request cost. Returns session cumulative usage, the last request, '
      + 'and the projected prompt size versus the context window. Numbers are estimates from the DSH '
      + 'token meter; do not invent other numbers.',
    parameters: {
      type: 'object',
      properties: {
        detail: {
          type: 'string',
          enum: ['summary', 'full'],
          description: 'summary=one compact report; full=include cache buckets and last-request details.',
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    async execute(args, exec) {
      const session = exec?.agent?.session
      if (!session) return { text: '拿不到当前会话，无法统计 token。' }

      const meter = ctx.get('tokenMeter')
      const projections = ctx.get('sessionProjections')
      const full = args?.detail === 'full'

      // 三个来源各自独立读取，失败按 null 处理
      let usage = null
      let pressure = null
      let measurement = null
      try { usage = projections?.stateOf?.(session, 'tokenUsage') ?? null } catch { /* 忽略 */ }
      try { pressure = projections?.stateOf?.(session, 'contextPressure') ?? null } catch { /* 忽略 */ }
      try { measurement = meter?.measure?.(session) ?? null } catch { /* 忽略 */ }

      if (!usage && !pressure && !measurement) {
        return { text: 'Token 统计服务不可用（tokenMeter / sessionProjections 未挂载）。' }
      }

      const totals = usage?.totals
      const lines = ['【Token 用量】本会话']
      if (totals) {
        const grandTotal = sumBuckets(totals)
        lines.push(
          `累计：未缓存输入 ${formatInt(totals.uncachedInputTokens)}｜缓存读 ${formatInt(totals.cacheReadTokens)}`
          + `｜输出 ${formatInt(totals.outputTokens)}｜合计 ${formatInt(grandTotal)}`,
        )
        if (full) {
          lines.push(`缓存：读 ${formatInt(totals.cacheReadTokens)}｜写 ${formatInt(totals.cacheWriteTokens)}`)
        }
      } else if (measurement) {
        lines.push(`累计：约 ${formatInt(measurement.totalTokens)}（按当前上下文估算）`)
      }

      if (usage?.last) {
        const last = usage.last
        const b = last.buckets
        lines.push(
          `最近一次请求：turn ${last.turn} / step ${last.step}`
          + `｜未缓存输入 ${formatInt(b.uncachedInputTokens)}｜缓存读 ${formatInt(b.cacheReadTokens)}`
          + `｜输出 ${formatInt(b.outputTokens)}｜合计 ${formatInt(sumBuckets(b))}`,
        )
      }

      const projected = pressure?.projectedTokens ?? pressure?.surfaceTokens ?? measurement?.totalTokens
      const windowSize = pressure?.contextWindow
      if (projected !== undefined) {
        const suffix = windowSize ? ` / ${formatInt(windowSize)}${ratioSuffix(projected, windowSize)}` : ''
        lines.push(`当前上下文：约 ${formatInt(projected)} tokens${suffix}`)
      }
      if (pressure?.pressureTokens !== undefined && full) {
        lines.push(`最近一次 prompt 实测：${formatInt(pressure.pressureTokens)} tokens`)
      }
      if (measurement?.surfaceTokens !== undefined && full) {
        lines.push(`当前 surface：${formatInt(measurement.surfaceTokens)} tokens（${measurement.nodes?.length ?? 0} 个节点）`)
      }

      lines.push('')
      lines.push('注：累计值来自 provider 上报的 usage；上下文压力是 DSH 的估算值，不是账单。')
      return { text: lines.join('\n') }
    },
  })
  console.log(`[qqbot-token-tool] ${TOOL_NAME} 已注册`)
  ctx.logger?.info(`[qqbot-token-tool] ${TOOL_NAME} 已注册`)
}
