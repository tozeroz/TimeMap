import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readdirSync, existsSync } from 'node:fs'
import { evidence, save, playwright } from './repro-support.mjs'

const destination = process.env.OPERATIONS_EVIDENCE_DIR || evidence

const base = 'https://8.148.156.146'
const checks = []
async function check(path, status = 200) {
  const start = performance.now()
  const r = await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(15000) })
  assert.equal(r.status, status, path)
  const text = await r.text()
  checks.push({ path, status: r.status, responseMs: Math.round(performance.now() - start) })
  return text
}
let browser
const result = { source: 'read-only production HTTPS requests and browser inspection', base, checks }
try {
  const redirect = await fetch('http://8.148.156.146/', { redirect: 'manual', signal: AbortSignal.timeout(15000) })
  assert.equal(redirect.status, 301)
  result.httpRedirect = { status: redirect.status, location: redirect.headers.get('location') }
  const html = await check('/')
  assert(html.includes('id="root"') && html.includes('type="module"'))
  result.buildId = (await check('/build-id.txt')).trim()
  result.health = JSON.parse(await check('/api/health'))
  result.ready = JSON.parse(await check('/api/ready'))
  assert.equal(result.ready.status, 'ready'); assert.equal(result.ready.db, 'up')
  result.apkRelease = JSON.parse(await check('/api/app/release'))
  for (const path of ['/api/map/places', '/api/posts', '/api/activities', '/api/projects']) {
    const value = JSON.parse(await check(path))
    // Retain aggregate counts only; do not export user content or account details.
    checks.at(-1).itemCount = Array.isArray(value) ? value.length : Array.isArray(value.items) ? value.items.length : null
  }
  await check('/api/admin/user-stats', 401)
  for (const asset of [...html.matchAll(/(?:src|href)="([^" ]+\.(?:js|css))"/g)].map(m => new URL(m[1], base + '/').pathname)) await check(asset)
  const { chromium } = playwright()
  const cache = join(process.env.USERPROFILE, 'AppData/Local/ms-playwright')
  const installed = existsSync(cache) ? readdirSync(cache).filter(x => /^chromium-/.test(x)).sort().reverse()[0] : undefined
  browser = await chromium.launch({ headless: true,
    executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || (installed ? join(cache, installed, 'chrome-win64/chrome.exe') : undefined) })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  await page.route('**/*', route => {
    // Public page inspection only: prevent impression/open/analytics writes.
    if (!['GET', 'HEAD'].includes(route.request().method())) return route.abort()
    return route.continue()
  })
  await page.goto(base + '/#/map', { waitUntil: 'networkidle', timeout: 30000 })
  assert(await page.locator('#root').innerText(), 'App must mount')
  result.browser = { viewport: '390x844', mounted: true, pageErrors: errors, screenshot: 'public-map-390.png' }
  // Show the running map without retaining user-post text in the screenshot.
  await page.addStyleTag({ content: '.rm__card,.md-sheet,.map-discovery-lite .md-sheet {visibility:hidden!important}' })
  await page.screenshot({ path: join(destination, 'public-map-390.png') })
  assert.deepEqual(errors, [])
  console.log(JSON.stringify(result))
} finally { save('public-operation.json', result, destination); await browser?.close() }
