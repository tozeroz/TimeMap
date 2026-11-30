import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { snapshot, root, save, baseline } from './repro-support.mjs'

const results = []
try {
  for (const [ref, expectedPass] of [['223081c^', false], ['223081c', true], [baseline, true]]) {
    const { dir, commit } = snapshot(ref)
    const run = spawnSync(process.execPath, [join(root, 'app/node_modules/typescript/bin/tsc'), '-b', '--force'],
      { cwd: join(dir, 'app'), encoding: 'utf8', windowsHide: true, timeout: 60000 })
    const row = { test: 'TC-BUILD-STRICT', ref, commit, expectedPass, passed: run.status === 0, exitCode: run.status,
      stdout: run.stdout, stderr: run.stderr, error: run.error?.message }
    results.push(row); console.log(JSON.stringify(row))
    if (!expectedPass) {
      assert.match(run.stdout, /Property 'status' does not exist on type 'ApiPostDetail'/)
      assert.match(run.stdout, /null.*SetStateAction<string>/)
    }
    assert.equal(row.passed, expectedPass)
  }
} finally { save('build-reproduction.json', { results }) }
