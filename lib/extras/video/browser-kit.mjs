// Headless-Chromium session helpers shared by video-render.mjs and
// video-preview.mjs: launch, open an animation page, seek to a frame, tear down.
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import chromium from 'puppeteer-core'

const DEFAULT_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/** v0.51.0：按 CHROME_PATH → 常见安装路径 → PATH 命令顺序自动定位浏览器 */
export function locateChrome() {
  const envPath = process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH
  if (envPath && existsSync(envPath)) return envPath
  const paths = []
  if (process.platform === 'darwin') {
    paths.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium')
  } else if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files'
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
    const local = process.env.LOCALAPPDATA || ''
    paths.push(`${pf}\\Google\\Chrome\\Application\\chrome.exe`, `${pf86}\\Google\\Chrome\\Application\\chrome.exe`, `${local}\\Google\\Chrome\\Application\\chrome.exe`, `${pf}\\Microsoft\\Edge\\Application\\msedge.exe`)
  } else {
    paths.push('/usr/local/bin/chromium', '/usr/local/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/snap/bin/chromium')
  }
  for (const p of paths) if (existsSync(p)) return p
  if (process.platform !== 'win32') {
    for (const cmd of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']) {
      try {
        const r = spawnSync(cmd, ['--version'], { timeout: 3000, windowsHide: true })
        if (!r.error && r.status === 0) return cmd
      } catch { /* next */ }
    }
  }
  return DEFAULT_CHROME
}

// Word-split once so every switch lives on one readable line below.
const CHROMIUM_SWITCHES = (
  '--no-sandbox --enable-unsafe-swiftshader --allow-file-access-from-files '
  + '--autoplay-policy=no-user-gesture-required --hide-scrollbars --disable-extensions '
  + '--no-first-run --disable-dev-shm-usage --disable-background-timer-throttling '
  + '--disable-renderer-backgrounding --force-device-scale-factor=1'
).split(' ')

export const ignore = () => {}

export async function launchChromium(size) {
  return chromium.launch({
    executablePath: locateChrome(),
    headless: true,
    args: [...CHROMIUM_SWITCHES, `--window-size=${size.width},${size.height}`],
  })
}

/** Polite close first, then a hard kill if Chromium lingers past 3 seconds. */
export async function settleBrowser(instance) {
  if (!instance) return
  const child = instance.process?.()
  try {
    const patience = new Promise((wake) => setTimeout(wake, 3000))
    await Promise.race([instance.close().catch(ignore), patience])
  } catch {
    // teardown is best effort
  }
  try { child?.kill('SIGKILL') } catch { /* already exited */ }
}

/** Load an HTML file at a fixed viewport and wait for its canvas to settle. */
export async function openCanvas(browser, htmlFile, size) {
  const tab = await browser.newPage()
  await tab.setViewport({ width: size.width, height: size.height, deviceScaleFactor: 1 })
  await tab.goto(`file://${resolve(htmlFile)}`, { waitUntil: 'load', timeout: 20000 })
  await tab.waitForFunction(() => Boolean(document.querySelector('canvas')), { timeout: 8000 })
  await tab.evaluate(async () => {
    if (document.fonts?.ready) await document.fonts.ready
    await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)))
  }).catch(ignore)
  return tab
}

/** Draw the deterministic frame at `seconds` and give the canvas two repaints. */
export async function seekAndPaint(tab, seconds) {
  await tab.evaluate(async (t) => {
    window.__seek(t)
    await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)))
  }, seconds)
}
