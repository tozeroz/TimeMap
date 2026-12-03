// Validate report artifacts, provenance and the aggregate-only export boundary.
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { evidence, root } from './repro-support.mjs'

const json = name => JSON.parse(readFileSync(resolve(evidence, name), 'utf8').replace(/^\uFEFF/, ''))
const production = json('2026-11-30-production.json')
assert.deepEqual(Object.keys(production).sort(), ['actions', 'app_release', 'captured_at', 'counts', 'method', 'migrations', 'period_start', 'student_actions', 'timezone'].sort(),
  'Production artifact must contain aggregate counts and deployment metadata only')
const c = production.counts
assert.equal(c.all_accounts, c.admin_accounts + c.registered_student_accounts)
assert(c.accounts_with_core_action <= c.accounts_with_core_action_or_open)
assert(c.accounts_with_opened_posts <= c.accounts_with_core_action_or_open)
assert(c.accounts_with_core_action_or_open <= c.accounts_with_core_action + c.accounts_with_opened_posts)
assert(c.accounts_with_core_action_or_open <= c.registered_student_accounts)
assert.equal(c.feedback_count, production.actions.feedback)
for (const [kind, count] of Object.entries(production.student_actions)) assert(count <= production.actions[kind])

const message = json('message-reproduction.json'), server = json('server-reproduction.json'), build = json('build-reproduction.json')
assert.equal(message.results.length, 6)
assert.equal(server.results.length, 9)
assert.equal(build.results.length, 3)
const all = [...message.results, ...server.results, ...build.results]
for (const row of all) {
  assert.equal(row.passed, row.expectedPass, row.test)
  assert.match(row.commit, /^[0-9a-f]{40}$/)
  if (row.screenshot) assert(existsSync(resolve(evidence, row.screenshot)))
  if (row.expectedPass && row.exitCode !== undefined) assert.equal(row.exitCode, 0)
}
assert.equal(all.filter(r => !r.expectedPass).length, 8)
const readAfter = message.results.find(r => r.test === 'TC-MSG-READ' && r.expectedPass)
assert.equal(readAfter.unreadBadgesAfterReturn, 0)
const deployment = json('deployment-protocol.json')
assert.equal(deployment.oldHttpStatus, 301); assert.equal(deployment.fixedHttpsStatus, 200)
assert.equal(json('public-operation.json').checks.length, 12)

const docs = ['README.md', 'TimeMap上线运营与BUG修复报告.md', '测试用例与执行记录.md', 'BUG复现与DEBUG记录.md', '用户反馈处理与DEBUG-2026-12-03.md']
let links = 0
for (const file of docs) {
  const path = resolve(root, 'docs/test/operations', file)
  const text = readFileSync(path, 'utf8')
  for (const match of text.matchAll(/\]\(([^)]+)\)/g)) {
    const target = match[1].replace(/^<|>$/g, '').split('#')[0]
    if (!target || /^[a-z]+:/i.test(target)) continue
    assert(existsSync(resolve(dirname(path), decodeURIComponent(target))), `${file}: missing ${target}`)
    links++
  }
}
const recent = name => json(`2026-12-03/${name}`)
const triage = recent('feedback-triage.json')
assert.equal(triage.total, 9); assert.equal(triage.operationalFeedback, 7); assert.equal(triage.excludedDeploymentChecks, 2)
for (const row of triage.feedback) {
  assert.deepEqual(Object.keys(row).sort(), ['code', 'createdAt', 'reportedVersion', 'reportedCategory', 'adminStatus', 'summary', 'attachmentCount', 'attachmentSha256'].sort())
  for (const digest of row.attachmentSha256) assert.match(digest, /^[0-9a-f]{64}$/)
}
const recentProduction = recent('production-summary.json')
assert.deepEqual(Object.keys(recentProduction).sort(), Object.keys(production).sort())
assert.equal(recentProduction.counts.feedback_count, triage.operationalFeedback)
assert.equal(recentProduction.counts.all_accounts, recentProduction.counts.registered_student_accounts + recentProduction.counts.admin_accounts)
const browserBefore = recent('feedback-browser-before.json').results
const browserAfter = recent('feedback-browser-after.json').results
assert.equal(browserBefore.length, 4); assert(browserBefore.every(r => !r.passed))
assert.equal(browserAfter.length, 6); assert(browserAfter.every(r => r.passed))
for (const row of browserAfter.filter(r => r.measurements)) {
  assert(row.measurements.every(m => Math.abs(m.dx) < 2 && Math.abs(m.dy) < 2))
  assert.equal(row.postClickPreserved, true)
}
const authBefore = recent('login-abuse-before.json'), authAfter = recent('login-abuse-after.json')
assert.equal(authBefore.sourceReplay, true)
assert.equal(authBefore.exitCode, 0); assert.equal(authAfter.exitCode, 0)
assert.equal(authBefore.results.length, 3); assert.equal(authAfter.results.length, 3)
assert(authAfter.results.every(r => r.passed))
assert.equal(recent('public-operation.json').checks.length, 12)
console.log(`PASS: historical 18 executions; latest feedback 16 scenario executions and 7 operational feedback summaries; old/new public checks; aggregate privacy boundary; ${links} local document links`)
