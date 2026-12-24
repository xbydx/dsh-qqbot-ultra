#!/usr/bin/env node
/**
 * mix-audio.mjs — fold an optional ambient bed and an optional narration
 * track into one stereo AAC (.m4a) file.
 *
 * Usage:
 *   node mix-audio.mjs --bed <file> --voice <file> --out <file.m4a> [--bed-volume 0.55]
 *
 * At least one of --bed / --voice must be supplied. When both are given the
 * bed is attenuated and the narration stays at unity gain.
 */
import { spawn } from 'node:child_process'
import { access, mkdir } from 'node:fs/promises'
import path from 'node:path'

/** Turn `--flag value` pairs into a plain object (the last occurrence wins). */
function readFlags(tokens) {
  const out = {}
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!token.startsWith('--')) continue
    out[token.slice(2)] = tokens[i + 1]
    i += 1
  }
  return out
}

/** Prefer an explicit binary, then the macOS Homebrew path, then the npm bundle. */
async function locateFfmpeg() {
  const fromEnv = process.env.FFMPEG_BIN
  if (fromEnv) return fromEnv
  const homebrew = '/opt/homebrew/bin/ffmpeg'
  try {
    await access(homebrew)
    return homebrew
  } catch {
    // not installed there; fall through to the bundled copy
  }
  try {
    const pkg = await import('@ffmpeg-installer/ffmpeg')
    return pkg.default?.path || 'ffmpeg'
  } catch {
    return 'ffmpeg'
  }
}

/** Run ffmpeg, collecting stderr for diagnostics. Resolves with the exit code. */
function transcode(binary, argv) {
  return new Promise((resolve) => {
    const child = spawn(binary, argv, { stdio: ['ignore', 'ignore', 'pipe'] })
    let log = ''
    child.stderr.on('data', (chunk) => { log += String(chunk) })
    child.on('error', () => resolve({ code: 127, log }))
    child.on('close', (code) => {
      if (code !== 0) console.error(log.slice(-500))
      resolve({ code, log })
    })
  })
}

async function main() {
  const flags = readFlags(process.argv.slice(2))
  const destination = flags.out || ''
  if (!destination) process.exit(2)

  const bed = flags.bed || ''
  const voice = flags.voice || ''
  if (!bed && !voice) process.exit(2)

  const bedGain = Number(flags['bed-volume'] || 0.55)
  await mkdir(path.dirname(destination), { recursive: true })

  const sources = []
  if (bed) sources.push('-i', bed)
  if (voice) sources.push('-i', voice)

  const argv = ['-y', ...sources]
  if (bed && voice) {
    const mixGraph = [
      `[0:a]volume=${bedGain}[bed]`,
      '[1:a]volume=1.0[voice]',
      '[bed][voice]amix=inputs=2:duration=longest:dropout_transition=2[mixed]',
    ].join(';')
    argv.push('-filter_complex', mixGraph, '-map', '[mixed]')
  } else {
    argv.push('-map', '0:a:0')
  }
  argv.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', destination)

  const binary = await locateFfmpeg()
  const { code } = await transcode(binary, argv)
  process.exit(code === 0 ? 0 : 1)
}

await main()
