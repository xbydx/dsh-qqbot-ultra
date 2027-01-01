/**
 * v0.52.0 邮箱接入（无第三方依赖的极简 IMAP/SMTP 客户端）。
 *
 * 支持主流邮箱：
 *  - QQ 邮箱（imap.qq.com:993 / smtp.qq.com:465，授权码登录）
 *  - 网易 163 邮箱（imap.163.com:993 / smtp.163.com:465，客户端授权码登录）
 *  - Outlook / Hotmail（outlook.office365.com:993 / smtp.office365.com:587 STARTTLS；支持 XOAUTH2 令牌或基本认证）
 *  - Gmail（imap.gmail.com:993 / smtp.gmail.com:465；应用专用密码或 XOAUTH2 令牌）
 *  - custom 自定义 IMAP/SMTP 主机
 *
 * 说明：微软/谷歌已逐步关闭「账号密码」基本认证；Outlook 与 Gmail 推荐填写 OAuth2 access token（auth=oauth2）。
 * 本模块只做标准协议收发，不保存第三方账号登录态，凭据保存于各机器人独立的配置中，数据目录按机器人隔离。
 */
import { connect as netConnect } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, extname } from 'node:path';

export const EMAIL_PROVIDERS = {
    qq: {
        id: 'qq', label: 'QQ 邮箱', imapHost: 'imap.qq.com', imapPort: 993, imapSecure: true,
        smtpHost: 'smtp.qq.com', smtpPort: 465, smtpSecure: true,
        authModes: ['password', 'oauth2'], hint: 'QQ 邮箱需使用「授权码」（设置 → 账户 → POP3/IMAP/SMTP 服务），不是 QQ 密码。',
    },
    '163': {
        id: '163', label: '网易 163 邮箱', imapHost: 'imap.163.com', imapPort: 993, imapSecure: true,
        smtpHost: 'smtp.163.com', smtpPort: 465, smtpSecure: true,
        authModes: ['password', 'oauth2'], hint: '163 邮箱需开启 IMAP/SMTP 并使用客户端授权码；登录后会自动发送 IMAP ID 命令。',
    },
    outlook: {
        id: 'outlook', label: 'Outlook / Hotmail', imapHost: 'outlook.office365.com', imapPort: 993, imapSecure: true,
        smtpHost: 'smtp.office365.com', smtpPort: 587, smtpSecure: false, smtpStartTls: true,
        authModes: ['oauth2', 'password'], hint: '微软已逐步关闭基本认证；推荐填写 OAuth2 access token（auth=oauth2），或使用仍支持应用密码的账号。',
    },
    gmail: {
        id: 'gmail', label: 'Gmail', imapHost: 'imap.gmail.com', imapPort: 993, imapSecure: true,
        smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpSecure: true,
        authModes: ['password', 'oauth2'], hint: 'Gmail 需开启两步验证后生成「应用专用密码」，或填写 OAuth2 access token。',
    },
    custom: {
        id: 'custom', label: '自定义 IMAP/SMTP', imapHost: '', imapPort: 993, imapSecure: true,
        smtpHost: '', smtpPort: 465, smtpSecure: true,
        authModes: ['password', 'oauth2'], hint: '自定义邮箱：请填写 IMAP/SMTP 主机与端口；行格式最后两列可写 host:port。',
    },
};

function str(v) { return String(v ?? '').trim(); }
function bool(v, def) {
    if (v === undefined || v === null || v === '') return def;
    if (typeof v === 'boolean') return v;
    const s = String(v).trim().toLowerCase();
    if (['1', 'true', 'yes', 'on', 'plain', 'insecure'].includes(s)) return true;
    if (['0', 'false', 'no', 'off', 'tls'].includes(s)) return false;
    return def;
}
function parseHostPort(raw, defaultHost, defaultPort, defaultSecure) {
    const s = str(raw);
    if (!s) return { host: defaultHost, port: defaultPort, secure: defaultSecure };
    const parts = s.split(':');
    const host = parts[0].trim() || defaultHost;
    const p = Number(parts[1]);
    const port = Number.isFinite(p) && p > 0 && p < 65536 ? Math.trunc(p) : defaultPort;
    let secure = defaultSecure;
    if (parts[2]) {
        const flag = parts[2].trim().toLowerCase();
        if (['plain', 'insecure', 'false', '0'].includes(flag)) secure = false;
        if (['tls', 'ssl', 'secure', 'true', '1'].includes(flag)) secure = true;
    }
    return { host, port, secure };
}

/**
 * 解析邮箱账号配置。支持 JSON 数组或逐行文本：
 *   provider|email|secret|备注名|认证方式|IMAP主机:端口|SMTP主机:端口
 * 也支持 3 列简写：provider|email|secret
 * 认证方式：password（默认，授权码/应用密码）或 oauth2（access token）。
 */
