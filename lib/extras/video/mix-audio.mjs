#!/usr/bin/env node
// Audio mix stage. Takes an optional music bed and an optional narration clip
// and writes a single AAC file (48 kHz stereo). Job keys:
//   bed, voice  -> source paths (either or both)
//   out         -> destination .m4a
//   bedVolume   -> gain applied to the bed when both tracks are present (0.55)
// Exit codes: 0 = written, 1 = ffmpeg failed, 2 = bad job.
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { readJob } from './job-io.mjs'
import { locateFfmpeg, runFfmpeg } from './ffmpeg-util.mjs'

function present(value) {
  return typeof value === 'string' && value.length > 0
}

/** Translate a job into an ffmpeg invocation: one input, or two mixed inputs. */
export function composeMix(job) {
  const sources = [job.bed, job.voice].filter(present)
  const argv = ['-hide_banner', '-loglevel', 'error', '-y']
  for (const source of sources) argv.push('-i', source)

  const hasBoth = present(job.bed) && present(job.voice)
  if (hasBoth) {
    const bedGain = Number(job.bedVolume ?? job['bed-volume'] ?? 0.55)
    const filter = [
      `[0:a]volume=${bedGain}[music]`,
      '[1:a]volume=1.0[narration]',
      '[music][narration]amix=inputs=2:duration=longest:dropout_transition=2[program]',
    ].join(';')
    argv.push('-filter_complex', filter, '-map', '[program]')
  } else if (sources.length === 1) {
    argv.push('-map', '0:a:0')
  }

  argv.push(
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    '-shortest', job.out,
  )
  return { argv, sources }
}

async function main() {
  let job
  try {
    job = await readJob(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`mix-audio: bad job: ${error.message}\n`)
    return 2
  }
  if (!present(job.out)) {
    process.stderr.write('mix-audio: "out" is required\n')
    return 2
  }
  const { argv, sources } = composeMix(job)
  if (sources.length === 0) {
    process.stderr.write('mix-audio: nothing to mix\n')
    return 2
  }

  await mkdir(path.dirname(job.out), { recursive: true })
  const binary = await locateFfmpeg()
  const result = await runFfmpeg(binary, argv, 60000)
  if (result.code !== 0) {
    process.stderr.write(result.timedOut ? 'mix-audio: ffmpeg timed out\n' : `${result.log.slice(-800)}\n`)
    return 1
  }
  return 0
}

process.exitCode = await main()
