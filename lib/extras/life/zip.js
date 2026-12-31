/**
 * 轻量纯 JS ZIP 打包/解包（无第三方依赖）：
 *  - makeZip(entries) 生成标准 ZIP（deflate 或 store，UTF-8 文件名）
 *  - readZip(buffer) 读取本项目生成的 ZIP（支持 deflate/store）
 *  - collectFiles(root, opts) 递归收集目录中的普通文件（跳过符号链接与指定路径）
 */
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** entries: [{ name: 'a/b.txt', data: Buffer|string }] */
export function makeZip(entries = []) {
  const parts = [];
  const central = [];
  let offset = 0;
  const time = new Date();
  const dosTime = ((time.getHours() & 0x1F) << 11) | ((time.getMinutes() & 0x3F) << 5) | (Math.floor(time.getSeconds() / 2) & 0x1F);
  const dosDate = (((Math.max(1980, time.getFullYear()) - 1980) & 0x7F) << 9) | (((time.getMonth() + 1) & 0x0F) << 5) | (time.getDate() & 0x1F);
  for (const item of entries) {
    const name = String(item?.name ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!name) continue;
    const data = Buffer.isBuffer(item.data) ? item.data : Buffer.from(String(item.data ?? ''), 'utf8');
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const deflated = deflateRawSync(data, { level: 6 });
    const method = deflated.length < data.length ? 8 : 0;
    const comp = method === 8 ? deflated : data;
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    parts.push(local, comp);
    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(dosTime, 12);
    cd.writeUInt16LE(dosDate, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);
    central.push(cd);
    offset += local.length + comp.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...parts, centralBuf, end]);
}

function findEocd(buf) {
  const min = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= min; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

/** 读取 ZIP，返回 [{ name, data, size }]；损坏/不支持的格式会抛出可读错误。 */
export function readZip(buffer, { maxEntryBytes = 256 * 1024 * 1024, maxTotalBytes = 1024 * 1024 * 1024 } = {}) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length < 22) throw new Error('ZIP 文件过小或已损坏');
  const eocd = findEocd(buf);
  if (eocd < 0) throw new Error('不是有效的 ZIP 文件');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (p < 0 || p >= buf.length) throw new Error('ZIP 中央目录损坏');
  const out = [];
  let total = 0;
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('ZIP 中央目录条目损坏');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    if (p + 46 + nameLen > buf.length) throw new Error('ZIP 文件名越界');
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8').replace(/\\/g, '/');
    p += 46 + nameLen + extraLen + commentLen;
    if (!name || name.endsWith('/')) continue;
    if (size > maxEntryBytes) throw new Error(`ZIP 内文件过大：${name}`);
    total += size;
    if (total > maxTotalBytes) throw new Error('ZIP 解压后总大小超过限制');
    if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error(`ZIP 本地头损坏：${name}`);
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const end = start + compSize;
    if (end > buf.length) throw new Error(`ZIP 数据越界：${name}`);
    const comp = buf.subarray(start, end);
    let data;
    if (method === 0) data = Buffer.from(comp);
    else if (method === 8) data = inflateRawSync(comp);
    else throw new Error(`不支持的 ZIP 压缩方式 ${method}（${name}）`);
    if (data.length !== size) throw new Error(`ZIP 文件大小校验失败：${name}`);
    if (crc32(data) !== crc) throw new Error(`ZIP CRC 校验失败：${name}`);
    if (flags & 0x0001) throw new Error('暂不支持加密 ZIP');
    out.push({ name, data, size });
  }
  return out;
}

/**
 * 递归收集 root 下普通文件。
 * opts.skip(relPosix) 返回 true 时跳过该文件/目录；opts.maxFileBytes / opts.maxTotalBytes 超限则跳过并计数。
 */
export function collectFiles(root, opts = {}) {
  const { skip = () => false, maxFileBytes = 100 * 1024 * 1024, maxTotalBytes = 256 * 1024 * 1024 } = opts;
  const files = [];
  let bytes = 0;
  let skippedFiles = 0;
  let skippedBytes = 0;
  const walk = (dir) => {
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const abs = join(dir, e.name);
      const rel = relative(root, abs).split(sep).join('/');
      if (skip(rel, e.isDirectory())) continue;
      let st;
      try { st = lstatSync(abs); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) { walk(abs); continue; }
      if (!st.isFile()) continue;
      if (st.size > maxFileBytes || bytes + st.size > maxTotalBytes) {
        skippedFiles += 1;
        skippedBytes += st.size;
        continue;
      }
      try {
        const data = readFileSync(abs);
        files.push({ name: rel, data });
        bytes += data.length;
      } catch {
        skippedFiles += 1;
        skippedBytes += st.size;
      }
    }
  };
  if (existsSync(root) && lstatSync(root).isDirectory()) walk(root);
  return { files, bytes, skippedFiles, skippedBytes };
}