export function parseEmailAccounts(raw, defaults = {}) {
    const text = Array.isArray(raw) ? JSON.stringify(raw) : String(raw ?? '').trim();
    if (!text) return [];
    let list = null;
    if (text.startsWith('[')) {
        try { list = JSON.parse(text); } catch { list = null; }
    }
    if (!Array.isArray(list)) {
        list = [];
        for (const line of text.split(/\r?\n/)) {
            const s = line.trim();
            if (!s || s.startsWith('#')) continue;
            const cols = s.split('|').map((x) => x.trim());
            if (cols.length < 3) continue;
            list.push({
                provider: cols[0], email: cols[1], secret: cols[2],
                name: cols[3] || '', auth: cols[4] || 'password',
                imap: cols[5] || '', smtp: cols[6] || '',
                imapSecure: cols[7] || '', smtpSecure: cols[8] || '',
            });
        }
    }
    const out = [];
    const seen = new Set();
    for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const providerId = str(item.provider || 'qq').toLowerCase();
        const preset = EMAIL_PROVIDERS[providerId] || EMAIL_PROVIDERS.custom;
        const email = str(item.email).toLowerCase();
        const secret = str(item.secret ?? item.password ?? item.token ?? '');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
        if (!secret) continue;
        const authRaw = str(item.auth || item.authMode || 'password').toLowerCase();
        const auth = authRaw === 'oauth2' || authRaw === 'xoauth2' || authRaw === 'token' ? 'oauth2' : 'password';
        const imapHP = parseHostPort(item.imap || item.imapHost, preset.imapHost || '', preset.imapPort, preset.imapSecure);
        const smtpHP = parseHostPort(item.smtp || item.smtpHost, preset.smtpHost || '', preset.smtpPort, preset.smtpSecure);
        if (item.imapPort) imapHP.port = Math.max(1, Math.min(65535, Number(item.imapPort) || imapHP.port));
        if (item.smtpPort) smtpHP.port = Math.max(1, Math.min(65535, Number(item.smtpPort) || smtpHP.port));
        if (item.imapSecure !== undefined && item.imapSecure !== '') imapHP.secure = bool(item.imapSecure, imapHP.secure);
        if (item.smtpSecure !== undefined && item.smtpSecure !== '') smtpHP.secure = bool(item.smtpSecure, smtpHP.secure);
        if (!imapHP.host || !smtpHP.host) continue;
        const id = `${providerId}:${email}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({
            id, provider: providerId, providerLabel: preset.label,
            email, secret, auth,
            name: str(item.name || item.displayName || email.split('@')[0]).slice(0, 60),
            imapHost: imapHP.host, imapPort: imapHP.port, imapSecure: imapHP.secure,
            smtpHost: smtpHP.host, smtpPort: smtpHP.port, smtpSecure: smtpHP.secure,
            smtpStartTls: item.smtpStartTls !== undefined ? bool(item.smtpStartTls, true) : Boolean(preset.smtpStartTls),
            rejectUnauthorized: bool(item.rejectUnauthorized, true),
        });
    }
    return out;
}

export function accountSummary(acc) {
    return {
        id: acc.id, provider: acc.provider, providerLabel: acc.providerLabel,
        email: acc.email, name: acc.name, auth: acc.auth,
        imap: `${acc.imapHost}:${acc.imapPort}`, smtp: `${acc.smtpHost}:${acc.smtpPort}`,
        hasSecret: Boolean(acc.secret),
    };
}

function encodeXoauth2(email, token) {
    return Buffer.from(`user=${email}\x01auth=Bearer ${token}\x01\x01`, 'utf8').toString('base64');
}
function quoteImap(s) { return `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`; }
function imapDate(d) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}-${months[d.getMonth()]}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} +0000`;
}

/** 极简 IMAP 连接：LINE/LITERAL 响应收集、命令标签、登录与基础命令 */
export class ImapClient {
    constructor(account, options = {}) {
        this.acc = account;
        this.timeoutMs = Math.max(3000, Number(options.timeoutMs) || 20000);
        this.socket = null;
        this.buffer = Buffer.alloc(0);
        this.tagSeq = 0;
        this.waiters = [];
        this.closed = false;
        this.error = null;
        this.dataVersion = 0;
        this.greeting = '';
    }

    async connect() {
        const { imapHost: host, imapPort: port, imapSecure: secure, rejectUnauthorized } = this.acc;
        this.socket = await new Promise((resolvePromise, reject) => {
            const opts = { host, port, servername: host, rejectUnauthorized: rejectUnauthorized !== false };
            const sock = secure ? tlsConnect(opts, () => resolvePromise(sock)) : netConnect({ host, port }, () => resolvePromise(sock));
            sock.setTimeout(this.timeoutMs);
            sock.once('error', reject);
            sock.once('timeout', () => reject(new Error('IMAP 连接超时')));
        });
        this.socket.removeAllListeners('error');
        this.socket.on('data', (chunk) => {
            this.buffer = Buffer.concat([this.buffer, chunk]);
            this.dataVersion += 1;
            this._wake();
        });
        this.socket.on('error', (err) => { this.error = err; this.closed = true; this._wake(); });
        this.socket.on('close', () => { this.closed = true; this._wake(); });
        this.greeting = await this._readLine();
        if (!/^\* OK/i.test(this.greeting)) throw new Error(`IMAP 服务器拒绝连接：${this.greeting.slice(0, 160)}`);
        return this;
    }

