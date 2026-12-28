/** 读取网页正文：抓取 HTML → 去脚本/样式/标签 → 提取标题与正文（纯 Node，无第三方依赖）。 */

function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => { try { return String.fromCodePoint(Number(n)); } catch { return ''; } })
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch { return ''; } });
}

function metaContent(html, names) {
  for (const name of names) {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, 'i');
    const tag = re.exec(html)?.[0] ?? '';
    const content = /content=["']([^"']*)["']/i.exec(tag)?.[1];
    if (content) return decodeEntities(content);
  }
  return '';
}

export function htmlToReadable(html, fallbackTitle = '') {
  const raw = String(html ?? '');
  const title = decodeEntities((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] ?? '').replace(/\s+/g, ' ').trim())
    || metaContent(raw, ['og:title', 'twitter:title']) || fallbackTitle || '未命名网页';
  const description = metaContent(raw, ['description', 'og:description', 'twitter:description']);
  let body = raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|canvas|template|iframe|nav|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/article|\/section|\/blockquote)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  body = decodeEntities(body)
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
  return { title, description, text: body, chars: body.length };
}

export async function fetchReadable(url, options = {}) {
  const rawUrl = String(url ?? '').trim();
  let parsed;
  try { parsed = new URL(rawUrl); } catch { throw new Error('网址格式不正确：' + rawUrl); }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('只支持 http/https 网页');
  const timeoutMs = Math.max(3000, Number(options.timeoutMs ?? 20000));
  const maxChars = Math.max(500, Number(options.maxChars ?? 20000));
  const resp = await fetch(parsed.toString(), {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'user-agent': options.userAgent || 'Mozilla/5.0 (compatible; dsh-qqbot-ultra/0.18; +https://github.com/xbydx/dsh-qqbot-ultra)',
      accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
    },
  });
  if (!resp.ok) throw new Error(`网页请求失败 HTTP ${resp.status}`);
  const ct = String(resp.headers.get('content-type') ?? '').toLowerCase();
  const raw = await resp.text();
  if (ct.includes('application/pdf')) {
    return { url: parsed.toString(), title: parsed.pathname.split('/').pop() || 'PDF 文档', description: '', text: `[PDF 文件，请下载到本地后用知识库/办公工具箱处理] ${parsed.toString()}`, chars: raw.length, contentType: ct };
  }
  const r = ct.includes('text/plain') ? { title: parsed.hostname, description: '', text: raw, chars: raw.length } : htmlToReadable(raw, parsed.hostname);
  const clipped = r.text.slice(0, maxChars);
  return { url: parsed.toString(), title: r.title, description: r.description, text: clipped, chars: r.text.length, truncated: r.text.length > clipped.length, contentType: ct };
}
