import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { join, resolve, relative } from 'node:path'
import { existsSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { root, playwright, git } from './repro-support.mjs'

const out = join(root, 'docs/test/operations/evidence/2026-12-03')
mkdirSync(out, { recursive: true })
const { createServer } = await import(pathToFileURL(join(root, 'app/node_modules/vite/dist/node/index.js')))
const fixture = '/@fs/' + resolve(root, 'tools/checks/fixtures/user-feedback.tsx').replaceAll('\\', '/')
const mode = process.env.FEEDBACK_TEST_MODE || 'before'
const selected = process.env.FEEDBACK_TEST_CASE || 'all'
const outputSuffix = selected === 'all' ? mode : `${selected}-${mode}`
const beforeRef = process.env.FEEDBACK_SOURCE_REF || '9c29acaf9feb05aee1e3061b1cb655b9a23bb3fd'
const replayPaths = new Set(['app/src/native/AmapMap.tsx', 'app/src/native/RealMap.tsx', 'app/src/native/realmaps.css',
  'app/src/components/PostReader.tsx', 'app/src/components/postreader.css', 'app/src/screens/FeedbackScreen.tsx', 'app/src/screens/feedback.css'])
const server = await createServer({ root: join(root, 'app'), configFile: join(root, 'app/vite.config.ts'),
  server: { host: '127.0.0.1', port: 5198, strictPort: true, fs: { allow: [root] } }, logLevel: 'error',
  plugins: [{ name: 'feedback-historical-source', enforce: 'pre', load(id) {
    const path = relative(root, id.split('?')[0]).replaceAll('\\', '/')
    if (mode === 'before' && replayPaths.has(path)) return git('show', `${beforeRef}:${path}`)
  } }, { name: 'feedback-fixture', configureServer(s) {
    s.middlewares.use('/feedback-fixture.html', async (req, res, next) => {
      try {
        const html = await s.transformIndexHtml('/feedback-fixture.html', `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"/></head><body><div id="root"></div><script type="module" src="${fixture}"></script></body></html>`)
        res.setHeader('Content-Type', 'text/html'); res.end(html)
      } catch (err) { next(err) }
    })
  } }],
})
const { chromium } = playwright()
const cache = join(process.env.USERPROFILE, 'AppData/Local/ms-playwright')
const installed = existsSync(cache) ? readdirSync(cache).filter(x => /^chromium-/.test(x)).sort().reverse()[0] : undefined
let browser
const results = []
try {
  await server.listen()
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || (installed ? join(cache, installed, 'chrome-win64/chrome.exe') : undefined) })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.on('pageerror', err => console.error('FIXTURE_PAGE_ERROR: ' + err.message))
  page.on('console', msg => { if (msg.type() === 'error') console.error('FIXTURE_CONSOLE_ERROR: ' + msg.text()) })
  page.setDefaultTimeout(10000)
  await page.addInitScript(() => localStorage.setItem('campus.demo.session.v1', JSON.stringify({ token: 'local-fixture', expiresAt: '2099-01-01', user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000099', role: 'student' } })))
  let feedbackSubmissions = 0
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    if (path === '/api/feedback' && route.request().method() === 'POST') feedbackSubmissions++
    return route.fulfill({ json: { items: [] } })
  })
  if (selected === 'all' || selected === 'comment') {
    await page.goto('http://127.0.0.1:5198/feedback-fixture.html?case=reader')
    await page.screenshot({ path: join(root, '.local/operations-feedback-20261203/fixture-debug.png') })
    await page.locator('.reader__write').click()
    const input = page.locator('.reader__draft textarea')
    await input.fill('一行评论')
    const single = await input.evaluate(el => el.clientHeight)
    await input.fill('第一行\n第二行\n第三行\n第四行')
    const multiline = await input.evaluate(el => ({ height: el.clientHeight, scroll: el.scrollHeight }))
    const row = { test: 'FB-007-COMMENT-GROW', single, multiline, passed: multiline.height > single }
    results.push(row)
    await page.screenshot({ path: join(out, `comment-${outputSuffix}.png`) })
    assert.equal(row.passed, mode === 'after', JSON.stringify(row))
    if (mode === 'after') {
      await input.fill('第一行\n第二行\n第三行')
      const three = await input.evaluate(el => ({ height: el.clientHeight, scroll: el.scrollHeight, line: parseFloat(getComputedStyle(el).lineHeight) }))
      assert.equal(three.height, three.line * 3)
      assert.equal(three.scroll, three.height, 'three complete lines must fit without scrolling')
      await page.screenshot({ path: join(out, `comment-three-lines-${outputSuffix}.png`) })
      await input.fill('第一行\n第二行\n第三行\n第四行')
      assert.equal(await input.evaluate(el => el.clientHeight), three.height)
      assert(await input.evaluate(el => el.scrollHeight > el.clientHeight))
      await input.fill(Array.from({ length: 15 }, (_, i) => `第${i}行`).join('\n'))
      const bounded = await input.evaluate(el => ({ height: el.clientHeight, scroll: el.scrollHeight, overflow: getComputedStyle(el).overflowY }))
      assert.equal(bounded.height, three.height)
      assert(bounded.scroll > bounded.height && bounded.overflow === 'auto')
      const scroll = await input.evaluate(el => {
        el.scrollTop = 0
        const top = el.scrollTop
        el.scrollTop = el.scrollHeight
        const bottom = el.scrollTop
        el.scrollTop = 0
        return { top, bottom, backToTop: el.scrollTop }
      })
      assert(scroll.bottom > scroll.top && scroll.backToTop === 0)
      await input.fill('这是一段没有手动换行的长评论文字'.repeat(20))
      assert(await input.evaluate(el => el.clientHeight === 72 && el.scrollHeight > el.clientHeight))
      await input.fill('短评')
      assert.equal(await input.evaluate(el => el.clientHeight), single)
      await page.getByRole('button', { name: '发送', exact: true }).click()
      await page.waitForFunction(() => document.querySelector('.reader__draft textarea')?.value === '')
      assert.equal(await input.evaluate(el => el.clientHeight), single)
      results.push({ test: 'FB-007-COMMENT-RESET-LIMIT', ...bounded, three, scrollPosition: scroll, wrappedTextScrolls: true, passed: true })
    }
  }
  if (selected === 'all' || selected === 'feedback') {
    await page.goto('http://127.0.0.1:5198/feedback-fixture.html?case=feedback')
    const text = page.getByLabel('具体说说', { exact: false })
    await text.fill('反馈表单本地测试内容')
    await text.focus()
    const done = page.getByRole('button', { name: '完成填写并收起键盘' })
    const present = await done.count() > 0
    results.push({ test: 'FB-008-FINISH-ENTRY', passed: present })
    assert.equal(present, mode === 'after')
    if (present) {
      await done.click()
      assert(await text.evaluate(el => document.activeElement !== el))
      assert.equal(await text.inputValue(), '反馈表单本地测试内容')
      assert.equal(feedbackSubmissions, 0, 'Finish writing must not submit the feedback')
      results.push({ test: 'FB-008-BLUR-PRESERVE-NO-SUBMIT', passed: true })
    }
    await page.screenshot({ path: join(out, `feedback-finish-${mode}.png`) })
  }
  if (selected === 'all' || selected === 'map') {
    for (const provider of ['amap', 'raster']) {
      await page.goto(`http://127.0.0.1:5198/feedback-fixture.html?case=map-${provider}`)
      await page.waitForFunction(() => window.feedbackMap && document.querySelector('.rm__pin'), { timeout: 30000 })
      const measurements = []
      for (const [zoom, collapsed] of [[16, false], [12, true], [16, false]]) {
        await page.evaluate(({ zoom, collapsed }) => {
          window.feedbackMap.setView(39.951, 116.342, zoom, false)
          document.querySelectorAll('.rm').forEach(el => el.classList.toggle('rm--collapsed', collapsed))
        }, { zoom, collapsed })
        await page.waitForTimeout(350)
        measurements.push(...await page.evaluate(() => window.feedbackMarkers.map(marker => {
          const el = document.querySelector(`.rm[data-place-id="${marker.placeId}"]`)
          const host = document.querySelector('.realmaps').getBoundingClientRect(), pin = el.querySelector('.rm__pin').getBoundingClientRect()
          const p = window.feedbackMap.project(marker.lat, marker.lng)
          return { marker: marker.placeId, zoom: window.feedbackMap.getZoom(), collapsed: el.classList.contains('rm--collapsed'),
            dx: Math.round((pin.left + pin.width / 2 - host.left - p.x) * 100) / 100,
            dy: Math.round((pin.bottom - host.top - p.y) * 100) / 100 }
        })))
      }
      const passed = measurements.every(m => Math.abs(m.dx) < 2 && Math.abs(m.dy) < 2)
      results.push({ test: `FB-006-ANCHOR-${provider}`, measurements, passed })
      await page.screenshot({ path: join(out, `map-${provider}-${mode}.png`) })
      // Measurement probe first; expectations are asserted once the actual cause is established.
      if (mode === 'after') {
        assert(passed, JSON.stringify(results.at(-1)))
        const card = await page.locator('.rm[data-place-id="fixture-place"] .rm__card').boundingBox()
        assert(card)
        await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2)
        const clicks = await page.evaluate(() => window.feedbackClicks)
        assert.equal(clicks.length, 1)
        assert.deepEqual(clicks[0], { placeId: 'fixture-place', postId: 'fixture-post' })
        results.at(-1).postClickPreserved = true
      }
    }
  }
} finally {
  writeFileSync(join(out, `feedback-browser-${outputSuffix}.json`), JSON.stringify({ capturedAt: new Date().toISOString(), sourceCommit: git('rev-parse', 'HEAD'),
    workingTree: git('status', '--short'), sourceReplay: mode === 'before' ? { ref: beforeRef, paths: [...replayPaths] } : null, mode, results }, null, 2) + '\n')
  console.log(JSON.stringify(results))
  await browser?.close(); await server.close()
}
