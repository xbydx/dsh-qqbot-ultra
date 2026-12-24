// Shared by the video helper scripts. A helper receives its work order either
// as `--job <file>` (JSON, or "-" for stdin) or as loose `--key value` flags;
// loose flags win over the JSON's keys. With no arguments at all, raw JSON on
// stdin is accepted as well (the historical mix-audio protocol).
import { readFile } from 'node:fs/promises'

async function slurpStdin() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

export async function readJob(argv) {
  const loose = {}
  let jobSource
  for (let index = 0; index < argv.length; index += 1) {
    const word = argv[index]
    if (!word.startsWith('--')) continue
    const equals = word.indexOf('=')
    const key = equals === -1 ? word.slice(2) : word.slice(2, equals)
    const value = equals === -1 ? argv[++index] : word.slice(equals + 1)
    if (key === 'job') jobSource = value
    else loose[key] = value
  }

  let base = {}
  if (jobSource === '-') {
    base = parseObject(await slurpStdin())
  } else if (jobSource !== undefined) {
    base = parseObject(await readFile(jobSource, 'utf8'))
  } else if (argv.length === 0) {
    base = parseObject(await slurpStdin())
  }
  return { ...base, ...loose }
}

function parseObject(text) {
  const trimmed = String(text || '').trim()
  if (!trimmed) return {}
  const value = JSON.parse(trimmed)
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('job payload must be a JSON object')
  }
  return value
}
