/**
 * Paper extras module (clean-room implementation).
 *
 * Academic search/read tools backed by OpenAlex metadata and arXiv's Atom API.
 * Open-access PDFs are downloaded to a local cache and their leading text is
 * extracted by pdf_extract.py (PyMuPDF). Paywalled works only expose metadata
 * and abstracts; nothing here attempts to bypass publisher restrictions.
 */
import { execFile as runProcess } from '../../process/child-processes.js'
import { promises as fsOps } from 'node:fs'
import { createHash as digestOf } from 'node:crypto'
import nodePath from 'node:path'
import { fileURLToPath as moduleFileUrl } from 'node:url'

export const name = 'qqbot-paper-tool'
export const inject = ['tools']

const HERE = nodePath.dirname(moduleFileUrl(import.meta.url))
const AGENT_HEADER = 'dsh-qqbot-paper-tool/0.1 (mailto:qqbot@example.com)'
const TUNING = {
  requestTimeoutMs: 20000,
  pdfTimeoutFloorMs: 60000,
  extractTimeoutMs: 30000,
  defaultChars: 7000,
  minChars: 1000,
  maxChars: 12000,
  minPdfBytes: 1024,
  maxPdfBytes: 30 * 1024 * 1024,
  maxProcessBuffer: 4 * 1024 * 1024,
  stderrExcerpt: 300,
}
const ENDPOINTS = {
  openalexWorks: 'https://api.openalex.org/works',
  arxivApi: 'https://export.arxiv.org/api/query',
}
const ACCEPT = {
  json: 'application/json',
  atom: 'application/atom+xml,text/xml,*/*',
  pdf: 'application/pdf,*/*',
}
const EMPTY_HINT = '没有搜到匹配论文。可以换英文关键词、作者名或 DOI。'
const ACCESS_NOTE = '注：只返回公开元数据/摘要和开放获取链接；付费论文不绕过出版商。'

/** URL of a cached PDF -> extracted text record (bounded by key set size in practice). */
const documentCache = new Map()

/* ---------------------------- text utilities ---------------------------- */

const collapse = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()
const clampNumber = (n, lo, hi) => Math.min(Math.max(n, lo), hi)
const clipText = (value, cap) => collapse(value).length > cap ? collapse(value).slice(0, cap) + '…' : collapse(value)
const clampChars = (value) => clampNumber(Number(value) || TUNING.defaultChars, TUNING.minChars, TUNING.maxChars)

/* ----------------------------- HTTP access ------------------------------ */

async function requestUrl(url, accept, timeoutMs) {
  const options = { headers: { 'user-agent': AGENT_HEADER, accept }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) }
  const reply = await fetch(url, options)
  if (!reply.ok) throw new Error(`HTTP ${reply.status} ${url}`)
  return reply
}

async function fetchJson(url, timeoutMs) {
  return (await requestUrl(url, ACCEPT.json, timeoutMs)).json()
}

async function fetchAtomXml(url, timeoutMs) {
  return (await requestUrl(url, ACCEPT.atom, timeoutMs)).text()
}

async function fetchPdfBuffer(url, timeoutMs) {
  const reply = await requestUrl(url, ACCEPT.pdf, timeoutMs)
  return Buffer.from(await reply.arrayBuffer())
}

/* --------------------------- record shaping ----------------------------- */

function rebuildAbstract(work) {
  const inverted = work?.abstract_inverted_index
  if (!inverted || typeof inverted !== 'object') return ''
  const tokens = []
  for (const [word, slots] of Object.entries(inverted)) {
    if (!Array.isArray(slots)) continue
    slots.forEach((slot) => Number.isInteger(slot) && tokens.push([slot, word]))
  }
  tokens.sort((left, right) => left[0] - right[0])
  return collapse(tokens.map((pair) => pair[1]).join(' '))
}

function listAuthors(work) {
  const everyone = (work?.authorships ?? []).map((entry) => entry?.author?.display_name)
  return everyone.filter(Boolean).slice(0, 6)
}

