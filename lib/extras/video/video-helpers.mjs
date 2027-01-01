/**
 * 代码动画视频的内置辅助（v0.52.1）：QC 帧检查 + 合成环境音床。
 * 纯 JS 实现（jimp / 内置算法），不依赖 Python、numpy、Pillow、OpenCV。
 */
import { readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const THUMB_W = 240
const THUMB_H = 135
const DARK_LEVEL = 2.0
const STILL_DELTA = 0.06

/** 帧质量检查：黑帧连段 / 定格连段。返回与旧 video-qc.py 相同结构。 */
export async function qcFrames(framesDir, fps = 30) {
  let names
  try { names = readdirSync(framesDir).filter(n => /\.(jpe?g|png)$/i.test(n)).sort() } catch { return { ok: false, error: 'frames dir not found' } }
  if (!names.length) return { ok: false, error: 'no frames' }
  const JimpMod = await import('jimp')
  const Jimp = JimpMod.default ?? JimpMod
  const levels = []
  const deltas = []
  let prev = null
  for (const name of names) {
    let img
    try { img = await Jimp.read(join(framesDir, name)) } catch { continue }
    img.resize(THUMB_W, THUMB_H)
    const data = img.bitmap.data
    const gray = new Float32Array(THUMB_W * THUMB_H)
    let sum = 0
    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
      const v = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      gray[p] = v
      sum += v
    }
    levels.push(sum / gray.length)
    if (prev) {
      let d = 0
      for (let i = 0; i < gray.length; i += 1) d += Math.abs(gray[i] - prev[i])
      deltas.push(d / gray.length)
    }
    prev = gray
  }
  const f = Math.max(1, Number(fps) || 30)
  const darkFloor = Math.max(2, Math.floor(0.7 * f))
  const stillFloor = Math.max(2, Math.floor(0.8 * f))
  const runs = (flags, floor) => {
    const out = []
    let begin = null
    for (let i = 0; i <= flags.length; i += 1) {
      const flag = i < flags.length ? flags[i] : false
      if (flag && begin === null) begin = i
      else if (!flag && begin !== null) {
        if (i - begin >= floor) out.push([begin, i - 1])
        begin = null
      }
    }
    return out
  }
  const secs = pairs => Math.round((pairs.reduce((a, [s, e]) => a + (e - s + 1), 0) / f) * 100) / 100
  const black = runs(levels.map(l => l < DARK_LEVEL), darkFloor)
  const freeze = runs(deltas.map(d => d < STILL_DELTA), stillFloor)
  return {
    ok: true,
    frames: levels.length,
    meanMin: Math.round(Math.min(...levels) * 100) / 100,
    meanMax: Math.round(Math.max(...levels) * 100) / 100,
    blackRuns: black,
    freezeRuns: freeze,
    blackSec: secs(black),
    freezeSec: secs(freeze),
  }
}

const SR = 48000
const SEED = 20261110
const TARGET_PEAK_DB = -1.5
const DEFAULT_SHARES = [0.16, 0.34, 0.52, 0.70, 0.88]

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 合成低音量循环环境音床（确定性），返回 { path, peakDb, rmsDb }。 */
export function synthAudioBed(secondsArg, cutsArg, outPath) {
  const seconds = Math.max(0.5, Number(secondsArg) || 12)
  let cuts = []
  try { cuts = Array.isArray(cutsArg) ? cutsArg.map(Number).filter(Number.isFinite) : JSON.parse(cutsArg || '[]').map(Number) } catch { cuts = [] }
  if (!cuts.length) cuts = DEFAULT_SHARES.map(s => seconds * s)
  const count = Math.round(SR * seconds)
  const rnd = mulberry32(SEED)
  const t = new Float64Array(count)
  const mono = new Float64Array(count)
  // 空气层：白噪声 + 一阶低通
  let smoothed = 0
  const padMix = []
  for (let i = 0; i < count; i += 1) {
    const x = i / SR
    t[i] = x
    const pad = (0.220 * Math.sin(2 * Math.PI * 55.00 * x)
      + 0.110 * Math.sin(2 * Math.PI * 110.00 * x + 0.40)
      + 0.055 * Math.sin(2 * Math.PI * 164.81 * x + 1.10)
      + 0.022 * Math.sin(2 * Math.PI * 220.00 * x + 2.00)) * (0.72 + 0.28 * Math.sin(2 * Math.PI * 0.05 * x - Math.PI / 2))
    const thump = 0.26 * Math.sin(2 * Math.PI * 58.0 * x) * Math.exp(-15.0 * (x % 0.5))
    const swell = 0.14 * Math.sin(2 * Math.PI * 41.0 * x) * Math.exp(-6.0 * (x % 2.0))
    let hits = 0
    for (const cut of cuts) {
      const delta = x - cut
      if (delta >= 0) {
        const age = Math.min(delta, 1.0)
        const freq = 74.0 - 26.0 * age
        // 相位对已衰减段影响很小：用瞬时频率积分近似（与旧脚本一致地按 age 振荡）
        hits += 0.42 * Math.exp(-3.2 * delta) * Math.sin(2 * Math.PI * freq * delta)
      }
    }
    const white = (rnd() + rnd() + rnd() + rnd() - 2) * 1.7320508 // 近似 N(0,1)
    smoothed += 0.02 * (white - smoothed)
    const air = 0.09 * smoothed * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.037 * x + 2.2))
    const shimmer = 0.012 * Math.sin(2 * Math.PI * 440.0 * x) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.11 * x + 0.7))
    mono[i] = pad + thump + swell + hits + air + shimmer
  }
  const lag = Math.floor(0.011 * SR)
  const left = new Float64Array(count)
  const right = new Float64Array(count)
  for (let i = 0; i < count; i += 1) {
    const l = mono[i]
    const r = (i >= lag ? mono[i - lag] : 0) * 0.97
    const mid = 0.5 * (l + r)
    left[i] = mid + 1.15 * (l - mid)
    right[i] = mid + 1.15 * (r - mid)
  }
  let peak = 1e-12
  for (let i = 0; i < count; i += 1) {
    const x = t[i]
    const rise = Math.max(0, Math.min(1, x / 0.9))
    const fall = Math.max(0, Math.min(1, (seconds - x) / 1.4))
    const shape = Math.pow(rise * fall, 1.2)
    left[i] *= shape; right[i] *= shape
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
  }
  const target = Math.pow(10, TARGET_PEAK_DB / 20)
  const gain = target / peak
  let sq = 0
  const pcm = Buffer.alloc(count * 4)
  for (let i = 0; i < count; i += 1) {
    left[i] *= gain; right[i] *= gain
    const mid = 0.5 * (left[i] + right[i])
    sq += mid * mid
    pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(left[i] * 32767))), i * 4)
    pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(right[i] * 32767))), i * 4 + 2)
  }
  const rms = Math.sqrt(sq / count)
  const rmsDb = 20 * Math.log10(rms > 0 ? rms : 1e-12)
  const header = Buffer.alloc(44)
  header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVE', 8)
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(2, 22)
  header.writeUInt32LE(SR, 24); header.writeUInt32LE(SR * 4, 28); header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34)
  header.write('data', 36); header.writeUInt32LE(pcm.length, 40)
  writeFileSync(outPath, Buffer.concat([header, pcm]))
  return { path: outPath, peakDb: TARGET_PEAK_DB, rmsDb: Math.round(rmsDb * 100) / 100, bytes: pcm.length + 44 }
}
