/** Synthetic candidates and an isolated local PostgreSQL schema; no production writes. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { rankHotPool, hotRankOptionsFromEnv, seededRand, type HotCandidate } from '../src/hotRank.ts'
import { buildServer, type ServerDeps } from '../src/index.ts'

const now = Date.parse('2026-12-06T04:00:00Z')
const opts = { ...hotRankOptionsFromEnv(50), now, rand: seededRand(19) }
const candidate = (i: number, hours: number, impressions = 0): HotCandidate => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, authorId: `author-${i}`, placeId: 'place',
  createdAt: new Date(now - hours * 3600_000), impressions, opens: Math.floor(impressions / 3),
  likeCount: 0, commentCount: 0, favoriteCount: 0,
})
const old = Array.from({ length: 90 }, (_, i) => candidate(i + 1, 72 + i, 100))
const fresh = Array.from({ length: 30 }, (_, i) => candidate(i + 100, 1 + i / 10))
const isFresh = (c: HotCandidate) => c.createdAt.getTime() >= now - 48 * 3600_000 && c.createdAt.getTime() <= now
const ranked = rankHotPool([...old, ...fresh], opts).ordered
for (let block = 0; block < 5; block++) {
  for (const slot of [1, 4, 7]) assert(isFresh(ranked[block * 10 + slot]), `missing fresh post at ${block * 10 + slot + 1}`)
}
assert.equal(new Set(ranked.map(c => c.id)).size, 50)
const dataPoorOld = Array.from({ length: 60 }, (_, i) => candidate(i + 200, 100))
assert(!rankHotPool(dataPoorOld, opts).ordered.some(isFresh), 'low exposure alone must not qualify as fresh')
const none = rankHotPool(old, opts).ordered
assert.equal(none.length, 50, 'no new posts: fill with regular hot content')
const sparse = rankHotPool([...old, fresh[0]], opts).ordered
assert.equal(sparse[1].id, fresh[0].id)
assert.equal(sparse.length, 50)
const cold = rankHotPool([...old.map(c => ({ ...c, impressions: 0, opens: 0, likeCount: 20 })), ...fresh], opts).ordered
assert(isFresh(cold[1]) && isFresh(cold[4]) && isFresh(cold[7]), 'cold-start fallback must retain reserved slots')
const bad = { ...candidate(999, 1, 100), opens: 0 }
assert(!rankHotPool([...old, ...fresh, bad], opts).ordered.some(c => c.id === bad.id), 'quality gate still applies')
const boundary = candidate(998, 48)
assert.equal(rankHotPool([...old, boundary], opts).ordered[1].id, boundary.id)
assert.equal(rankHotPool([...old, { ...boundary, createdAt: new Date(boundary.createdAt.getTime() - 1) }], opts).stats.filled.fresh, 0)
for (const size of [1, 2, 5, 10, 50]) assert.equal(rankHotPool([...old, ...fresh], { ...opts, pageSize: size }).ordered.length, size)
const sameAuthor = fresh.map(c => ({ ...c, authorId: 'one-author' }))
const diverse = rankHotPool([...old, ...sameAuthor], opts).ordered
for (let i = 0; i < diverse.length; i += 10) assert(diverse.slice(i, i + 10).filter(c => c.authorId === 'one-author').length <= 2)
const scarce = rankHotPool(sameAuthor.slice(0, 5), opts).ordered
assert.equal(scarce.length, 5, 'scarce content: relax author cap rather than leave holes')
console.log('PASS ranking: 2/5/8 slots, 48h boundary, cold start, quality gate, author diversity and graceful fill')

const url = process.env.HOT_TEST_DATABASE_URL!
assert(url && ['127.0.0.1', 'localhost'].includes(new URL(url).hostname), 'local PostgreSQL required')
const schema = 'hot_test_' + randomUUID().replaceAll('-', '')
const setup = new pg.Pool({ connectionString: url })
await setup.query(`create schema ${schema}`)
const pool = new pg.Pool({ connectionString: url, options: '-c search_path=' + schema })
const app = buildServer({ db: { pool, status: () => ({ ready: true }), noteFailure: () => 'none' },
  defaultAuthorName: '测试', corsOrigins: [], sessionTtlDays: 30, loginCodeHmacKey: 'test-only',
  loginCodeTtlSeconds: 60, loginRequestMax: 5, loginVerifyMaxAttempts: 2, loginWindowSeconds: 60,
  devSink: {}, smsSender: { configured: false } } as unknown as ServerDeps)
const freshIds = new Set<string>()
try {
  await pool.query(`
    create table users(id uuid, display_name text, avatar_media_id uuid);
    create table places(id uuid, latitude numeric, longitude numeric);
    create table posts(id uuid primary key, author_id uuid, author_name text, body text, title text, place text,
      created_at timestamptz, status text, place_id uuid, image_mode text default 'photo',
      is_anonymous boolean default false, allow_anonymous_comments boolean default true, open_count integer default 0);
    create table likes(post_id uuid,user_id uuid);
    create table favorites(post_id uuid,user_id uuid);
    create table comments(post_id uuid,status text);
    create table post_media(post_id uuid,media_id uuid,purpose text,position integer);
    create table media(id uuid,scope text,mime text,width integer,height integer,duration_ms integer);
    create table post_daily_stats(post_id uuid,day date,impressions integer,opens integer);
  `)
  // More than one 300-post pool, enough fresh candidates for later pages too.
  for (let i = 0; i < 370; i++) {
    const id = randomUUID(), isNew = i < 110
    if (isNew) freshIds.add(id)
    await pool.query(`insert into posts(id,author_id,author_name,body,created_at,status)
      values($1,$2,'测试作者',$3,now()-$4::interval,'published')`, [id, randomUUID(), 'synthetic-' + i, isNew ? `${i + 1} minutes` : `${72 + i / 10} hours`])
    await pool.query('insert into post_daily_stats values($1,current_date,$2,$3)', [id, isNew ? 0 : 100, isNew ? 0 : 30])
  }
  const request = async (sort: string, cursor?: string) => {
    const r = await app.inject({ method: 'GET', url: '/api/posts?paginate=1&sort=' + sort + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '') })
    assert.equal(r.statusCode, 200, r.body)
    return r.json() as { items: Array<{ id: string; createdAt: string }>; nextCursor: string | null }
  }
  const first = await request('hot')
  assert(first.nextCursor && first.nextCursor.length < 7800, 'cursor fits standard request-line limits')
  const second = await request('hot', first.nextCursor!)
  for (const page of [first, second]) {
    assert.equal(page.items.length, 50)
    for (const slot of [1, 4, 7]) assert(freshIds.has(page.items[slot].id), 'later pages must keep fresh slots')
  }
  const replay = await request('hot', first.nextCursor!)
  assert.deepEqual(replay.items.map(p => p.id), second.items.map(p => p.id), 'cursor preserves sampled order')
  const seen = new Set(first.items.map(p => p.id))
  let page = second, requests = 1
  while (true) {
    for (const p of page.items) { assert(!seen.has(p.id), 'duplicate across pages'); seen.add(p.id) }
    if (!page.nextCursor) break
    assert(++requests < 20, 'pagination must terminate')
    page = await request('hot', page.nextCursor)
  }
  assert.equal(seen.size, 370, 'continue into older candidate pools without losing posts')
  // Snapshot IDs are not authorization: changed visibility must be rechecked in SQL.
  await pool.query("update posts set status='deleted' where id=$1", [second.items[0].id])
  const afterDelete = await request('hot', first.nextCursor!)
  assert(!afterDelete.items.some(p => p.id === second.items[0].id))
  const latest = await request('latest')
  assert(latest.items.every((p, i) => !i || Date.parse(latest.items[i - 1].createdAt) >= Date.parse(p.createdAt)))
  const decoded = JSON.parse(Buffer.from(first.nextCursor!, 'base64url').toString())
  const packed = Buffer.from(decoded.hot, 'base64url')
  const duplicate = Buffer.concat([packed.subarray(0, 16), packed.subarray(0, 16)]).toString('base64url')
  for (const invalid of [{ ...decoded, hot: ['bad'] }, { ...decoded, hot: 'bad' }, { ...decoded, hot: duplicate },
    { ...decoded, hot: Buffer.alloc(301 * 16).toString('base64url') }]) {
    const cursor = Buffer.from(JSON.stringify(invalid)).toString('base64url')
    assert.equal((await app.inject({ method: 'GET', url: '/api/posts?paginate=1&sort=hot&cursor=' + cursor })).statusCode, 400)
  }
  const legacy = Buffer.from(JSON.stringify({ time: null, id: null, exclude: first.items.map(p => p.id) })).toString('base64url')
  assert((await request('hot', legacy)).items.every(p => !first.items.some(f => f.id === p.id)))
  console.log('PASS PostgreSQL/API: fresh slots on page 2, stable cursor, 370 unique posts, deleted visibility, latest, cursor validation and legacy cursor')
} finally {
  await app.close(); await pool.end()
  await setup.query(`drop schema ${schema} cascade`); await setup.end()
}
