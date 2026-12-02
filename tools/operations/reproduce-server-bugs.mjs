import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { readFileSync, mkdirSync } from 'node:fs'
import { root, baseline, snapshot, save } from './repro-support.mjs'

const require = createRequire(import.meta.url)
const { build } = require(join(root, 'server/node_modules/esbuild'))
// Existing local database credentials stay in process memory and are never logged or exported.
const url = process.env.PROFILE_TEST_DATABASE_URL || `postgresql://campus:${encodeURIComponent(readFileSync(join(root, '.local/db-password'), 'utf8').trim())}@127.0.0.1:15432/postgres`
const cases = [
  ['TC-AVATAR-SYNC', 'f3bfbec^', false], ['TC-AVATAR-SYNC', baseline, true],
  ['TC-ANON-PROFILE', '65601fe^', false], ['TC-ANON-PROFILE', baseline, true],
  ['TC-MOD-IDEMPOTENT', '60335e9^', false], ['TC-MOD-IDEMPOTENT', baseline, true],
  ['TC-MOD-ASYNC', '60335e9^', false], ['TC-MOD-ASYNC', baseline, true],
  ['TC-MOD-HARD-RULE', baseline, true],
]
const results = []
const outputDir = join(root, '.local/operations-repro/workers')
mkdirSync(outputDir, { recursive: true })
try {
  for (const [test, ref, expectedPass] of cases) {
    const { dir, commit } = snapshot(ref)
    const outfile = join(outputDir, `${test}-${commit}.mjs`)
    await build({ entryPoints: [join(root, 'server/tests/operations-regression.test.ts')], outfile,
      bundle: true, platform: 'node', format: 'esm', loader: { '.sql': 'text' }, logLevel: 'silent',
      define: { 'import.meta.env': '{}', 'import.meta.url': JSON.stringify(new URL('file:///operations-test').href) },
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
      plugins: [{ name: 'historical-entry', setup(plugin) {
        plugin.onResolve({ filter: /^\.\.\/src\/index\.ts$/ }, () => ({ path: join(dir, 'server/src/index.ts') }))
      } }],
    })
    const proc = spawnSync(process.execPath, [outfile], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 30000,
      env: { ...process.env, PROFILE_TEST_DATABASE_URL: url, OPERATIONS_CASE: test, OPERATIONS_EXPECT_PASS: expectedPass ? '1' : '0',
        MODERATION_ENABLED: '0' } })
    const line = proc.stdout?.split('\n').find(x => x.startsWith('OPERATIONS_RESULT '))
    const result = { ref, commit, ...(line ? JSON.parse(line.slice('OPERATIONS_RESULT '.length)) : { test, expectedPass }),
      exitCode: proc.status, error: proc.error?.message, stderr: proc.stderr }
    results.push(result)
    console.log(JSON.stringify(result))
    assert.equal(proc.status, 0, `${test} infrastructure or assertion failure`)
  }
} finally { save('server-reproduction.json', { results }) }
