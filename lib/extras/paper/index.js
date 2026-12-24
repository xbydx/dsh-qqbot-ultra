/**
 * Paper extras: look up academic works through free metadata services and
 * expose them as the paper_search / paper_read tools.
 *
 * Metadata comes from OpenAlex, with arXiv as the fallback/preprint source.
 * Paywalls are never bypassed: when a work has no open-access PDF, only the
 * metadata and abstract are reported.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'qqbot-paper-tool'
export const inject = ['tools']

const SEARCH_TOOL = 'paper_search'
const READ_TOOL = 'paper_read'
const LOG_TAG = '[qqbot-paper-tool]'
const USER_AGENT = 'dsh-qqbot-paper-tool/0.1 (mailto:qqbot@example.com)'
const OPENALEX_WORKS = 'https://api.openalex.org/works'
const ARXIV_QUERY = 'https://export.arxiv.org/api/query'

const REQUEST_TIMEOUT = 20000
const PDF_TIMEOUT_FLOOR = 60000
const EXTRACT_TIMEOUT = 30000
const MAX_BUFFER = 4 * 1024 * 1024
const PDF_MIN_BYTES = 1024
const PDF_MAX_BYTES = 30 * 1024 * 1024
const CHARS_DEFAULT = 7000
const CHARS_MIN = 1000
const CHARS_MAX = 12000
const STDOUT_LOG_LIMIT = 300

const runFile = promisify(execFile)
const extractedCache = new Map()
const moduleDir = dirname(fileURLToPath(import.meta.url))

/* ------------------------------------------------------------------ */
/* text helpers                                                        */
/* ------------------------------------------------------------------ */

function oneLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function shorten(value, max) {
  const flat = oneLine(value)
  return flat.length > max ? flat.slice(0, max) + '…' : flat
}

function charBudget(value) {
  const asked = Number(value) || CHARS_DEFAULT
  return Math.min(Math.max(asked, CHARS_MIN), CHARS_MAX)
}

/* ------------------------------------------------------------------ */
/* metadata shaping                                                    */
/* ------------------------------------------------------------------ */

/** Rebuild plain prose from OpenAlex's inverted-index abstract. */
function decodeAbstract(work) {
  const index = work?.abstract_inverted_index
  if (!index || typeof index !== 'object') return ''
  const placed = []
  for (const [token, slots] of Object.entries(index)) {
    if (!Array.isArray(slots)) continue
    for (const slot of slots) {
      if (Number.isInteger(slot)) placed.push({ slot, token })
    }
  }
  placed.sort((left, right) => left.slot - right.slot)
  return oneLine(placed.map(({ token }) => token).join(' '))
}

function creditedAuthors(work) {
  const listed = work?.authorships ?? []
  const names = []
  for (const entry of listed) {
    const person = entry?.author?.display_name
    if (person) names.push(person)
    if (names.length === 6) break
  }
  return names
}

