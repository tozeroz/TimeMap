/** In-process Fastify injection, synthetic phone numbers, mocked database/SMS: no real messages sent. */
import assert from 'node:assert/strict'
import { buildServer, type ServerDeps } from '../src/index.ts'

const expected = process.env.FEEDBACK_TEST_MODE === 'after'
async function exercise(kind: 'rotate-phone' | 'rotate-ip' | 'legitimate') {
  let writes = 0, deliveries = 0
  const app = buildServer({
    db: { pool: { query: async () => { writes++; return { rows: [] } } }, status: () => ({ ready: true }), noteFailure: () => 'none' },
    defaultAuthorName: '测试', corsOrigins: [], sessionTtlDays: 30,
    loginCodeHmacKey: 'local-test-only', loginCodeTtlSeconds: 60,
    loginRequestMax: 2, loginRequestIpMax: 3, loginVerifyMaxAttempts: 2, loginWindowSeconds: 60,
    devSink: {}, smsSender: { configured: true, signName: '测试', sendVerifyCode: async () => { deliveries++; return { ok: true } } },
  } as unknown as ServerDeps)
  try {
    const statuses: number[] = [], retries: unknown[] = []
    const n = kind === 'rotate-phone' ? 4 : kind === 'rotate-ip' ? 3 : 2
    for (let i = 0; i < n; i++) {
      const response = await app.inject({ method: 'POST', url: '/api/auth/request-code',
        remoteAddress: kind === 'rotate-ip' ? `192.0.2.${i + 1}` : '192.0.2.1',
        payload: { phone: kind === 'rotate-ip' ? '19900000001' : `1990000000${i + 1}` } })
      assert([200, 429].includes(response.statusCode), response.body)
      statuses.push(response.statusCode)
      if (response.statusCode === 429) { retries.push(response.headers['retry-after']); assert(Number(response.headers['retry-after']) > 0) }
    }
    const passed = kind === 'legitimate' ? statuses.every(n => n === 200) : statuses.at(-1) === 429
    console.log(JSON.stringify({ test: `FB-009-${kind}`, statuses, writes, mockedDeliveries: deliveries, retries, passed }))
    assert.equal(writes, deliveries, 'A denied request must not write a challenge or send SMS')
    assert.equal(passed, kind === 'legitimate' || expected)
  } finally { await app.close() }
}
await exercise('rotate-phone')
await exercise('rotate-ip')
await exercise('legitimate')