    _wake() {
        for (const w of [...this.waiters]) {
            if (w.check()) { clearTimeout(w.timer); this.waiters.splice(this.waiters.indexOf(w), 1); w.resolve(); }
            else if (this.error) { clearTimeout(w.timer); this.waiters.splice(this.waiters.indexOf(w), 1); w.reject(this.error); }
            else if (this.closed) { clearTimeout(w.timer); this.waiters.splice(this.waiters.indexOf(w), 1); w.reject(new Error('IMAP 连接已关闭')); }
        }
    }
    _more() {
        const startVersion = this.dataVersion;
        return new Promise((resolvePromise, reject) => {
            const waiter = { check: () => this.dataVersion > startVersion || this.closed || Boolean(this.error), resolve: resolvePromise, reject };
            waiter.timer = setTimeout(() => { const i = this.waiters.indexOf(waiter); if (i >= 0) this.waiters.splice(i, 1); reject(new Error('IMAP 响应超时')); }, this.timeoutMs);
            this.waiters.push(waiter);
            this._wake();
        });
    }
    async _readLine() {
        while (true) {
            const idx = this.buffer.indexOf('\r\n');
            if (idx >= 0) {
                const line = this.buffer.slice(0, idx).toString('utf8');
                this.buffer = this.buffer.slice(idx + 2);
                return line;
            }
            if (this.error) throw this.error;
            if (this.closed) throw new Error('IMAP 连接已关闭');
            await this._more();
        }
    }

    _tryExtractResponse(tag) {
        const buf = this.buffer;
        const lines = [];
        const literals = [];
        let text = '';
        let offset = 0;
        let guard = 0;
        while (guard++ < 4000) {
            const idx = buf.indexOf('\r\n', offset);
            if (idx < 0) return null;
            const line = buf.slice(offset, idx).toString('utf8');
            const m = /\{(\d+)\}$/.exec(line);
            if (m) {
                const n = Number(m[1]);
                if (buf.length < idx + 2 + n) return null;
                const lit = buf.slice(idx + 2, idx + 2 + n).toString('utf8');
                literals.push(lit);
                lines.push(line);
                text += `${line}\r\n[LITERAL:${literals.length - 1}]\r\n`;
                offset = idx + 2 + n;
                continue;
            }
            lines.push(line);
            text += `${line}\r\n`;
            offset = idx + 2;
            if (line.startsWith(`${tag} `)) {
                this.buffer = buf.slice(offset);
                const status = line.split(/\s+/)[1] || '';
                return { ok: /^OK$/i.test(status), status, lines, text, literals };
            }
        }
        return null;
    }

    async command(cmd) {
        const tag = `A${String(++this.tagSeq).padStart(4, '0')}`;
        this.buffer = Buffer.alloc(0);
        await new Promise((resolvePromise, reject) => {
            this.socket.write(`${tag} ${cmd}\r\n`, 'utf8', (err) => err ? reject(err) : resolvePromise());
        });
        while (true) {
            const res = this._tryExtractResponse(tag);
            if (res) return res;
            // 部分服务器（XOAUTH2 失败时）返回 "+ " 续传提示：发送空行后继续读取
            const cont = this.buffer.indexOf('\r\n');
            if (cont >= 0 && this.buffer.slice(0, cont).toString('utf8').startsWith('+')) {
                this.buffer = this.buffer.slice(cont + 2);
                try { this.socket.write('\r\n'); } catch { /* ignore */ }
                continue;
            }
            if (this.error) throw this.error;
            if (this.closed) throw new Error('IMAP 连接已关闭');
            await this._more();
        }
    }

    async login() {
        if (this.acc.auth === 'oauth2') {
            const token = encodeXoauth2(this.acc.email, this.acc.secret);
            const res = await this.command(`AUTHENTICATE XOAUTH2 ${token}`);
            if (!res.ok) throw new Error(`IMAP OAuth2 登录失败：${res.text.split(/\r?\n/).filter(Boolean).slice(-1)[0] || '认证被拒绝'}`);
            return res;
        }
        const res = await this.command(`LOGIN ${quoteImap(this.acc.email)} ${quoteImap(this.acc.secret)}`);
        if (!res.ok) throw new Error(`IMAP 登录失败：${res.text.split(/\r?\n/).filter(Boolean).slice(-1)[0] || '账号或授权码不正确'}`);
        // 163 要求登录后发送 ID；失败不阻断
        try { await this.command('ID ("name" "dsh-qqbot-ultra" "version" "1.0" "vendor" "dsh-qqbot-ultra")'); } catch { /* ignore */ }
        return res;
    }

    async logout() {
        try { if (!this.closed) await this.command('LOGOUT'); } catch { /* ignore */ }
        try { this.socket?.end(); } catch { /* ignore */ }
        this.closed = true;
    }

