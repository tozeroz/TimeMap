/** Built frontend with mocked release/APK responses; never downloads a production APK. */
import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { existsSync, readdirSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'

const require = createRequire(import.meta.url)
const bundled = join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || (existsSync(bundled) ? bundled : 'playwright'))
const browserRoot = join(homedir(), 'AppData/Local/ms-playwright')
const installed = existsSync(browserRoot) ? readdirSync(browserRoot).filter(n => /^chromium-/.test(n)).sort().reverse()[0] : undefined
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH || (installed ? join(browserRoot, installed, 'chrome-win64/chrome.exe') : undefined)
const origin = 'http://127.0.0.1:5191'
const dev = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5191', '--strictPort'], { cwd: 'app', windowsHide: true, stdio: 'ignore' })
const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36'
const release = { configured: true, latestVersion: '1.4.3', apkUrl: origin + '/download/test.apk' }
let browser
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(origin)).ok) break } catch {} await new Promise(r => setTimeout(r, 250)) }
  browser = await chromium.launch({ headless: true, executablePath })
  async function open(options = {}, state = 'ready') {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: android, ...options })
    const page = await context.newPage()
    let currentState = state
    await page.route('**/api/**', route => {
      if (route.request().url().includes('/api/app/release')) return route.fulfill(currentState === 'error' ? { status: 503, json: { error: 'unavailable' } } : { json: currentState === 'empty' ? { configured: false } : release })
      return route.fulfill({ json: { items: [] } })
    })
    await page.route('**/download/test.apk', route => route.fulfill({
      headers: { 'access-control-allow-origin': '*', 'content-length': '10485760', 'content-disposition': 'attachment; filename="test.apk"', 'content-type': 'application/vnd.android.package-archive' },
      body: route.request().method() === 'HEAD' ? '' : 'test fixture',
    }))
    await page.goto(origin + '/#/me')
    await page.getByRole('button', { name: '菜单', exact: true }).click()
    const labels = await page.locator('.drawer__item').allTextContents()
    assert.equal(labels.indexOf('下载 App'), labels.indexOf('版本信息') + 1)
    await page.getByRole('button', { name: '下载 App', exact: true }).click()
    await page.locator('dialog[open]').waitFor()
    assert.equal(await page.locator('.drawer').count(), 0)
    return { page, context, setState: value => { currentState = value } }
  }

  const mobile = await open()
  await mobile.page.getByRole('link', { name: '下载安卓安装包' }).waitFor()
  await mobile.page.getByText('v1.4.3 · 10.0 MB', { exact: true }).waitFor()
  assert(await mobile.page.locator('.app-download__logo').evaluate(img => img.complete && img.naturalWidth > 0))
  mkdirSync('output/app-download', { recursive: true })
  await mobile.page.screenshot({ path: 'output/app-download/android.png' })
  const download = mobile.page.waitForEvent('download')
  await mobile.page.getByRole('link', { name: '下载安卓安装包' }).click()
  assert.equal((await download).url(), release.apkUrl)
  await mobile.page.getByRole('heading', { name: '下载 TimeMap' }).click()
  assert.equal(await mobile.page.locator('dialog[open]').count(), 1, 'Clicking dialog content must not close it')
  await mobile.page.keyboard.press('Escape')
  await mobile.page.locator('.app-download').waitFor({ state: 'detached' })
  assert.equal(await mobile.page.getByRole('button', { name: '菜单', exact: true }).evaluate(button => button === document.activeElement), true)
  await mobile.context.close()

  for (const [state, text] of [['error', '版本信息加载失败，请重试。'], ['empty', '安装包暂未提供']]) {
    const test = await open({}, state)
    await test.page.getByText(text, { exact: true }).waitFor()
    assert.equal(await test.page.getByRole('link', { name: '下载安卓安装包' }).count(), 0)
    if (state === 'error') {
      test.setState('ready')
      await test.page.getByRole('button', { name: '重新加载' }).click()
      await test.page.getByRole('link', { name: '下载安卓安装包' }).waitFor()
    }
    await test.context.close()
  }
  for (const [userAgent, text] of [['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', '暂仅提供安卓安装包'], [android + ' MicroMessenger/8.0', '请点击微信右上角']]) {
    const test = await open({ userAgent })
    await test.page.getByText(text, { exact: false }).waitFor()
    assert.equal(await test.page.getByRole('link', { name: '下载安卓安装包' }).count(), 0)
    await test.context.close()
  }
  const desktop = await open({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false, userAgent: 'Mozilla/5.0 Windows Chrome/130.0' })
  await desktop.page.getByRole('img', { name: '手机扫码打开下载页' }).waitFor()
  await desktop.page.addScriptTag({ path: resolve('app/node_modules/jsqr/dist/jsQR.js') })
  const decoded = await desktop.page.evaluate(async () => {
    const svg = document.querySelector('.app-download__qr svg')
    const img = new Image()
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg))
    await img.decode()
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 400
    const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0, 400, 400)
    return window.jsQR(ctx.getImageData(0, 0, 400, 400).data, 400, 400)?.data
  })
  assert.equal(decoded, origin + '/#/me?download=1')
  await desktop.page.screenshot({ path: 'output/app-download/desktop.png' })
  await desktop.page.mouse.click(10, 10)
  await desktop.page.locator('.app-download').waitFor({ state: 'detached' })
  await desktop.context.close()

  const small = await open({ viewport: { width: 320, height: 568 } })
  await small.page.getByRole('link', { name: '下载安卓安装包' }).waitFor()
  const rect = await small.page.locator('.app-download').boundingBox()
  assert(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 320 && rect.y + rect.height <= 568)
  await small.page.goto(origin + '/#/me?download=1')
  await small.page.reload()
  await small.page.locator('dialog[open]').waitFor()
  await small.context.close()

  const native = await browser.newPage()
  await native.route('**/api/**', route => route.fulfill({ json: { items: [] } }))
  // The native shell uses localhost; this is the platform module's stable native signal.
  await native.goto(origin.replace('127.0.0.1', 'localhost') + '/#/me')
  await native.getByRole('button', { name: '菜单', exact: true }).click()
  assert.equal(await native.getByRole('button', { name: '下载 App', exact: true }).count(), 0)
  console.log('PASS download: menu order, real icon, version/size, APK handoff, close/focus, errors/retry, iOS/WeChat, decodable QR/deep link, small screen and native hiding')
} finally { await browser?.close(); dev.kill() }
