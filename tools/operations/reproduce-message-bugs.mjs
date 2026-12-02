// Full tracked app snapshots, intercepted API fixtures, no requests to production.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { baseline, root, evidence, snapshot, save, playwright, packageVersions } from './repro-support.mjs'

const { createServer } = await import(pathToFileURL(join(root, 'app/node_modules/vite/dist/node/index.js')))
const { chromium } = playwright()
const cache = join(process.env.USERPROFILE, 'AppData/Local/ms-playwright')
const installed = existsSync(cache) ? readdirSync(cache).filter(x => /^chromium-/.test(x)).sort().reverse()[0] : undefined
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH || (installed ? join(cache, installed, 'chrome-win64/chrome.exe') : undefined)
const browser = await chromium.launch({ headless: true, executablePath })
const results = []
async function run(test, ref, expectedPass, strict = true) {
  const { dir, commit } = snapshot(ref)
  const appRoot = join(dir, 'app')
  const server = await createServer({ root: appRoot, configFile: join(appRoot, 'vite.config.ts'),
    logLevel: 'error', server: { host: '127.0.0.1', port: 5197, strictPort: true },
    plugins: strict ? [] : [{ name: 'production-like-single-mount', enforce: 'pre',
      load(id) { if (id.replaceAll('\\', '/').endsWith('/src/main.tsx')) return readFileSync(id, 'utf8').replace(/<\/?StrictMode>/g, '') } }],
  })
  let context
  try {
    await server.listen()
    context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const page = await context.newPage()
    page.setDefaultTimeout(2500)
    let reads = 0, requests = 0, read = false
    const through = '2026-11-30T00:00:00Z'
    const errors = []
    page.on('pageerror', err => errors.push(err.message))
    await page.addInitScript(() => localStorage.setItem('campus.demo.session.v1', JSON.stringify({
      token: 'operations-fixture-only', expiresAt: '2099-01-01', user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000099', role: 'student' },
    })))
    await page.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.pathname.startsWith('/api/')) {
        let json = { items: [] }
        if (url.pathname === '/api/inbox') {
          requests++
          await new Promise(r => setTimeout(r, 80))
          json = { through, counts: { likes: read ? 0 : 2, favorites: 0, comments: 0 },
            items: [{ id: 'event1', category: 'likes', actor: '测试同学', action: '赞了你的帖子', preview: 'fixture',
              postId: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001', createdAt: through, unread: !read }], announcements: [], threads: [] }
        } else if (url.pathname === '/api/inbox/read') {
          reads++; read = true; json = { ok: true }
        } else if (url.pathname === '/api/auth/me') json = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000099', role: 'student', displayName: '测试同学' }
        return route.fulfill({ json })
      }
      if (url.origin === 'http://127.0.0.1:5197') return route.continue()
      return route.abort()
    })
    let passed = false, failure = null, reachedBehaviourCheck = false, unreadBadgesAfterReturn = null
    try {
      if (test === 'TC-MSG-NAV') {
        await page.goto('http://127.0.0.1:5197/#/me')
        await page.getByRole('button', { name: '消息', exact: true }).click()
        for (let round = 0; round < 2; round++) {
          for (const category of ['点赞', '收藏', '评论和@', '应用公告']) {
            await page.getByRole('button', { name: category, exact: category !== '应用公告' }).click()
            await page.waitForURL(/category=/)
            await page.getByRole('button', { name: '返回消息', exact: true }).click()
            await page.waitForURL('**/#/message')
          }
          reachedBehaviourCheck = true
          await page.getByRole('button', { name: '关闭', exact: true }).click()
          await page.waitForURL('**/#/me')
          if (round === 0) await page.getByRole('button', { name: '消息', exact: true }).click()
        }
        passed = new URL(page.url()).hash === '#/me'
      } else if (test === 'TC-MSG-LOAD') {
        await page.goto('http://127.0.0.1:5197/#/message')
        await page.waitForResponse(response => new URL(response.url()).pathname === '/api/inbox')
        reachedBehaviourCheck = true
        await page.locator('[aria-label="全部标记已读"]:enabled').waitFor()
        passed = true
      } else {
        await page.goto('http://127.0.0.1:5197/#/message')
        await page.locator('[aria-label="全部标记已读"]:enabled').waitFor()
        await page.locator('.inbox__shortcut').first().click()
        await page.getByText('赞了你的帖子', { exact: true }).waitFor()
        reachedBehaviourCheck = true
        for (let i = 0; i < 20 && reads === 0; i++) await new Promise(r => setTimeout(r, 50))
        await page.getByRole('button', { name: '返回消息', exact: true }).click()
        await page.waitForURL('**/#/message')
        await page.locator('[aria-label="全部标记已读"]:enabled').waitFor()
        unreadBadgesAfterReturn = await page.locator('.inbox__badge').count()
        passed = reads > 0 && read && unreadBadgesAfterReturn === 0
      }
    } catch (err) { failure = err.message.split('\n').slice(0, 4).join('\n') }
    const image = `${test}-${expectedPass ? 'after' : 'before'}.png`
    await page.screenshot({ path: join(evidence, image), fullPage: true })
    const row = { test, ref, commit, strictMode: strict, expectedPass, passed, failure,
      observedHash: new URL(page.url()).hash, inboxRequests: requests, markReadRequests: reads,
      unreadBadgesAfterReturn, pageErrors: errors, screenshot: image }
    results.push(row)
    console.log(JSON.stringify(row))
    assert.equal(errors.length, 0, 'Unexpected runtime error invalidates a behavioural reproduction')
    assert(reachedBehaviourCheck, 'Test setup did not reach the target behaviour; this is not BUG evidence')
    assert.equal(passed, expectedPass, `${test}: baseline/repaired behaviour differs from expectation`)
  } finally { await context?.close(); await server.close() }
}
try {
  await run('TC-MSG-NAV', '65601fe^', false)
  await run('TC-MSG-NAV', baseline, true)
  await run('TC-MSG-LOAD', '97eb51f^', false)
  await run('TC-MSG-LOAD', baseline, true)
  await run('TC-MSG-READ', '97eb51f^', false, false)
  await run('TC-MSG-READ', baseline, true, false)
} finally {
  save('message-reproduction.json', { dependencies: packageVersions(), results })
  await browser.close()
}