function asPaper(work) {
  return {
    id: String(work?.id ?? ''),
    title: oneLine(work?.display_name || work?.title || '(无标题)'),
    year: work?.publication_year ?? null,
    doi: String(work?.doi ?? '').replace(/^https?:\/\/doi\.org\//i, ''),
    authors: creditedAuthors(work),
    venue: oneLine(work?.primary_location?.source?.display_name || ''),
    citations: Number(work?.cited_by_count ?? 0),
    oaUrl: oneLine(
      work?.open_access?.oa_url || work?.best_oa_location?.pdf_url || '',
    ),
    abstract: decodeAbstract(work),
  }
}

/** Split arXiv Atom XML into paper records. */
function parseArxivFeed(xml) {
  const papers = []
  const entryPattern = /<entry>([\s\S]*?)<\/entry>/g
  for (const hit of xml.matchAll(entryPattern)) {
    const block = hit[1]
    const readTag = (tag) => {
      const found = block.match(
        new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)<\\/' + tag + '>', 'i'),
      )
      if (!found) return ''
      return oneLine(found[1].replace(/<[^>]+>/g, ' '))
    }
    const url = readTag('id')
    const issued = readTag('published')
    const people = []
    const authorPattern = /<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/g
    for (const person of block.matchAll(authorPattern)) {
      people.push(oneLine(person[1]))
      if (people.length === 6) break
    }
    papers.push({
      id: url,
      title: readTag('title'),
      year: issued ? issued.slice(0, 4) : null,
      authors: people,
      venue: 'arXiv',
      citations: 0,
      oaUrl:
        url.replace(/^http:/, 'https:').replace('/abs/', '/pdf/') + '.pdf',
      abstract: readTag('summary'),
    })
  }
  return papers
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

async function getJson(url, timeoutMs, extraHeaders = {}) {
  const response = await fetch(url, {
    headers: {
      'user-agent': USER_AGENT,
      accept: 'application/json',
      ...extraHeaders,
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`)
  return response.json()
}

async function getXml(url, timeoutMs) {
  const response = await fetch(url, {
    headers: {
      'user-agent': USER_AGENT,
      accept: 'application/atom+xml,text/xml,*/*',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status} ${url}`)
  return response.text()
}

async function getPdfBytes(url, timeoutMs) {
  const response = await fetch(url, {
    headers: {
      'user-agent': USER_AGENT,
      accept: 'application/pdf,*/*',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new Error(`PDF HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  const looksLikePdf = bytes.subarray(0, 4).toString('ascii') === '%PDF'
  if (bytes.length < PDF_MIN_BYTES || !looksLikePdf) {
    throw new Error('not a PDF response')
  }
  if (bytes.length > PDF_MAX_BYTES) {
    throw new Error(`PDF too large (${bytes.length} bytes)`)
  }
  return bytes
}

/* ------------------------------------------------------------------ */
/* local PDF cache + extraction                                        */
/* ------------------------------------------------------------------ */

function cachePathFor(bytes, cacheDir) {
  const digest = createHash('sha1').update(bytes).digest('hex').slice(0, 16)
  return join(cacheDir, `${digest}.pdf`)
}

async function cachePdf(url, cacheDir, timeoutMs) {
  const bytes = await getPdfBytes(url, timeoutMs)
  await mkdir(cacheDir, { recursive: true })
  const destination = cachePathFor(bytes, cacheDir)
  await writeFile(destination, bytes)
  return destination
}

async function runExtractor(pdfPath, pythonBin, maxChars, timeoutMs) {
  const helper = join(moduleDir, 'pdf_extract.py')
  let stdout
  try {
    const done = await runFile(
      pythonBin,
      [helper, pdfPath, String(maxChars)],
      { timeout: timeoutMs, maxBuffer: MAX_BUFFER, encoding: 'utf8' },
    )
    stdout = done.stdout
  } catch (cause) {
    const tail = cause?.stderr
      ? ` | ${String(cause.stderr).slice(0, STDOUT_LOG_LIMIT)}`
      : ''
    throw new Error(`${cause?.message ?? cause}${tail}`)
  }
  const parsed = JSON.parse(stdout)
  return {
    pages: Number(parsed.pages) || 0,
    chars: Number(parsed.chars) || 0,
    text: String(parsed.text || '').trim(),
  }
}

/* ------------------------------------------------------------------ */
/* source queries                                                      */
/* ------------------------------------------------------------------ */

function buildOpenAlexFilter(yearFrom, openAccess) {
  const clauses = []
  if (yearFrom) clauses.push(`from_publication_date:${yearFrom}-01-01`)
  if (openAccess) clauses.push('is_oa:true')
  return clauses.join(',')
}

async function findOnOpenAlex(question, limit, { yearFrom, openAccess }, timeoutMs) {
  const search = new URLSearchParams({
    search: question,
    'per-page': String(limit),
  })
  const filter = buildOpenAlexFilter(yearFrom, openAccess)
  if (filter) search.set('filter', filter)
  const payload = await getJson(`${OPENALEX_WORKS}?${search}`, timeoutMs)
  return (payload.results ?? []).map(asPaper)
}

async function findOnArxiv(question, limit, timeoutMs) {
  const escaped = encodeURIComponent(question)
  const xml = await getXml(
    `${ARXIV_QUERY}?search_query=all:${escaped}&max_results=${limit}`,
    timeoutMs,
  )
  return parseArxivFeed(xml)
}

async function fetchArxivById(arxivId, timeoutMs) {
  const xml = await getXml(
    `${ARXIV_QUERY}?id_list=${encodeURIComponent(arxivId)}&max_results=1`,
    timeoutMs,
  )
  return parseArxivFeed(xml)[0]
}

async function fetchOpenAlexWork(rawId, timeoutMs) {
  if (/^W\d+$/i.test(rawId)) {
    return getJson(`${OPENALEX_WORKS}/${encodeURIComponent(rawId)}`, timeoutMs)
  }
  const doi = rawId
    .replace(/^https?:\/\/doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
  return getJson(
    `${OPENALEX_WORKS}/https://doi.org/${encodeURIComponent(doi)}`,
    timeoutMs,
  )
}

/* ------------------------------------------------------------------ */
/* rendering                                                           */
/* ------------------------------------------------------------------ */

function renderList(question, papers) {
  const lines = [`【论文搜索】${question}`]
  if (papers.length === 0) {
    lines.push('没有搜到匹配论文。可以换英文关键词、作者名或 DOI。')
    return lines.join('\n')
  }
  papers.forEach((paper, index) => {
    const facts = [
      paper.year,
      paper.venue,
      paper.citations ? `引用 ${paper.citations}` : '',
    ]
      .filter(Boolean)
      .join(' · ')
    lines.push(`${index + 1}. ${paper.title}`)
    if (facts) lines.push(`   ${facts}`)
    if (paper.authors.length) lines.push(`   作者：${paper.authors.join(', ')}`)
    if (paper.doi) lines.push(`   DOI: ${paper.doi}`)
    if (paper.oaUrl) lines.push(`   开放获取: ${paper.oaUrl}`)
    if (paper.abstract) lines.push(`   摘要：${shorten(paper.abstract, 420)}`)
  })
  lines.push('')
  lines.push('注：只返回公开元数据/摘要和开放获取链接；付费论文不绕过出版商。')
  return lines.join('\n')
}

async function renderPaper(label, paper, options, runtime) {
  const sections = [renderList(label, [paper])]
  if (options?.full_text === false) return sections.join('\n')

  if (!paper.oaUrl) {
    sections.push('\n这篇没有开放获取 PDF 链接，只能提供上面的摘要/元数据。')
    return sections.join('\n')
  }

  try {
    const maxChars = charBudget(options?.max_chars)
    const cacheKey = `${paper.oaUrl}|${maxChars}`
    let extracted = extractedCache.get(cacheKey)
    if (!extracted) {
      const localPdf = await cachePdf(
        paper.oaUrl,
        runtime.cacheDir,
        Math.max(runtime.timeoutMs, PDF_TIMEOUT_FLOOR),
      )
      extracted = await runExtractor(
        localPdf,
        runtime.pythonBin,
        maxChars,
        EXTRACT_TIMEOUT,
      )
      extractedCache.set(cacheKey, extracted)
    }
    if (!extracted.text) {
      sections.push(
        `\n已下载开放获取 PDF（${extracted.pages} 页），但没有抽取到可用文字（可能是扫描版）。`,
      )
    } else {
      sections.push(
        `\n正文摘录（来自开放获取 PDF，共 ${extracted.pages} 页，全文 ${extracted.chars} 字符；已截取前 ${extracted.text.length} 字符）：`,
      )
      sections.push(extracted.text)
    }
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause)
    sections.push(`\n开放获取 PDF 下载/解析失败：${reason}`)
  }
  return sections.join('\n')
}

/* ------------------------------------------------------------------ */
/* tool definitions                                                    */
/* ------------------------------------------------------------------ */

const OUTPUT_SPEC = {
  schema: {
    type: 'object',
    properties: { text: { type: 'string' } },
    required: ['text'],
    additionalProperties: false,
  },
  render: (_args, value) => [{ type: 'text', text: value.text }],
}

function makeSearchTool() {
  return {
    name: SEARCH_TOOL,
    description:
      'Search academic papers by title, keyword, author or topic. Uses OpenAlex (broad coverage) with arXiv fallback. Returns titles, authors, year, venue, citation count, DOI, open-access PDF links and abstracts. Use this when the user asks for papers/literature/DOI/arXiv, instead of a generic web search. It cannot access paywalled full text.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query: title, keywords, author, or topic.',
        },
        limit: {
          type: 'integer',
          description: 'Number of papers (default 5, max 10).',
        },
        year_from: {
          type: 'integer',
          description: 'Optional minimum publication year.',
        },
        open_access: {
          type: 'boolean',
          description: 'Only return open-access papers when true.',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    output: OUTPUT_SPEC,
    async execute(args) {
      const question = oneLine(args.query)
      if (!question) throw new Error('paper_search: query 不能为空')
      const limit = Math.min(Math.max(Number(args.limit) || 5, 1), 10)
      const filters = {
        yearFrom: Number.isInteger(args.year_from) ? args.year_from : 0,
        openAccess: args.open_access === true,
      }

      let found = []
      try {
        found = await findOnOpenAlex(question, limit, filters, REQUEST_TIMEOUT)
      } catch {
        /* OpenAlex unavailable: fall through to arXiv */
      }
      if (found.length === 0) {
        try {
          found = await findOnArxiv(question, limit, REQUEST_TIMEOUT)
        } catch {
          /* leave empty; renderList reports no matches */
        }
      }
      return { text: renderList(question, found) }
    },
  }
}

function makeReadTool(runtime) {
  return {
    name: READ_TOOL,
    description:
      'Read one paper by DOI, OpenAlex ID, or arXiv ID/URL. Returns metadata and abstract, then (by default) downloads the open-access PDF and extracts the first part of the body text. Paywalled papers return metadata/abstract only; it does not bypass paywalls.',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'DOI (10.xxxx/...), OpenAlex ID (W...), or arXiv ID/URL.',
        },
        full_text: {
          type: 'boolean',
          description:
            'Download the open-access PDF and extract the first part of the body text. Default true; paywalled papers still return only metadata/abstract.',
        },
        max_chars: {
          type: 'integer',
          description: 'Max extracted characters (default 7000, max 12000).',
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
    output: OUTPUT_SPEC,
    async execute(args) {
      const raw = oneLine(args.id)
      if (!raw) throw new Error('paper_read: id 不能为空')

      const looksLikeArxivId =
        /arxiv/i.test(raw) || /^\d{4}\.\d{4,5}(v\d+)?$/.test(raw)
      if (looksLikeArxivId) {
        const arxivId = raw
          .replace(/^arxiv:\s*/i, '')
          .replace(/^https?:\/\/arxiv\.org\/(abs|pdf)\//i, '')
        const paper = await fetchArxivById(arxivId, REQUEST_TIMEOUT)
        if (!paper) return { text: `没有找到 arXiv:${arxivId}` }
        return {
          text: await renderPaper(arxivId, paper, args, runtime),
        }
      }

      const work = await fetchOpenAlexWork(raw, REQUEST_TIMEOUT)
      return {
        text: await renderPaper(raw, asPaper(work), args, runtime),
      }
    },
  }
}

/* ------------------------------------------------------------------ */
/* registration                                                        */
/* ------------------------------------------------------------------ */

export function apply(ctx, config = {}) {
  const tools = ctx.get('tools')
  const pythonBin = String(
    config.pythonBin ?? process.env.QQBOT_PYTHON ?? 'python3',
  )
  const cacheDir = String(
    config.cacheDir ?? join(process.cwd(), 'downloads', 'papers'),
  )
  const maxFullChars = charBudget(config.maxFullChars)

  if (!tools?.register) {
    ctx.logger?.warn(`${LOG_TAG} tools 服务不可用，工具未注册`)
    return
  }

  // maxFullChars is accepted as configuration for compatibility; per-read
  // sizing is governed by args.max_chars (default 7000, clamped 1000..12000).
  void maxFullChars

  const runtime = { cacheDir, pythonBin, timeoutMs: REQUEST_TIMEOUT }
  for (const tool of [makeSearchTool(), makeReadTool(runtime)]) {
    tools.register(tool)
  }
  console.log(`${LOG_TAG} ${SEARCH_TOOL} / ${READ_TOOL} 已注册`)
  ctx.logger?.info(`${LOG_TAG} ${SEARCH_TOOL} / ${READ_TOOL} 已注册`)
}
