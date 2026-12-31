/**
 * 临时文件分享站：本地 HTTP 服务，只暴露通过分享令牌明确创建的文件链接。
 * 支持过期时间、最大下载次数与下载计数；默认只监听 127.0.0.1，监听 0.0.0.0 时可返回局域网访问地址。
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { basename } from 'node:path';

export function localIPv4List() {
  const out = [];
  try {
    for (const list of Object.values(networkInterfaces())) {
      for (const ni of list || []) {
        if (ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
      }
    }
  } catch { /* ignore */ }
  return [...new Set(out)];
}

export function shareHosts(host) {
  const raw = String(host || '127.0.0.1').trim();
  if (raw === '0.0.0.0' || raw === '::') return ['127.0.0.1', ...localIPv4List()];
  return [raw];
}

export function shareUrl(host, port, token, name = '') {
  const h = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  const tail = name ? `/${encodeURIComponent(basename(String(name)))}` : '';
  return `http://${h}:${port}/s/${encodeURIComponent(token)}${tail}`;
}

function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

/**
 * resolve(token) 返回：
 *   { ok:true, filePath, filename, title, size } 或 { ok:false, status, error }
 * 下载计数由调用方在 resolve 中原子更新（HEAD 请求通过 { headOnly:true } 避免计数）。
 */
export function createShareServer({ host = '127.0.0.1', port = 18791, resolve, logger } = {}) {
  let server = null;
  let listening = false;
  let boundPort = port;
  let lastError = '';
  const create = () => createServer((req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (url.pathname === '/health') return sendJson(res, 200, { ok: true, name: 'dsh-qqbot-ultra file share', listening });
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
      const m = /^\/s\/([A-Za-z0-9_-]+)(?:\/|$)/.exec(url.pathname);
      if (!m) return sendJson(res, 404, { ok: false, error: 'not_found' });
      const token = m[1];
      const info = typeof resolve === 'function' ? resolve(token, { headOnly: req.method === 'HEAD' }) : null;
      if (!info?.ok) return sendJson(res, info?.status || 404, { ok: false, error: info?.error || 'not_found' });
      if (!existsSync(info.filePath) || !statSync(info.filePath).isFile()) return sendJson(res, 404, { ok: false, error: 'file_missing' });
      const st = statSync(info.filePath);
      const filename = info.filename || basename(info.filePath);
      const asciiName = filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
      const headers = {
        'Content-Type': 'application/octet-stream',
        'Content-Length': st.size,
        'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      };
      res.writeHead(200, headers);
      if (req.method === 'HEAD') return res.end();
      const stream = createReadStream(info.filePath);
      stream.on('error', () => { try { res.destroy(); } catch { /* ignore */ } });
      stream.pipe(res);
    } catch (err) {
      logger?.warn?.(`[qqbot-life] share server error: ${err instanceof Error ? err.message : String(err)}`);
      try { sendJson(res, 500, { ok: false, error: 'internal_error' }); } catch { /* ignore */ }
    }
  });

  async function start() {
    if (listening) return status();
    lastError = '';
    server = create();
    server.unref?.();
    await new Promise((resolvePromise) => {
      let settled = false;
      const done = (ok, err) => { if (settled) return; settled = true; if (!ok) { lastError = err?.message || String(err || 'listen_failed'); } resolvePromise(); };
      server.once('error', (err) => done(false, err));
      server.listen(port, host, () => {
        try { boundPort = server.address()?.port || port; } catch { boundPort = port; }
        listening = true;
        done(true);
      });
    });
    if (!listening) { try { server?.close?.(); } catch { /* ignore */ } server = null; }
    return status();
  }

  function status() {
    return { enabled: true, listening, host, port: boundPort, error: lastError, urls: listening ? shareHosts(host).map((h) => `http://${h}:${boundPort}`) : [] };
  }

  async function close() {
    if (!server) { listening = false; return; }
    const s = server;
    server = null;
    listening = false;
    await new Promise((resolvePromise) => { try { s.close(() => resolvePromise()); } catch { resolvePromise(); } setTimeout(resolvePromise, 300); });
  }

  return { start, close, status, get listening() { return listening; }, get port() { return boundPort; } };
}

export default { createShareServer, shareUrl, shareHosts, localIPv4List };