function toPaper(work) {
  const sourceName = work?.primary_location?.source?.display_name || ''
  const pdfCandidate = work?.open_access?.oa_url || work?.best_oa_location?.pdf_url || ''
  return {
    id: String(work?.id ?? ''), title: collapse(work?.display_name || work?.title || '(无标题)'),
    year: work?.publication_year ?? null, doi: String(work?.doi ?? '').replace(/^https?:\/\/doi\.org\//i, ''),
    authors: listAuthors(work), venue: collapse(sourceName), citations: Number(work?.cited_by_count ?? 0),
    oaUrl: collapse(pdfCandidate), abstract: rebuildAbstract(work),
  }
}

/** Convert arXiv Atom XML into the same paper record shape. */
function arxivEntries(xml) {
  const records = []
  const entryBlocks = xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)
  for (const hit of entryBlocks) {
    const body = hit[1]
    const pick = (tag) => {
      const found = body.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'))
      return found ? collapse(found[1].replace(/<[^>]+>/g, ' ')) : ''
    }
    const entryId = pick('id')
    const issued = pick('published')
    const people = []
    for (const person of body.matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/g)) {
      if (people.length < 6) people.push(collapse(person[1]))
    }
    const pdfLink = `${entryId.replace(/^http:/, 'https:').replace('/abs/', '/pdf/')}.pdf`
    records.push({ id: entryId, title: pick('title'), year: issued ? issued.slice(0, 4) : null,
      authors: people, venue: 'arXiv', citations: 0, oaUrl: pdfLink, abstract: pick('summary') })
  }
  return records
}

/* ------------------------------ queries --------------------------------- */

async function queryOpenAlex(term, limit, filters, timeoutMs) {
  const params = new URLSearchParams({ search: term, 'per-page': String(limit) })
  const clauses = []
  if (filters.yearFrom) clauses.push(`from_publication_date:${filters.yearFrom}-01-01`)
  if (filters.openAccess) clauses.push('is_oa:true')
  if (clauses.length > 0) params.set('filter', clauses.join(','))
  const payload = await fetchJson(`${ENDPOINTS.openalexWorks}?${params}`, timeoutMs)
  return (payload.results ?? []).map(toPaper)
}

async function queryArxiv(term, limit, timeoutMs) {
  const url = `${ENDPOINTS.arxivApi}?search_query=all:${encodeURIComponent(term)}&max_results=${limit}`
  return arxivEntries(await fetchAtomXml(url, timeoutMs))
}

async function lookupArxivId(arxivId, timeoutMs) {
  const url = `${ENDPOINTS.arxivApi}?id_list=${encodeURIComponent(arxivId)}&max_results=1`
  const found = arxivEntries(await fetchAtomXml(url, timeoutMs))
  return found[0]
}

