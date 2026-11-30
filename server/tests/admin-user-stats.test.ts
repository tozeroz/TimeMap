import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { registerTimemapRoutes, type TimemapCtx } from '../src/timemap.ts'

const app = Fastify()
let queries = 0
let count = '0'
let failure: 'none' | 'transient' | 'permanent' = 'none'
registerTimemapRoutes({
  app,
  db: {
    pool: { query: async (sql: string) => {
      queries++
      assert.match(sql, /count\(\*\)::text as n from users where role = 'student'/)
      if (failure !== 'none') throw new Error('database unavailable')
      return { rows: [{ n: count }] }
    } },
    noteFailure: () => failure === 'transient' ? 'transient' : 'none',
  },
  resolveSession: async auth => {
    if (auth === 'Bearer db-down') return { kind: 'db_down' }
    if (!auth) return { kind: 'none' }
    return { kind: 'ok', user: { role: auth === 'Bearer admin' ? 'admin' : 'student' } }
  },
  dbUnavailable: reply => { reply.code(503); return { error: 'not_ready' } },
} as unknown as TimemapCtx)

const get = (token?: string) => app.inject({
  method: 'GET', url: '/api/admin/user-stats',
  headers: token ? { authorization: `Bearer ${token}` } : {},
})
try {
  for (const [token, status] of [[undefined, 401], ['student', 403], ['db-down', 503]] as const) {
    const response = await get(token)
    assert.equal(response.statusCode, status)
    assert.equal(response.headers['cache-control'], 'private, no-store')
  }
  assert.equal(queries, 0, 'Denied requests must not query user counts')
  for (count of ['0', '37']) {
    const response = await get('admin')
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { registeredUsers: Number(count) })
    assert.equal(response.headers['cache-control'], 'private, no-store')
  }
  failure = 'transient'
  assert.equal((await get('admin')).statusCode, 503)
  failure = 'permanent'
  const response = await get('admin')
  assert.equal(response.statusCode, 500)
  assert.deepEqual(response.json(), { error: 'user_stats_failed' })
  console.log('PASS admin user stats: permissions, no-store, zero/count response and database failures')
} finally {
  await app.close()
}