    async listFolders() {
        const res = await this.command('LIST "" "*"');
        if (!res.ok) throw new Error(`读取文件夹失败：${res.text.slice(-160)}`);
        const out = [];
        for (const line of res.lines) {
            const m = /^\*\s+LIST\s+\(([^)]*)\)\s+("(?:[^"\\]|\\.)*"|\S+)\s+(.*)$/i.exec(line);
            if (!m) continue;
            let name = m[3].trim();
            if (name.startsWith('"') && name.endsWith('"')) name = name.slice(1, -1).replace(/\\(["\\])/g, '$1');
            name = decodeModifiedUtf7(name);
            out.push({ name, flags: m[1].split(/\s+/).filter(Boolean), delimiter: m[2].includes('"') ? m[2].slice(1, -1) : m[2] });
        }
        return out;
    }

    async select(folder = 'INBOX', readonly = true) {
        const res = await this.command(`${readonly ? 'EXAMINE' : 'SELECT'} ${quoteImap(folder)}`);
        if (!res.ok) throw new Error(`打开邮箱文件夹「${folder}」失败：${res.text.slice(-160)}`);
        let exists = 0;
        for (const line of res.lines) {
            const m = /^\*\s+(\d+)\s+EXISTS/i.exec(line);
            if (m) exists = Number(m[1]);
        }
        return { exists, res: res.lines };
    }

    async search(criteria = 'ALL', folder = 'INBOX') {
        await this.select(folder, true);
        const res = await this.command(`UID SEARCH ${criteria || 'ALL'}`);
        if (!res.ok) throw new Error(`搜索邮件失败：${res.text.slice(-160)}`);
        const ids = [];
        for (const line of res.lines) {
            const m = /^\*\s+SEARCH\b(.*)$/i.exec(line);
            if (!m) continue;
            for (const tok of m[1].trim().split(/\s+/)) {
                const n = Number(tok);
                if (Number.isInteger(n) && n > 0) ids.push(n);
            }
        }
        return [...new Set(ids)];
    }

    async fetchSummaries(uids, folder = 'INBOX', limit = 30) {
        const list = uids.slice(-limit);
        if (!list.length) return [];
        await this.select(folder, true);
        const res = await this.command(`UID FETCH ${list.join(',')} (UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER.FIELDS (FROM TO CC SUBJECT DATE MESSAGE-ID)])`);
        if (!res.ok) throw new Error(`读取邮件列表失败：${res.text.slice(-160)}`);
        return parseFetchSummaries(res.lines, res.text, res.literals, list);
    }

    async fetchMessage(uid, folder = 'INBOX') {
        await this.select(folder, true);
        const res = await this.command(`UID FETCH ${uid} (UID FLAGS BODY.PEEK[])`);
        if (!res.ok) throw new Error(`读取邮件正文失败：${res.text.slice(-160)}`);
        const raw = res.literals[0] || '';
        if (!raw) {
            const res2 = await this.command(`UID FETCH ${uid} (BODY.PEEK[TEXT])`);
            const raw2 = res2.literals[0] || '';
            return { uid, flags: parseFetchFlags(res2.text), raw: raw2, parsed: parseMimeMessage(raw2) };
        }
        return { uid, flags: parseFetchFlags(res.text), raw, parsed: parseMimeMessage(raw) };
    }

    async mark(uid, action, folder = 'INBOX', moveTo = '') {
        await this.select(folder, false);
        if (action === 'read') {
            const r = await this.command(`UID STORE ${uid} +FLAGS (\\Seen)`);
            if (!r.ok) throw new Error(`标记已读失败：${r.text.slice(-120)}`);
            return r;
        }
        if (action === 'unread') {
            const r = await this.command(`UID STORE ${uid} -FLAGS (\\Seen)`);
            if (!r.ok) throw new Error(`标记未读失败：${r.text.slice(-120)}`);
            return r;
        }
        if (action === 'flag') {
            const r = await this.command(`UID STORE ${uid} +FLAGS (\\Flagged)`);
            if (!r.ok) throw new Error(`加星标失败：${r.text.slice(-120)}`);
            return r;
        }
        if (action === 'unflag') {
            const r = await this.command(`UID STORE ${uid} -FLAGS (\\Flagged)`);
            if (!r.ok) throw new Error(`取消星标失败：${r.text.slice(-120)}`);
            return r;
        }
        if (action === 'delete') {
            const r = await this.command(`UID STORE ${uid} +FLAGS (\\Deleted)`);
            if (!r.ok) throw new Error(`删除邮件失败：${r.text.slice(-120)}`);
            if (!moveTo) { try { await this.command('EXPUNGE'); } catch { /* ignore */ } }
            return r;
        }
        if (action === 'move') {
            if (!moveTo) throw new Error('move 需要提供 move_to 文件夹名');
            const r = await this.command(`UID MOVE ${uid} ${quoteImap(moveTo)}`);
            if (!r.ok) throw new Error(`移动邮件失败：${r.text.slice(-120)}`);
            return r;
        }
        throw new Error('action 可选：read / unread / flag / unflag / delete / move');
    }
}

function decodeModifiedUtf7(s) {
    if (!s.includes('&')) return s;
    return s.replace(/&([^-]*)-/g, (_m, body) => {
        if (!body) return '&';
        try {
            const buf = Buffer.from(body.replace(/,/g, '/'), 'base64');
            let out = '';
            for (let i = 0; i + 1 < buf.length; i += 2) out += String.fromCharCode(buf.readUInt16BE(i));
            return out;
        } catch { return `&${body}-`; }
    });
}
function parseFetchFlags(text) {
    const m = /FLAGS\s*\(([^)]*)\)/i.exec(text || '');
    return m ? m[1].split(/\s+/).filter(Boolean) : [];
}
function decodeRFC2047(s) {
    return String(s ?? '').replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_m, charset, enc, data) => {
        try {
            const buf = enc.toLowerCase() === 'b'
                ? Buffer.from(data, 'base64')
                : Buffer.from(data.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (_x, h) => String.fromCharCode(parseInt(h, 16))), 'binary');
            const cs = String(charset).toLowerCase();
            if (cs.includes('utf-8') || cs.includes('utf8')) return buf.toString('utf8');
            if (cs.includes('gbk') || cs.includes('gb2312') || cs.includes('gb18030')) {
                try { return new TextDecoder('gbk').decode(buf); } catch { return buf.toString('utf8'); }
            }
            return buf.toString('utf8');
        } catch { return data; }
    });
}
function parseHeaders(raw) {
    const head = String(raw ?? '').split(/\r?\n\r?\n/)[0] || '';
    const out = {};
    let last = '';
    for (const line of head.split(/\r?\n/)) {
        if (/^\s/.test(line) && last) { out[last] += ` ${line.trim()}`; continue; }
        const i = line.indexOf(':');
        if (i <= 0) continue;
        last = line.slice(0, i).trim().toLowerCase();
        out[last] = decodeRFC2047(line.slice(i + 1).trim());
    }
    return out;
}
function parseAddresses(raw) {
    return String(raw ?? '').split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => x.trim()).filter(Boolean).map((x) => {
        const m = /^(?:"?([^"<]*)"?\s*)?<([^>]+)>$/.exec(x);
        if (m) return { name: decodeRFC2047(m[1] || '').trim(), address: m[2].trim() };
        return { name: '', address: x.trim() };
    });
}
function htmlToPlain(html) {
    return String(html ?? '')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h\d)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
        .replace(/\n\s*\n\s*\n+/g, '\n\n').replace(/[ \t]+/g, ' ').trim();
}
function decodeTransfer(body, encoding) {
    const enc = String(encoding ?? '').toLowerCase().trim();
    if (enc === 'base64') {
        try { return Buffer.from(body.replace(/\s+/g, ''), 'base64'); } catch { return Buffer.from(body, 'utf8'); }
    }
    if (enc === 'quoted-printable') {
        const bin = body.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_m, h) => String.fromCharCode(parseInt(h, 16)));
        return Buffer.from(bin, 'binary');
    }
    return Buffer.from(body, 'utf8');
}
function splitMultipart(body, boundary) {
    const sep = `--${boundary}`;
    const parts = [];
    const raw = String(body ?? '');
    let idx = raw.indexOf(sep);
    while (idx >= 0) {
        const start = idx + sep.length;
        if (raw.startsWith('--', start)) break;
        const next = raw.indexOf(`\r\n${sep}`, start);
        const end = next >= 0 ? next : raw.length;
        let part = raw.slice(start, end);
        if (part.startsWith('\r\n')) part = part.slice(2);
        parts.push(part);
        if (next < 0) break;
        idx = next + 2;
    }
    return parts;
}
/** 解析原始 MIME 邮件为 { subject, from, to, cc, date, text, html, attachments } */
export function parseMimeMessage(raw) {
    const boundaryIdx = String(raw ?? '').search(/\r?\n\r?\n/);
    const headText = boundaryIdx >= 0 ? raw.slice(0, boundaryIdx) : raw;
    const bodyText = boundaryIdx >= 0 ? raw.slice(boundaryIdx).replace(/^\r?\n\r?\n?/, '') : '';
    const h = parseHeaders(headText);
    const out = {
        subject: h.subject || '(无主题)',
        from: parseAddresses(h.from)[0] || { name: '', address: h.from || '' },
        to: parseAddresses(h.to), cc: parseAddresses(h.cc),
        date: h.date || '', messageId: h['message-id'] || '',
        text: '', html: '', attachments: [],
    };
    const contentType = h['content-type'] || 'text/plain; charset=utf-8';
    const ctype = contentType.split(';')[0].trim().toLowerCase();
    const boundary = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
    if (ctype.startsWith('multipart/') && boundary) {
        const b = boundary[1] || boundary[2];
        for (const part of splitMultipart(bodyText, b)) {
            const parsed = parseMimePart(part);
            if (parsed.kind === 'text' && parsed.contentType === 'text/html' && !out.html) out.html = parsed.text;
            else if (parsed.kind === 'text' && parsed.contentType === 'text/plain' && !out.text) out.text = parsed.text;
            else if (parsed.kind === 'attachment') out.attachments.push(parsed.attachment);
        }
    } else {
        out.text = decodeTransfer(bodyText, h['content-transfer-encoding']).toString('utf8');
    }
    if (!out.text && out.html) out.text = htmlToPlain(out.html);
    // 截断超长正文由调用方按需处理，这里保留全文
    return out;
}
function parseMimePart(part) {
    const idx = part.search(/\r?\n\r?\n/);
    const head = idx >= 0 ? part.slice(0, idx) : part;
    const body = idx >= 0 ? part.slice(idx).replace(/^\r?\n\r?\n?/, '') : '';
    const h = parseHeaders(head);
    const ct = (h['content-type'] || 'text/plain; charset=utf-8').split(';')[0].trim().toLowerCase();
    const disp = h['content-disposition'] || '';
    const boundary = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(h['content-type'] || '');
    if (ct.startsWith('multipart/') && boundary) {
        // 嵌套 multipart 只取文本部分
        const b = boundary[1] || boundary[2];
        const texts = [], atts = [];
        for (const sub of splitMultipart(body, b)) {
            const p = parseMimePart(sub);
            if (p.kind === 'text') texts.push(p);
            else if (p.kind === 'attachment') atts.push(p.attachment);
        }
        const pick = texts.find((x) => x.contentType === 'text/plain') || texts[0];
        return { kind: pick ? pick.kind : 'other', contentType: pick?.contentType || 'text/plain', text: pick?.text || '', attachments: atts };
    }
    const filenameMatch = /filename\*?=(?:"([^"]+)"|([^;\s]+))/i.exec(disp) || /name\*?=(?:"([^"]+)"|([^;\s]+))/i.exec(h['content-type'] || '');
    const filename = filenameMatch ? decodeRFC2047((filenameMatch[1] || filenameMatch[2] || '').replace(/^UTF-8''/i, '')) : '';
    if (disp.toLowerCase().startsWith('attachment') || filename) {
        const buf = decodeTransfer(body, h['content-transfer-encoding']);
        return { kind: 'attachment', attachment: { filename: filename || 'attachment.bin', contentType: ct, size: buf.length } };
    }
    const buf = decodeTransfer(body, h['content-transfer-encoding']);
    const charset = /charset\s*=\s*"?([^";\s]+)/i.exec(h['content-type'] || '')?.[1] || 'utf-8';
    let text = buf.toString('utf8');
    if (/gbk|gb2312|gb18030/i.test(charset)) { try { text = new TextDecoder('gbk').decode(buf); } catch { /* keep utf8 */ } }
    return { kind: 'text', contentType: ct, text };
}
function parseFetchSummaries(lines, text, literals, requestedUids) {
    const out = [];
    const chunks = String(text || '').split(/\r?\n(?=\*\s+\d+\s+FETCH)/i).filter((c) => /FETCH/i.test(c));
    const byUid = new Map();
    for (const chunk of chunks) {
        const head = chunk.split(/\r?\n/)[0] || '';
        if (!/FETCH/i.test(head)) continue;
        const uidM = /\bUID\s+(\d+)/i.exec(chunk);
        if (!uidM) continue;
        const uid = Number(uidM[1]);
        const flagsM = /FLAGS\s*\(([^)]*)\)/i.exec(chunk);
        const sizeM = /RFC822\.SIZE\s+(\d+)/i.exec(chunk);
        const dateM = /INTERNALDATE\s+"([^"]+)"/i.exec(chunk);
        const litM = /\[LITERAL:(\d+)\]/i.exec(chunk);
        const headerRaw = litM ? (literals[Number(litM[1])] || '') : '';
        const h = parseHeaders(headerRaw);
        const item = {
            uid,
            flags: flagsM ? flagsM[1].split(/\s+/).filter(Boolean) : [],
            unread: !(flagsM && /\\Seen/i.test(flagsM[1])),
            size: sizeM ? Number(sizeM[1]) : 0,
            internalDate: dateM ? dateM[1] : '',
            subject: h.subject || '(无主题)',
            from: parseAddresses(h.from)[0] || { name: '', address: h.from || '' },
            to: parseAddresses(h.to), cc: parseAddresses(h.cc),
            date: h.date || dateM?.[1] || '',
            messageId: h['message-id'] || '',
        };
        byUid.set(uid, item);
    }
    for (const uid of requestedUids) if (byUid.has(uid)) out.push(byUid.get(uid));
    // 倒序：最新邮件在前（UID 大的通常更新）
    return out.sort((a, b) => b.uid - a.uid);
}

