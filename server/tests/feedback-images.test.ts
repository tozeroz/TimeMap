/** Isolated local PostgreSQL schema; exercises real migration, routes and media permissions. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import Fastify from 'fastify'
import pg from 'pg'
import { registerFeedbackRoutes } from '../src/feedbackRoutes.ts'
import type { TimemapCtx } from '../src/timemap.ts'

const url = process.env.PROFILE_TEST_DATABASE_URL
assert(url, 'Set PROFILE_TEST_DATABASE_URL to a local PostgreSQL database')
assert(['localhost', '127.0.0.1'].includes(new URL(url).hostname))
const schema = 'feedback_test_' + randomUUID().replaceAll('-', '')
const setup = new pg.Pool({ connectionString: url })
await setup.query(`create schema ${schema}`)
const pool = new pg.Pool({ connectionString: url, options: '-c search_path=' + schema })
const app = Fastify()
try {
  await pool.query(`
    create table users(id uuid primary key, display_name text, handle text, role text);
    create table media(id uuid primary key, owner_user_id uuid, scope text, mime text, unique(id,scope));
    create table message_media(media_id uuid, message_id uuid);
    create table activity_submissions(id uuid primary key, submitter_id uuid);
    create table activity_submission_revisions(cover_image_id uuid, submission_id uuid);
    create function can_read_message(p_user uuid, p_message uuid) returns boolean language sql stable as $$ select p_user = p_message $$;
    create table audit_log(id uuid, actor_id uuid, action text, target_type text, target_id uuid, reason text);
  `)
  await pool.query(readFileSync(new URL('../src/migrations/043_user_feedback.sql', import.meta.url), 'utf8'))
  const migration = readFileSync(new URL('../src/migrations/050_feedback_images.sql', import.meta.url), 'utf8')
  await pool.query(migration)
  await pool.query(migration) // Migration remains safe to rerun.
  const [owner, other, admin] = [randomUUID(), randomUUID(), randomUUID()]
  for (const [id, role] of [[owner, 'student'], [other, 'student'], [admin, 'admin']])
    await pool.query('insert into users values($1,$2,$2,$3)', [id, role, role])
  const ids = [randomUUID(), randomUUID(), randomUUID()]
  const publicImage = randomUUID(), foreign = randomUUID(), audio = randomUUID(), orphan = randomUUID(), chat = randomUUID(), submission = randomUUID()
  for (const id of [...ids, orphan, chat, submission]) await pool.query("insert into media values($1,$2,'private','image/png')", [id, owner])
  await pool.query("insert into media values($1,$2,'public','image/png'),($3,$4,'private','image/png'),($5,$2,'private','audio/webm')", [publicImage, owner, foreign, other, audio])
  await pool.query('insert into message_media values($1,$2)', [chat, other])
  const submissionId = randomUUID()
  await pool.query('insert into activity_submissions values($1,$2)', [submissionId, owner])
  await pool.query('insert into activity_submission_revisions values($1,$2)', [submission, submissionId])
  registerFeedbackRoutes({ app, db: { pool, noteFailure: () => 'none' },
    resolveSession: async auth => {
      const userId = auth === 'Bearer owner' ? owner : auth === 'Bearer other' ? other : auth === 'Bearer admin' ? admin : null
      return userId ? { kind: 'ok', user: { userId, sessionId: randomUUID(), handle: 'test', displayName: 'test', role: userId === admin ? 'admin' : 'student', phone: null } } : { kind: 'none' }
    }, dbUnavailable: reply => reply.code(503).send({ error: 'unavailable' }),
  } as unknown as TimemapCtx)
  const submit = (payload: Record<string, unknown>, who = 'owner') => app.inject({ method: 'POST', url: '/api/feedback', headers: { authorization: 'Bearer ' + who }, payload: { content: '反馈内容至少五个字', ...payload } })
  const canRead = async (user: string | null, mediaId: string) => (await pool.query('select can_read_media($1,$2) as allowed', [user, mediaId])).rows[0].allowed
  assert.equal((await submit({}, '')).statusCode, 401)
  assert.equal((await submit({})).statusCode, 201, 'Old text-only clients still work')
  for (const mediaIds of [null, 'bad', [randomUUID()], [publicImage], [foreign], [audio], [ids[0], ids[0]], [ids[0], ids[0].toUpperCase()], [...ids, orphan], ['not-a-uuid']]) {
    const response = await submit({ mediaIds })
    assert.equal(response.statusCode, 400, response.body)
  }
  assert.equal((await pool.query('select count(*)::int as n from user_feedback')).rows[0].n, 1, 'Rejected media must not leave partial feedback')
  const response = await submit({ mediaIds: [ids[1], ids[0], ids[2]] })
  assert.equal(response.statusCode, 201, response.body)
  const feedbackId = response.json().id
  assert.equal(await canRead(owner, ids[0]), true)
  assert.equal(await canRead(admin, ids[0]), true)
  assert.equal(await canRead(other, ids[0]), false)
  assert.equal(await canRead(null, ids[0]), false)
  assert.equal(await canRead(admin, orphan), false, 'Admins cannot browse arbitrary private uploads')
  assert.equal(await canRead(null, publicImage), true)
  assert.equal(await canRead(other, chat), true, 'Existing chat permission survives')
  assert.equal(await canRead(owner, submission), true)
  assert.equal(await canRead(admin, submission), true)
  assert.equal(await canRead(other, submission), false)
  for (const who of ['', 'other']) assert.equal((await app.inject({ method: 'GET', url: '/api/admin/feedback', headers: { authorization: 'Bearer ' + who } })).statusCode, who ? 403 : 401)
  const list = await app.inject({ method: 'GET', url: '/api/admin/feedback', headers: { authorization: 'Bearer admin' } })
  assert.equal(list.statusCode, 200, list.body)
  assert.deepEqual(list.json().items.find((item: { id: string }) => item.id === feedbackId).images.map((image: { id: string }) => image.id), [ids[1], ids[0], ids[2]])
  const resolved = await app.inject({ method: 'POST', url: `/api/admin/feedback/${feedbackId}/status`, headers: { authorization: 'Bearer admin' }, payload: { status: 'resolved' } })
  assert.equal(resolved.statusCode, 200, resolved.body)
  assert.equal(resolved.json().images.length, 3)
  assert.equal(await canRead(admin, ids[0]), true, 'Resolving feedback retains screenshots')
  const cleanupSource = readFileSync(new URL('../src/cleanup-entry.ts', import.meta.url), 'utf8')
  const inUseSql = cleanupSource.match(/const IN_USE_SQL = `([\s\S]*?)`/)![1]
  const garbage = (await pool.query(`select m.id from media m where scope='private' and ${inUseSql}`)).rows.map(row => row.id)
  assert(garbage.includes(orphan))
  assert(ids.every(id => !garbage.includes(id)), 'Real cleanup predicate must preserve feedback images')
  assert(!garbage.includes(chat) && !garbage.includes(submission))
  console.log('PASS feedback images: migration, atomic validation, text compatibility, ordered attachments, admin/owner privacy, existing media permissions, resolution and cleanup retention')
} finally {
  await app.close(); await pool.end()
  await setup.query(`drop schema ${schema} cascade`); await setup.end()
}
