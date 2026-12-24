// Headless-Chromium session helpers shared by video-render.mjs and
// video-preview.mjs: launch, open an animation page, seek to a frame, tear down.
import { resolve } from 'node:path'
import chromium from 'puppeteer-core'

const DEFAULT_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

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
    executablePath: process.env.CHROME_PATH || DEFAULT_CHROME,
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
