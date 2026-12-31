/**
 * pro/remote — 移动应用（安卓）远程控制桥接：本地 HTTP/JSON API，供未来安卓 App 配对与调用。
 * 安全设计：默认仅监听 127.0.0.1；配对码 6 位 10 分钟有效；设备令牌随机生成；Bearer 鉴权 + 限流 + 审计；
 * shell / 写文件为显式 opt-in 开关，默认关闭。
 */
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual, randomInt } from 'node:crypto';

const MAX_BODY = 1024 * 1024;
const DEFAULT_LIMIT = 120;

export function newToken() { return `dq_${randomBytes(24).toString('hex')}`; }
export function newPairCode() { return String(randomInt(0, 1000000)).padStart(6, '0'); }
export function sameSecret(a, b) {
  const x = Buffer.from(String(a ?? ''), 'utf8');
  const y = Buffer.from(String(b ?? ''), 'utf8');
  if (x.length === 0 || x.length !== y.length) return false;
  try { return timingSafeEqual(x, y); } catch { return false; }
}
export function bearerFromHeader(header) {
  const m = /^Bearer\s+(.+)$/i.exec(String(header ?? '').trim());
  return m ? m[1].trim() : '';
}
export function clientIp(req) {
  return String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
}

/**
 * 启动 HTTP 桥。
 * options: { config:{host,port,allowShell,allowWrite,token}, state, persist, logger, handleCommand, audit, version }
 */
