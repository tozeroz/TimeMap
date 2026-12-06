// Read-only public checks. Keep post content, account IDs and cursors out of evidence.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const base = 'https://8.148.156.146'
const out = process.env.OPERATIONS_EVIDENCE_DIR
assert(out, 'Set OPERATIONS_EVIDENCE_DIR')
async function page(cursor) {
  const url = new URL('/api/posts', base)
  url.searchParams.set('sort', 'hot'); url.searchParams.set('paginate', '1')
  if (cursor) url.searchParams.set('cursor', cursor)
  assert(url.href.length < 8192, 'public request fits standard request-line limits')
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) })
  assert.equal(r.status, 200)
  const data = await r.json()
  assert(Array.isArray(data.items))
  return data
}
const first = await page()
const fresh = p => Date.now() - Date.parse(p.createdAt) >= 0 && Date.now() - Date.parse(p.createdAt) <= 48 * 3600000
const result = { capturedAt: new Date().toISOString(), source: 'public GET only; no impression/open writes',
  firstPageCount: first.items.length, fresh48hOnFirstPage: first.items.filter(fresh).length,
  fresh48hInFirstTen: first.items.slice(0, 10).filter(fresh).length, checkedSecondPage: false }
if (first.nextCursor) {
  const decoded = JSON.parse(Buffer.from(first.nextCursor, 'base64url').toString())
  assert.equal(typeof decoded.hot, 'string', 'ranked snapshot cursor is active')
  const second = await page(first.nextCursor)
  const seen = new Set(first.items.map(p => p.id))
  assert(second.items.every(p => !seen.has(p.id)), 'no duplicates between first two pages')
  const replay = await page(first.nextCursor)
  assert.deepEqual(replay.items.map(p => p.id), second.items.map(p => p.id), 'cursor order remains stable')
  Object.assign(result, { checkedSecondPage: true, secondPageCount: second.items.length,
    noDuplicates: true, stableCursor: true, cursorLength: first.nextCursor.length })
}
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'hot-public-operation.json'), JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result))