// ── SMTP ──
function encodeHeader(s) {
    const v = String(s ?? '');
    if (/^[\x20-\x7E]*$/.test(v)) return v;
    return `=?UTF-8?B?${Buffer.from(v, 'utf8').toString('base64')}?=`;
}
function buildMime({ from, to, cc, bcc, subject, text, html, attachments = [] }) {
    const boundary = `----dshqqbot_${randomBytes(8).toString('hex')}`;
    const lines = [];
    const add = (s) => lines.push(s);
    add(`From: ${from}`);
    add(`To: ${(to || []).join(', ')}`);
    if (cc?.length) add(`Cc: ${cc.join(', ')}`);
    add(`Subject: ${encodeHeader(subject || '(无主题)')}`);
    add(`Date: ${new Date().toUTCString()}`);
    add(`Message-ID: <${Date.now()}.${randomBytes(6).toString('hex')}@${String(from).split('@')[1] || 'localhost'}>`);
    add('MIME-Version: 1.0');
    add(`Content-Type: multipart/mixed; boundary="${boundary}"`);
    add('');
    add(`--${boundary}`);
    if (html) {
        add('Content-Type: multipart/alternative; boundary="' + boundary + '_alt"');
        add('');
        add(`--${boundary}_alt`);
        add('Content-Type: text/plain; charset="UTF-8"');
        add('Content-Transfer-Encoding: base64');
        add('');
        add(Buffer.from(String(text || htmlToPlain(html)), 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n'));
        add(`--${boundary}_alt`);
        add('Content-Type: text/html; charset="UTF-8"');
        add('Content-Transfer-Encoding: base64');
        add('');
        add(Buffer.from(String(html), 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n'));
        add(`--${boundary}_alt--`);
    } else {
        add('Content-Type: text/plain; charset="UTF-8"');
        add('Content-Transfer-Encoding: base64');
        add('');
        add(Buffer.from(String(text || ''), 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n'));
    }
    for (const att of attachments) {
        const name = encodeHeader(att.filename || 'attachment.bin');
        const ctype = att.contentType || guessContentType(att.filename || '');
        add(`--${boundary}`);
        add(`Content-Type: ${ctype}; name="${name}"`);
        add(`Content-Disposition: attachment; filename="${name}"`);
        add('Content-Transfer-Encoding: base64');
        add('');
        add(Buffer.from(att.data).toString('base64').replace(/(.{76})/g, '$1\r\n'));
    }
    add(`--${boundary}--`);
    add('');
    return lines.join('\r\n');
}
function guessContentType(name) {
    const ext = extname(String(name || '')).toLowerCase();
    const map = { '.txt': 'text/plain', '.md': 'text/markdown', '.csv': 'text/csv', '.json': 'application/json', '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.zip': 'application/zip', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
    return map[ext] || 'application/octet-stream';
}

class LineSocket {
    constructor(socket) { this.socket = socket; this.buffer = ''; this.closed = false; this.error = null; this.waiters = []; }
    attach() {
        this.socket.on('data', (d) => { this.buffer += d.toString('utf8'); this.flush(); });
        this.socket.on('error', (err) => { this.error = err; this.closed = true; this.flush(); });
        this.socket.on('close', () => { this.closed = true; this.flush(); });
    }
    flush() {
        for (const w of [...this.waiters]) {
            const res = w.check();
            if (res !== undefined) {
                clearTimeout(w.timer);
                this.waiters.splice(this.waiters.indexOf(w), 1);
                w.resolve(res);
            } else if (this.error) {
                clearTimeout(w.timer);
                this.waiters.splice(this.waiters.indexOf(w), 1);
                w.reject(this.error);
            } else if (this.closed) {
                clearTimeout(w.timer);
                this.waiters.splice(this.waiters.indexOf(w), 1);
                w.reject(new Error('SMTP 连接已关闭'));
            }
        }
    }
    waitFor(check, timeoutMs = 20000) {
        return new Promise((resolvePromise, reject) => {
            const w = { check, resolve: resolvePromise, reject, timer: null };
            w.timer = setTimeout(() => { const i = this.waiters.indexOf(w); if (i >= 0) this.waiters.splice(i, 1); reject(new Error('SMTP 响应超时')); }, timeoutMs);
            this.waiters.push(w);
            this.flush();
        });
    }
    async reply() {
        return this.waitFor(() => {
            const lines = [];
            let rest = this.buffer;
            while (true) {
                const idx = rest.indexOf('\r\n');
                if (idx < 0) return undefined;
                const line = rest.slice(0, idx);
                lines.push(line);
                rest = rest.slice(idx + 2);
                if (/^\d{3} /.test(line)) {
                    this.buffer = rest;
                    return { code: Number(line.slice(0, 3)), lines, text: lines.join('\n') };
                }
            }
        });
    }
    async readUntil(regex) {
        return this.waitFor(() => {
            const m = regex.exec(this.buffer);
            if (!m) return undefined;
            this.buffer = this.buffer.slice(m.index + m[0].length);
            return m[0];
        });
    }
    write(data) { this.socket.write(data); }
}

export class SmtpClient {
    constructor(account, options = {}) { this.acc = account; this.timeoutMs = Math.max(3000, Number(options.timeoutMs) || 20000); this.line = null; this.socket = null; }
    async connect() {
        const { smtpHost: host, smtpPort: port, smtpSecure: secure, rejectUnauthorized } = this.acc;
        const opts = { host, port, servername: host, rejectUnauthorized: rejectUnauthorized !== false };
        let sock;
        if (secure) {
            sock = await new Promise((res, rej) => { const s = tlsConnect(opts, () => res(s)); s.once('error', rej); s.once('timeout', () => rej(new Error('SMTP 连接超时'))); s.setTimeout(this.timeoutMs); });
        } else {
            sock = await new Promise((res, rej) => { const s = netConnect({ host, port }, () => res(s)); s.once('error', rej); s.once('timeout', () => rej(new Error('SMTP 连接超时'))); s.setTimeout(this.timeoutMs); });
        }
        sock.removeAllListeners('error');
        this.line = new LineSocket(sock); this.line.attach();
        let r = await this.line.reply();
        if (r.code !== 220) throw new Error(`SMTP 服务未就绪：${r.text.slice(0, 120)}`);
        const ehlo = `EHLO dsh-qqbot-ultra\r\n`;
        this.line.write(ehlo);
        r = await this.line.reply();
        if (r.code !== 250) throw new Error(`SMTP EHLO 失败：${r.text.slice(0, 120)}`);
        if (!secure && (this.acc.smtpStartTls !== false)) {
            this.line.write('STARTTLS\r\n');
            r = await this.line.reply();
            if (r.code !== 220) throw new Error(`SMTP STARTTLS 失败：${r.text.slice(0, 120)}`);
            const upgraded = await new Promise((res, rej) => {
                const s = tlsConnect({ socket: sock, servername: host, rejectUnauthorized: rejectUnauthorized !== false }, () => res(s));
                s.once('error', rej); s.setTimeout(this.timeoutMs);
            });
            this.line = new LineSocket(upgraded); this.line.attach();
            this.line.write('EHLO dsh-qqbot-ultra\r\n');
            r = await this.line.reply();
            if (r.code !== 250) throw new Error(`SMTP STARTTLS 后 EHLO 失败：${r.text.slice(0, 120)}`);
        }
        this.socket = this.line.socket;
        return this;
    }
    async auth() {
        if (this.acc.auth === 'oauth2') {
            const token = encodeXoauth2(this.acc.email, this.acc.secret);
            this.line.write(`AUTH XOAUTH2 ${token}\r\n`);
            const r = await this.line.reply();
            if (r.code !== 235) throw new Error(`SMTP OAuth2 认证失败（${r.code}）：${r.text.slice(-160)}`);
            return;
        }
        this.line.write('AUTH LOGIN\r\n');
        let r = await this.line.reply();
        if (r.code !== 334) throw new Error(`SMTP AUTH LOGIN 失败：${r.text.slice(-120)}`);
        this.line.write(`${Buffer.from(this.acc.email, 'utf8').toString('base64')}\r\n`);
        r = await this.line.reply();
        if (r.code !== 334) throw new Error(`SMTP 用户名被拒绝：${r.text.slice(-120)}`);
        this.line.write(`${Buffer.from(this.acc.secret, 'utf8').toString('base64')}\r\n`);
        r = await this.line.reply();
        if (r.code !== 235) throw new Error(`SMTP 密码/授权码被拒绝：${r.text.slice(-120)}`);
    }
    async send({ to, cc = [], bcc = [], subject, text, html, attachments = [] }) {
        await this.auth();
        const fromAddr = this.acc.email;
        const fromHeader = this.acc.name ? `${encodeHeader(this.acc.name)} <${fromAddr}>` : fromAddr;
        const rcpts = [...to, ...cc, ...bcc].filter(Boolean);
        if (!rcpts.length) throw new Error('收件人不能为空');
        const cmd = async (line, expect) => {
            this.line.write(`${line}\r\n`);
            const r = await this.line.reply();
            if (!expect.includes(r.code)) throw new Error(`SMTP 命令失败（${r.code}）：${r.text.slice(-160)}`);
            return r;
        };
        await cmd(`MAIL FROM:<${fromAddr}>`, [250]);
        for (const rcpt of rcpts) await cmd(`RCPT TO:<${rcpt}>`, [250, 251]);
        await cmd('DATA', [354]);
        const raw = buildMime({ from: fromHeader, to, cc, bcc, subject, text, html, attachments });
        // dot-stuffing：行首单独的点再加一个点
        const stuffed = raw.replace(/(^|\r\n)\./g, '$1..');
        this.line.write(`${stuffed}\r\n.\r\n`);
        const done = await this.line.reply();
        if (done.code !== 250) throw new Error(`邮件发送失败（${done.code}）：${done.text.slice(-160)}`);
        try { this.line.write('QUIT\r\n'); await this.line.reply(); } catch { /* ignore */ }
        try { this.socket?.end(); } catch { /* ignore */ }
        return { ok: true, messageId: /Message-ID:\s*<([^>]+)>/i.exec(raw)?.[1] || '', accepted: rcpts.length, rawBytes: raw.length };
    }
    close() { try { this.socket?.end(); } catch { /* ignore */ } }
}

export function emailCriteria({ unreadOnly = false, from = '', subject = '', sinceDays = 0, text = '' } = {}) {
    const parts = [];
    if (unreadOnly) parts.push('UNSEEN');
    if (from) parts.push(`FROM ${JSON.stringify(String(from))}`);
    if (subject) parts.push(`SUBJECT ${JSON.stringify(String(subject))}`);
    if (text) parts.push(`TEXT ${JSON.stringify(String(text))}`);
    if (Number(sinceDays) > 0) {
        const d = new Date(Date.now() - Number(sinceDays) * 86400000);
        parts.push(`SINCE ${imapDate(d).split(' ').slice(0, 3).join('-')}`);
    }
    return parts.length ? parts.join(' ') : 'ALL';
}

export function loadAttachment(path, maxBytes = 20 * 1024 * 1024) {
    const st = statSync(path);
    if (!st.isFile()) throw new Error(`附件不是文件：${path}`);
    if (st.size > maxBytes) throw new Error(`附件过大（${st.size} 字节，上限 ${maxBytes}）`);
    const data = readFileSync(path);
    const filename = basename(path);
    return { filename, contentType: guessContentType(filename), data };
}

export async function withImap(account, fn, options = {}) {
    const client = new ImapClient(account, options);
    await client.connect();
    try {
        await client.login();
        return await fn(client);
    } finally {
        await client.logout().catch(() => {});
    }
}

export async function withSmtp(account, fn, options = {}) {
    const client = new SmtpClient(account, options);
    await client.connect();
    try { return await fn(client); } finally { client.close(); }
}

export const __testing = { parseHeaders, parseAddresses, parseMimeMessage, buildMime, decodeRFC2047, parseFetchSummaries, htmlToPlain, quoteImap, imapDate, encodeXoauth2, parseHostPort };