export function createRemoteBridge(options = {}) {
  const cfg = options.config ?? {};
  const logger = options.logger ?? console;
  const state = options.state ?? {};
  const persist = typeof options.persist === 'function' ? options.persist : () => {};
  const audit = typeof options.audit === 'function' ? options.audit : () => {};
  const host = String(cfg.host ?? '127.0.0.1').trim() || '127.0.0.1';
  const rawPort = Number(cfg.port ?? 18790);
  const port = Number.isFinite(rawPort) ? Math.max(0, Math.min(65535, Math.trunc(rawPort))) : 18790;
  if (!Array.isArray(state.devices)) state.devices = [];
  const hits = new Map();
  let server = null;
  let listening = false;
  let listenError = '';
  let boundPort = port;

  function limitOk(ip) {
    const now = Date.now();
    const cur = hits.get(ip) ?? { n: 0, t: now };
    if (now - cur.t > 60000) { cur.n = 0; cur.t = now; }
    cur.n += 1;
    hits.set(ip, cur);
    if (hits.size > 2000) for (const [k, v] of hits) if (now - v.t > 60000) hits.delete(k);
    return cur.n <= DEFAULT_LIMIT;
  }
  function authorized(req) {
    const token = bearerFromHeader(req.headers.authorization);
    if (!token) return null;
    const staticToken = String(cfg.token ?? '').trim();
    if (staticToken && sameSecret(token, staticToken)) return { deviceId: 'config-token', deviceName: 'config-token' };
    const dev = state.devices.find((d) => d && d.token && sameSecret(token, d.token));
    return dev ? { deviceId: dev.id, deviceName: dev.name } : null;
  }
  function sendJson(res, code, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(code, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(body),
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization,content-type',
      'access-control-allow-methods': 'GET,POST,OPTIONS'
    });
    res.end(body);
  }
  async function readJson(req) {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      total += chunk.length;
      if (total > MAX_BODY) throw new Error('body too large');
      chunks.push(chunk);
    }
    if (!total) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Error('invalid json'); }
  }
  async function onRequest(req, res) {
    const ip = clientIp(req);
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' }); res.end(); return; }
    if (!limitOk(ip)) { sendJson(res, 429, { ok: false, error: 'rate_limited' }); return; }
    const url = new URL(req.url || '/', 'http://localhost');
    const path = url.pathname;
    try {
      if (path === '/api/health' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, name: 'dsh-qqbot-ultra remote bridge', version: options.version || '', pairRequired: true });
        return;
      }
      if (path === '/api/pair' && req.method === 'POST') {
        const body = await readJson(req);
        const pc = state.pair || {};
        if (!pc.code || !pc.expiresAt || Date.now() > pc.expiresAt) { sendJson(res, 401, { ok: false, error: 'pair_code_expired' }); return; }
        if (!sameSecret(String(body.code ?? '').trim(), pc.code)) { sendJson(res, 401, { ok: false, error: 'pair_code_invalid' }); return; }
        const device = {
          id: `dev_${randomBytes(6).toString('hex')}`,
          name: String(body.deviceName ?? 'Android 设备').trim().slice(0, 60) || 'Android 设备',
          token: newToken(),
          createdAt: Date.now(),
          lastSeenAt: Date.now(),
          lastIp: ip
        };
        state.devices.push(device);
        if (state.devices.length > 50) state.devices = state.devices.slice(-50);
        state.pair = null;
        persist();
        audit('remote.pair', { deviceId: device.id, name: device.name, ip });
        sendJson(res, 200, { ok: true, deviceId: device.id, token: device.token, name: device.name, capabilities: capabilities() });
        return;
      }
      const dev = authorized(req);
      if (!dev) { sendJson(res, 401, { ok: false, error: 'unauthorized' }); return; }
      const rec = state.devices.find((d) => d.id === dev.deviceId);
      if (rec) { rec.lastSeenAt = Date.now(); rec.lastIp = ip; persist(); }
      if (path === '/api/device' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, device: dev, capabilities: capabilities(), info: safeStatus() });
        return;
      }
      if (path === '/api/commands/history' && req.method === 'GET') {
        const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit') || 30) || 30));
        sendJson(res, 200, { ok: true, commands: (state.remoteHistory ?? []).slice(-limit).reverse() });
        return;
      }
      if (path === '/api/command' && req.method === 'POST') {
        const body = await readJson(req);
        const command = String(body.command ?? '').trim();
        const args = body.args && typeof body.args === 'object' ? body.args : {};
        const result = await options.handleCommand?.({ command, args, device: dev, ip, cfg, capabilities: capabilities() });
        const safe = result && typeof result === 'object' ? result : { ok: false, error: 'no_handler' };
        const entry = { at: new Date().toISOString(), deviceId: dev.deviceId, deviceName: dev.deviceName, command, ok: Boolean(safe.ok), ip };
        state.remoteHistory = [...(state.remoteHistory ?? []), entry].slice(-200);
        persist();
        audit('remote.command', entry);
        sendJson(res, safe.status === 'forbidden' ? 403 : (safe.ok ? 200 : 400), safe);
        return;
      }
      sendJson(res, 404, { ok: false, error: 'not_found' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 400, { ok: false, error: msg === 'invalid json' || msg === 'body too large' ? msg : 'bad_request' });
    }
  }
  function capabilities() {
    return ['ping', 'status', 'features', 'list_files', 'read_file', ...(cfg.allowWrite === true ? ['write_file'] : []), ...(cfg.allowShell === true ? ['run_shell'] : []), 'qq_send', 'audit_list'];
  }
  function safeStatus() {
    return typeof options.status === 'function' ? options.status() : { version: options.version || '' };
  }
  function start() {
    if (listening || server) return getStatus();
    try {
      server = createServer((req, res) => { void onRequest(req, res).catch((err) => { logger.warn?.(`[qqbot-pro] remote request error: ${err instanceof Error ? err.message : err}`); try { sendJson(res, 500, { ok: false, error: 'internal' }); } catch { /* ignore */ } }); });
      server.unref?.();
      server.on('error', (err) => {
        listenError = err instanceof Error ? err.message : String(err);
        listening = false;
        logger.warn?.(`[qqbot-pro] 远程控制桥监听失败 ${host}:${boundPort}: ${listenError}`);
      });
      server.listen(boundPort, host, () => {
        listening = true;
        const addr = server.address();
        if (addr && typeof addr === 'object') boundPort = addr.port;
        logger.info?.(`[qqbot-pro] 远程控制桥已启动 http://${host}:${boundPort}（默认仅本机；安卓 App 访问请在设置页改为 0.0.0.0）`);
      });
    } catch (err) {
      listenError = err instanceof Error ? err.message : String(err);
      logger.warn?.(`[qqbot-pro] 远程控制桥启动失败: ${listenError}`);
    }
    return getStatus();
  }
  function getStatus() {
    return { enabled: true, listening, host, port: boundPort, configuredPort: port, error: listenError, devices: state.devices?.length ?? 0, capabilities: capabilities() };
  }
  function close() {
    return new Promise((resolve) => {
      if (!server) { listening = false; resolve(); return; }
      const s = server; server = null; listening = false;
      try { s.close(() => resolve()); } catch { resolve(); }
      try { s.closeAllConnections?.(); } catch { /* ignore */ }
    });
  }
  return { start, close, getStatus, capabilities };
}

/** 校验远程命令是否允许（纯函数，便于单测） */
export function commandPolicy(cfg = {}) {
  const base = new Set(['ping', 'status', 'features', 'list_files', 'read_file', 'qq_send', 'audit_list']);
  if (cfg.allowWrite === true) base.add('write_file');
  if (cfg.allowShell === true) base.add('run_shell');
  return base;
}