async function lookupOpenAlex(rawId, timeoutMs) {
  if (/^W\d+$/i.test(rawId)) {
    return fetchJson(`${ENDPOINTS.openalexWorks}/${encodeURIComponent(rawId)}`, timeoutMs)
  }
  const doi = rawId
    .replace(/^https?:\/\/doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
  return fetchJson(`${ENDPOINTS.openalexWorks}/https://doi.org/${encodeURIComponent(doi)}`, timeoutMs)
}

/* ------------------------- PDF cache + helper --------------------------- */

function pdfCacheFile(buffer, folder) {
  const fingerprint = digestOf('sha1').update(buffer).digest('hex').slice(0, 16)
  return nodePath.join(folder, `${fingerprint}.pdf`)
}

async function storeOpenPdf(url, folder, timeoutMs) {
  const buffer = await fetchPdfBuffer(url, timeoutMs)
  const signature = buffer.subarray(0, 4).toString('ascii')
  if (buffer.length < TUNING.minPdfBytes || signature !== '%PDF') throw new Error('not a PDF response')
  if (buffer.length > TUNING.maxPdfBytes) {
    throw new Error(`PDF too large (${buffer.length} bytes)`)
  }
  await fsOps.mkdir(folder, { recursive: true })
  const target = pdfCacheFile(buffer, folder)
  await fsOps.writeFile(target, buffer)
  return target
}

function invokePython(binary, scriptPath, pdfPath, maxChars, timeoutMs) {
  return new Promise((done, fail) => {
    runProcess(
      binary,
      [scriptPath, pdfPath, String(maxChars)],
      { timeout: timeoutMs, maxBuffer: TUNING.maxProcessBuffer },
      (err, stdout, stderr) => {
        if (err) {
          const excerpt = stderr ? ` | ${String(stderr).slice(0, TUNING.stderrExcerpt)}` : ''
          fail(new Error(`${err.message}${excerpt}`))
        } else {
          done(String(stdout))
        }
      },
    )
  })
}

async function readPdfViaHelper(pdfPath, binary, maxChars, timeoutMs) {
  // v0.52.1：改用内置 pdfjs-dist 提取 PDF 文本，不再依赖 Python / PyMuPDF
  const { readFile } = await import('node:fs/promises')
  const { extractPdfText } = await import('../../shared/doc-text.js')
  const buf = await readFile(pdfPath)
  const parsed = await extractPdfText(buf, { maxChars })
  return { pages: Number(parsed.pages) || 0, chars: Number(parsed.chars) || 0, text: String(parsed.text || '').trim() }
}

/* ------------------------------ rendering ------------------------------- */

function paperBlock(paper, position) {
  const row = [`${position}. ${paper.title}`]
  const metaBits = []
  if (paper.year) metaBits.push(String(paper.year))
  if (paper.venue) metaBits.push(paper.venue)
  if (paper.citations) metaBits.push(`引用 ${paper.citations}`)
  const metaLine = metaBits.join(' · ')
  if (metaLine) row.push(`   ${metaLine}`)
  if (paper.authors.length > 0) row.push(`   作者：${paper.authors.join(', ')}`)
  if (paper.doi) row.push(`   DOI: ${paper.doi}`)
  if (paper.oaUrl) row.push(`   开放获取: ${paper.oaUrl}`)
  if (paper.abstract) row.push(`   摘要：${clipText(paper.abstract, 420)}`)
  return row
}

function renderCatalog(term, papers) {
  const lines = [`【论文搜索】${term}`]
  if (papers.length === 0) {
    lines.push(EMPTY_HINT)
    return lines.join('\n')
  }
  papers.forEach((paper, index) => lines.push(...paperBlock(paper, index + 1)))
  lines.push('', ACCESS_NOTE)
  return lines.join('\n')
}

async function renderFullAnswer(label, paper, args, runtime) {
  const chunks = [renderCatalog(label, [paper])]
  if (args?.full_text === false) return chunks.join('\n')
  if (!paper.oaUrl) {
    return `${chunks.join('\n')}\n\n这篇没有开放获取 PDF 链接，只能提供上面的摘要/元数据。`
  }
  try {
    const budget = clampChars(args?.max_chars)
    const memoKey = `${paper.oaUrl}|${budget}`
    let excerpt = documentCache.get(memoKey)
    if (!excerpt) {
      const pdfTimeout = Math.max(runtime.timeoutMs, TUNING.pdfTimeoutFloorMs)
      const savedPdf = await storeOpenPdf(paper.oaUrl, runtime.cacheDir, pdfTimeout)
      excerpt = await readPdfViaHelper(savedPdf, runtime.pythonBin, budget, TUNING.extractTimeoutMs)
      documentCache.set(memoKey, excerpt)
    }
    const nothingExtracted = excerpt.text.length === 0
    const body = nothingExtracted
      ? `\n已下载开放获取 PDF（${excerpt.pages} 页），但没有抽取到可用文字（可能是扫描版）。`
      : `\n正文摘录（来自开放获取 PDF，共 ${excerpt.pages} 页，全文 ${excerpt.chars} 字符；已截取前 ${excerpt.text.length} 字符）：\n${excerpt.text}`
    chunks.push(body)
  } catch (problem) {
    const detail = problem instanceof Error ? problem.message : String(problem)
    chunks.push(`\n开放获取 PDF 下载/解析失败：${detail}`)
  }
  return chunks.join('\n')
}

/* ----------------------------- tool specs ------------------------------- */

/** Build one JSON-Schema property descriptor from its type and prose. */
const field = (type, description) => ({ type, description })

function catalog(properties, required) {
  return { type: 'object', properties, required: [required], additionalProperties: false }
}

const OUTPUT_SPEC = {
  schema: catalog({ text: field('string') }, 'text'),
  render: (_args, value) => [{ type: 'text', text: value.text }],
}

const SEARCH_FIELDS = {
  query: field('string', 'Search query: title, keywords, author, or topic.'),
  limit: field('integer', 'Number of papers (default 5, max 10).'),
  year_from: field('integer', 'Optional minimum publication year.'),
  open_access: field('boolean', 'Only return open-access papers when true.'),
}

const READ_FIELDS = {
  id: field('string', 'DOI (10.xxxx/...), OpenAlex ID (W...), or arXiv ID/URL.'),
  full_text: field(
    'boolean',
    'Download the open-access PDF and extract the first part of the body text. Default true; paywalled papers still return only metadata/abstract.',
  ),
  max_chars: field('integer', 'Max extracted characters (default 7000, max 12000).'),
}

function buildSearchTool() {
  return {
    name: 'paper_search',
    description:
      'Search academic papers by title, keyword, author or topic. Uses OpenAlex (broad coverage) with arXiv fallback. Returns titles, authors, year, venue, citation count, DOI, open-access PDF links and abstracts. Use this when the user asks for papers/literature/DOI/arXiv, instead of a generic web search. It cannot access paywalled full text.',
    parameters: catalog(SEARCH_FIELDS, 'query'),
    output: OUTPUT_SPEC,
    execute: async (args) => {
      const term = collapse(args.query)
      if (!term) throw new Error('paper_search: query 不能为空')
      const limit = clampNumber(Number(args.limit) || 5, 1, 10)
      const filters = { yearFrom: Number.isInteger(args.year_from) ? args.year_from : 0, openAccess: args.open_access === true }
      const attempt = async (work) => {
        try { const list = await work(); return Array.isArray(list) ? list : [] } catch { return [] }
      }
      let found = await attempt(() => queryOpenAlex(term, limit, filters, TUNING.requestTimeoutMs))
      if (found.length === 0) found = await attempt(() => queryArxiv(term, limit, TUNING.requestTimeoutMs))
      return { text: renderCatalog(term, found) }
    },
  }
}

function buildReadTool(runtime) {
  return {
    name: 'paper_read',
    description:
      'Read one paper by DOI, OpenAlex ID, or arXiv ID/URL. Returns metadata and abstract, then (by default) downloads the open-access PDF and extracts the first part of the body text. Paywalled papers return metadata/abstract only; it does not bypass paywalls.',
    parameters: catalog(READ_FIELDS, 'id'),
    output: OUTPUT_SPEC,
    execute: async (args) => {
      const raw = collapse(args.id)
      if (!raw) throw new Error('paper_read: id 不能为空')
      const arxivLike = /arxiv/i.test(raw) || /^\d{4}\.\d{4,5}(v\d+)?$/.test(raw)
      if (arxivLike) {
        const arxivId = raw.replace(/^arxiv:\s*/i, '').replace(/^https?:\/\/arxiv\.org\/(abs|pdf)\//i, '')
        const paper = await lookupArxivId(arxivId, TUNING.requestTimeoutMs)
        if (!paper) return { text: `没有找到 arXiv:${arxivId}` }
        return { text: await renderFullAnswer(arxivId, paper, args, runtime) }
      }
      const work = await lookupOpenAlex(raw, TUNING.requestTimeoutMs)
      return { text: await renderFullAnswer(raw, toPaper(work), args, runtime) }
    },
  }
}

/* ----------------------------- registration ----------------------------- */

export function apply(ctx, cfg = {}) {
  const registry = ctx.get('tools')
  const runtime = {
    pythonBin: String(cfg.pythonBin ?? process.env.QQBOT_PYTHON ?? 'python3'),
    cacheDir: String(cfg.cacheDir ?? nodePath.join(process.cwd(), 'downloads', 'papers')),
    timeoutMs: TUNING.requestTimeoutMs,
  }
  const fullCharCap = clampChars(cfg.maxFullChars)
  if (typeof registry?.register !== 'function') return ctx.logger?.warn('[qqbot-paper-tool] tools 服务不可用，工具未注册')
  // Accepted for configuration compatibility; per-call sizing still follows
  // args.max_chars (default 7000, clamped to 1000..12000).
  void fullCharCap
  for (const tool of [buildSearchTool(), buildReadTool(runtime)]) registry.register(tool)
  const notice = '[qqbot-paper-tool] paper_search / paper_read 已注册'
  console.log(notice)
  ctx.logger?.info(notice)
}
