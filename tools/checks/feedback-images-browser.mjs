/** Built UI, mocked uploads/feedback only; no remote writes. */
import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { existsSync, readdirSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
const require = createRequire(import.meta.url)
const bundled = join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || (existsSync(bundled) ? bundled : 'playwright'))
const browserRoot = join(homedir(), 'AppData/Local/ms-playwright')
const installed = readdirSync(browserRoot).filter(n => /^chromium-/.test(n)).sort().reverse()[0]
const origin = 'http://127.0.0.1:5193'
const dev = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5193', '--strictPort'], { cwd: 'app', windowsHide: true, stdio: 'ignore' })
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jzFoAAAAASUVORK5CYII=', 'base64')
const file = name => ({ name, mimeType: 'image/png', buffer: png })
const mediaIds = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333']
let browser
try {
  for (let i = 0; i < 40; i++) { try { if ((await fetch(origin)).ok) break } catch {} await new Promise(resolve => setTimeout(resolve, 250)) }
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || join(browserRoot, installed, 'chrome-win64/chrome.exe') })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const user = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', displayName: '测试同学', role: 'admin' }
  await page.addInitScript(user => localStorage.setItem('campus.demo.session.v1', JSON.stringify({ token: 'feedback-test', expiresAt: new Date(Date.now() + 3600000).toISOString(), user })), user)
  const uploadKeys = [], submitted = [], privateRequests = []
  let failSecond = true
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const reply = (json, status = 200) => route.fulfill({ json, status, headers })
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path === '/api/media' && request.method() === 'POST') {
      const body = request.postDataBuffer().toString('latin1')
      assert.match(body, /name="purpose"\r\n\r\nfeedback/)
      assert(request.headers().authorization)
      const key = body.match(/name="uploadRequestId"\r\n\r\n([^\r]+)/)[1]
      const name = body.match(/filename="([^"]+)"/)[1]
      uploadKeys.push({ key, name })
      if (name === 'two.png' && failSecond) { failSecond = false; return reply({ error: 'unavailable' }, 503) }
      return reply({ id: mediaIds[name === 'one.png' ? 0 : name === 'two.png' ? 1 : 2], scope: 'private', mime: 'image/png' }, 201)
    }
    if (path === '/api/feedback' && request.method() === 'POST') { submitted.push(request.postDataJSON()); return reply({ id: 'feedback-test', status: 'open' }, 201) }
    if (path === '/api/admin/feedback') return reply({ items: [{ id: 'feedback-test', category: 'bug', content: '页面按钮点不了，请查看截图', images: mediaIds.map(id => ({ id })), contact: null, pageContext: '#/me', appVersion: '1.4.4', status: 'open', adminNote: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), submitter: user }], counts: { open: 1 } })
    if (path.startsWith('/api/media/')) {
      privateRequests.push(request.headers().authorization)
      return route.fulfill({ contentType: 'image/png', body: png, headers })
    }
    if (path === '/api/users/me' || path === '/api/me') return reply(user)
    return reply({ items: [], counts: {} })
  })
  await page.goto(origin + '/#/feedback')
  const input = page.getByLabel('选择反馈图片')
  await input.setInputFiles([file('one.png'), file('two.png'), file('three.png'), file('four.png')])
  await page.getByText('最多添加 3 张图片，请减少选择数量。', { exact: true }).waitFor()
  assert.equal(await page.locator('.fb__imageTile').count(), 0)
  await input.setInputFiles({ name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('no image') })
  await page.getByText('请选择 5 MB 以内的 JPG、PNG 或 WebP 图片。', { exact: true }).waitFor()
  await input.setInputFiles([file('one.png'), file('two.png'), file('three.png')])
  assert.equal(await page.locator('.fb__imageTile').count(), 3)
  await page.getByRole('button', { name: '移除第 3 张图片' }).click()
  assert.equal(await page.locator('.fb__imageTile').count(), 2)
  await input.setInputFiles(file('three.png'))
  await page.getByLabel('具体说说').fill('页面按钮点不了，请查看截图')
  mkdirSync('output/feedback-images', { recursive: true })
  await page.screenshot({ path: 'output/feedback-images/form.png', fullPage: true })
  await page.getByRole('button', { name: '提交给管理员', exact: true }).click()
  await page.getByText('第 2 张图片上传失败', { exact: false }).waitFor()
  assert.equal(submitted.length, 0, 'Must not submit feedback with a missing upload')
  assert.equal(await page.getByLabel('具体说说').inputValue(), '页面按钮点不了，请查看截图')
  await page.getByRole('button', { name: '提交给管理员', exact: true }).click()
  await page.getByText('已收到，谢谢！', { exact: true }).waitFor()
  assert.deepEqual(submitted[0].mediaIds, mediaIds)
  assert.equal(uploadKeys.filter(item => item.name === 'one.png').length, 1, 'Reuse successful uploads on retry')
  assert.equal(new Set(uploadKeys.filter(item => item.name === 'two.png').map(item => item.key)).size, 1, 'Retry must preserve upload idempotency key')
  await page.getByRole('button', { name: '再提一条', exact: true }).click()
  assert.equal(await page.locator('.fb__imageTile').count(), 0)
  await page.getByLabel('具体说说').fill('没有截图的反馈也可以提交')
  await page.getByRole('button', { name: '提交给管理员', exact: true }).click()
  await page.getByText('已收到，谢谢！', { exact: true }).waitFor()
  assert.deepEqual(submitted[1].mediaIds, [])
  await page.goto(origin + '/#/admin?panel=feedback')
  await page.getByRole('button', { name: '查看反馈图片 1', exact: true }).waitFor()
  assert(privateRequests.length >= 1 && privateRequests.every(value => value === 'Bearer feedback-test'))
  await page.getByRole('button', { name: '查看反馈图片 1', exact: true }).click()
  await page.getByRole('dialog', { name: '反馈图片 1 预览' }).waitFor()
  await page.getByRole('button', { name: '关闭图片预览' }).click()
  await page.screenshot({ path: 'output/feedback-images/admin.png' })
  console.log('PASS feedback images UI: limits/types, previews/removal, upload failures/retry/idempotency, ordered submit, text-only and authenticated admin image preview')
} finally { await browser?.close(); dev.kill() }
