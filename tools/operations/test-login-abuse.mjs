import { createRequire } from 'node:module'
import { join } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { root, git, snapshot } from './repro-support.mjs'
const require = createRequire(import.meta.url)
const { build } = require(join(root, 'server/node_modules/esbuild'))
const dir = join(root, '.local/operations-feedback-20261203')
mkdirSync(dir, { recursive: true })
const outfile = join(dir, 'login-abuse.mjs')
const mode = process.env.FEEDBACK_TEST_MODE || 'before'
const source = mode === 'before' ? snapshot(process.env.FEEDBACK_SOURCE_REF || '9c29acaf9feb05aee1e3061b1cb655b9a23bb3fd')
  : { dir: root, commit: git('rev-parse', 'HEAD') }
await build({ entryPoints: [join(root, 'server/tests/login-abuse.test.ts')], outfile,
  bundle: true, platform: 'node', format: 'esm', loader: { '.sql': 'text' },
  define: { 'import.meta.env': '{}', 'import.meta.url': '"file:///login-abuse-test"' },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  plugins: [{ name: 'feedback-auth-source', setup(plugin) {
    plugin.onResolve({ filter: /^\.\.\/src\/index\.ts$/ }, () => ({ path: join(source.dir, 'server/src/index.ts') }))
  } }],
})
const p = spawnSync(process.execPath, [outfile], { encoding: 'utf8', windowsHide: true, timeout: 15000, env: process.env })
const results = p.stdout.trim().split('\n').filter(Boolean).map(s => JSON.parse(s))
const evidence = join(root, 'docs/test/operations/evidence/2026-12-03')
mkdirSync(evidence, { recursive: true })
writeFileSync(join(evidence, `login-abuse-${mode}.json`), JSON.stringify({
  capturedAt: new Date().toISOString(), sourceCommit: source.commit, sourceReplay: mode === 'before', workingTree: git('status', '--short'),
  mockedSms: true, results, exitCode: p.status, stderr: p.stderr,
}, null, 2) + '\n')
console.log(p.stdout); if (p.stderr) console.error(p.stderr)
process.exitCode = p.status ?? 1
