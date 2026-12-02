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

const docs = ['README.md', 'TimeMap上线运营与BUG修复报告.md', '测试用例与执行记录.md', 'BUG复现与DEBUG记录.md']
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
console.log(`PASS: 18 version executions, 8 historical failures reproduced, fixed outcomes passed; protocol and 12 public checks; aggregate privacy boundary; ${links} local document links`)
