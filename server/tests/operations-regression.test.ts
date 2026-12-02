/** Local PostgreSQL only. This worker is bundled against a selected historical source snapshot. */
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import pg from 'pg'
import { buildServer, type ServerDeps } from '../src/index.ts'

const url = process.env.PROFILE_TEST_DATABASE_URL
assert(url && ['localhost', '127.0.0.1'].includes(new URL(url).hostname), 'Local test database required')
const test = process.env.OPERATIONS_CASE!
const expectedPass = process.env.OPERATIONS_EXPECT_PASS === '1'
const schema = `operations_${randomUUID().replaceAll('-', '')}`
const setup = new pg.Pool({ connectionString: url })
await setup.query(`create schema ${schema}`)
const pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` })
const app = buildServer({ db: { pool, status: () => ({ ready: true }), noteFailure: () => 'none' },
  corsOrigins: [], smsSender: { configured: false }, devSink: {}, sessionTtlDays: 30,
} as unknown as ServerDeps)
const owner = randomUUID(), admin = randomUUID(), visitor = randomUUID(), place = randomUUID(), plain = randomUUID(), anonymous = randomUUID()
const token = randomUUID(), adminToken = randomUUID(), visitorToken = randomUUID()
const headers = { authorization: `Bearer ${token}` }, adminHeaders = { authorization: `Bearer ${adminToken}` }
const originalFetch = globalThis.fetch
let releaseModel: (() => void) | undefined
let backgroundId: string | undefined
try {
  await pool.query(`
    create table users(id uuid primary key, avatar_media_id uuid, display_name text, handle text default 'fixture', phone_e164 text,
      role text default 'student', bio text default '', school_campus_id uuid, college_id uuid, enrollment_year int, updated_at timestamptz default now());
    create table sessions(id uuid primary key,user_id uuid,token_hash text,revoked_at timestamptz,expires_at timestamptz);
    create table places(id uuid primary key,latitude numeric,longitude numeric,name text default '测试地点',enabled boolean default true);
    create table posts(id uuid primary key,author_name text,author_id uuid,body text default '',title text,place text,place_id uuid,
      client_request_id uuid unique,created_at timestamptz default now(),image_mode text default 'photo',is_anonymous boolean default false,
      allow_anonymous_comments boolean default true,status text default 'published',review_note text,open_count int default 0);
    create table post_daily_stats(post_id uuid,day date,impressions int,opens int);
    create table likes(post_id uuid,user_id uuid);
    create table comments(id uuid primary key,post_id uuid,author_id uuid,body text,status text default 'published',review_note text,created_at timestamptz default now());
    create table favorites(post_id uuid,user_id uuid,created_at timestamptz default now());
    create table media(id uuid primary key,width int,height int,scope text,mime text,duration_ms bigint);
    create table post_media(post_id uuid,media_id uuid,media_scope text,purpose text,position int);
    create table audit_log(id uuid,actor_id uuid,action text,target_type text,target_id uuid,reason text);
    create table moderation_cache(text_hash text primary key,decision text,categories jsonb,reason text,model text,prompt_version text,hits int default 0,last_hit_at timestamptz);
    create table moderation_decisions(id uuid,target_type text,target_id uuid,author_id uuid,decision text,action text,categories jsonb,reason text,
      source text,model text,prompt_version text,latency_ms int,created_at timestamptz default now());
  `)
  for (const [id, session, role] of [[owner, token, 'student'], [admin, adminToken, 'admin'], [visitor, visitorToken, 'student']]) {
    await pool.query('insert into users(id,display_name,role) values($1,$2,$3)', [id, '测试同学', role])
    await pool.query("insert into sessions(id,user_id,token_hash,expires_at) values($1,$2,$3,now()+interval '1 day')",
      [randomUUID(), id, createHash('sha256').update(session).digest('hex')])
  }
  await pool.query('insert into places(id) values($1)', [place])
  await pool.query("insert into posts(id,author_id,author_name,place_id,is_anonymous) values($1,$2,'快照昵称',$3,false),($4,$2,'快照昵称',$3,true)",
    [plain, owner, place, anonymous])
  let passed = false
  let observation: Record<string, unknown> = {}
  const get = async (path: string, auth: Record<string, string> = {}) => {
    const r = await app.inject({ method: 'GET', url: path, headers: auth })
    assert.equal(r.statusCode, 200, r.body)
    return r.json()
  }
  if (test === 'TC-AVATAR-SYNC') {
    const avatar = randomUUID()
    await pool.query("update users set display_name='最新昵称',avatar_media_id=$1 where id=$2", [avatar, owner])
    await pool.query('insert into favorites(post_id,user_id) values($1,$2)', [plain, owner])
    const list = await get('/api/posts'), detail = await get(`/api/posts/${plain}`), favorites = await get('/api/me/favorites', headers)
    const surfaces = [list.items.find((p: { id: string }) => p.id === plain), detail, favorites.items[0]]
    passed = surfaces.every(p => p.authorAvatarMediaId === avatar)
    observation = { surfaces: surfaces.map(p => ({ author: p.author, hasLatestAvatar: p.authorAvatarMediaId === avatar })),
      anonymousAvatarHidden: list.items.find((p: { id: string }) => p.id === anonymous).authorAvatarMediaId == null }
    assert.equal(observation.anonymousAvatarHidden, true)
    if (passed) {
      await pool.query('update users set avatar_media_id=null where id=$1', [owner])
      assert.equal((await get(`/api/posts/${plain}`)).authorAvatarMediaId, null)
    }
  } else if (test === 'TC-ANON-PROFILE') {
    const checks = []
    for (const sort of ['latest', 'hot']) for (const paginated of ['', '&paginate=1']) {
      const path = `/api/posts?authorId=${owner}&sort=${sort}${paginated}`
      for (const auth of [{}, { authorization: `Bearer ${visitorToken}` }]) {
        const posts = (await get(path, auth)).items
        checks.push(posts.every((p: { id: string }) => p.id !== anonymous))
      }
      const mine = (await get(path, headers)).items
      assert(mine.some((p: { id: string }) => p.id === anonymous), 'Owner must retain own anonymous posts')
    }
    passed = checks.every(Boolean)
    observation = { visitorCombinations: checks.length, anonymousFilteredCombinations: checks.filter(Boolean).length, ownerAccessPreserved: true }
  } else if (test === 'TC-MOD-IDEMPOTENT') {
    await pool.query("update posts set status='rejected' where id=$1", [plain])
    const r = await app.inject({ method: 'POST', url: `/api/admin/review/post/${plain}`, headers: adminHeaders, payload: { action: 'reject', reason: '重复结论' } })
    assert([200, 404].includes(r.statusCode), r.body)
    passed = r.statusCode === 200 && r.json().alreadyApplied === true
    observation = { responseStatus: r.statusCode, response: r.json() }
    const conflicting = await app.inject({ method: 'POST', url: `/api/admin/review/post/${plain}`, headers: adminHeaders, payload: { action: 'approve' } })
    assert.equal(conflicting.statusCode, 404, 'Conflicting approval must not reopen rejected content')
    const unauthorized = await app.inject({ method: 'POST', url: `/api/admin/review/post/${plain}`, headers, payload: { action: 'reject' } })
    assert.equal(unauthorized.statusCode, 403)
  } else if (test === 'TC-MOD-ASYNC') {
    process.env.MODERATION_API_KEY = 'local-fixture-never-sent'
    process.env.MODERATION_BASE = 'https://model-fixture.invalid/v1'
    process.env.MODERATION_ENABLED = '1'
    let signalCalled!: () => void
    const called = new Promise<void>(r => { signalCalled = r })
    const gate = new Promise<void>(r => { releaseModel = r })
    globalThis.fetch = (async (input: unknown) => {
      assert(String(input).startsWith('https://model-fixture.invalid/'), 'External request forbidden')
      signalCalled(); await gate
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ decision: 'review', categories: [], reason: 'fixture' }) } }] }), { status: 200 })
    }) as typeof fetch
    let responseSettled = false
    const start = performance.now()
    const response = app.inject({ method: 'POST', url: '/api/posts', headers,
      payload: { body: '今天图书馆风景很好', placeId: place, clientRequestId: randomUUID() } }).then(r => { responseSettled = true; return r })
    await Promise.race([called, new Promise((_, reject) => setTimeout(() => reject(new Error('Model call not reached')), 3000))])
    for (let i = 0; i < 20 && !responseSettled; i++) await new Promise(r => setTimeout(r, 10))
    passed = responseSettled
    observation = { responseCompletedWhileModelBlocked: responseSettled, controlledGateObservationMs: Math.round(performance.now() - start) }
    releaseModel!()
    const r = await response
    assert.equal(r.statusCode, 201, r.body)
    backgroundId = r.json().id
  } else {
    const countBefore = Number((await pool.query('select count(*) from posts')).rows[0].count)
    const r = await app.inject({ method: 'POST', url: '/api/posts', headers,
      payload: { body: '代写论文包过', placeId: place, clientRequestId: randomUUID() } })
    passed = r.statusCode === 422 && r.json().error === 'content_blocked'
    assert.equal(Number((await pool.query('select count(*) from posts')).rows[0].count), countBefore)
    observation = { responseStatus: r.statusCode, insertedRows: 0 }
  }
  console.log('OPERATIONS_RESULT ' + JSON.stringify({ test, expectedPass, passed, observation }))
  assert.equal(passed, expectedPass, `${test} did not match expected historical behaviour`)
} finally {
  releaseModel?.()
  // Wait for detached moderation to finish recording before removing its isolated schema.
  if (backgroundId) for (let i = 0; i < 100; i++) {
    const n = await pool.query('select count(*) from moderation_decisions where target_id=$1', [backgroundId])
    if (Number(n.rows[0].count) > 0) { await new Promise(r => setTimeout(r, 20)); break }
    await new Promise(r => setTimeout(r, 20))
  }
  globalThis.fetch = originalFetch
  await app.close(); await pool.end()
  await setup.query(`drop schema ${schema} cascade`)
  await setup.end()
}
