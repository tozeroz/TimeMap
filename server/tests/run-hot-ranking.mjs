import { build } from 'esbuild'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve, dirname } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const dir = resolve(root, '.local/hot-ranking')
mkdirSync(dir, { recursive: true })
const outfile = resolve(dir, 'test.mjs')
await build({ entryPoints: [resolve(root, 'server/tests/hot-ranking.test.ts')], outfile, bundle: true,
  platform: 'node', format: 'esm', loader: { '.sql': 'text' },
  define: { 'import.meta.url': '"file:///hot-ranking-test"', 'import.meta.env': '{}' },
  plugins: process.env.HOT_RANK_SOURCE_REF ? [{ name: 'historical-hot-rank', setup(plugin) {
    plugin.onLoad({ filter: /[/\\]hotRank\.ts$/ }, () => ({ loader: 'ts',
      contents: execFileSync('git', ['show', `${process.env.HOT_RANK_SOURCE_REF}:server/src/hotRank.ts`], { cwd: root, encoding: 'utf8', windowsHide: true }) }))
  } }] : [],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } })
const env = { ...process.env }
env.HOT_TEST_DATABASE_URL ||= `postgresql://campus:${encodeURIComponent(readFileSync(resolve(root, '.local/db-password'), 'utf8').trim())}@127.0.0.1:15432/campus_local`
const result = spawnSync(process.execPath, [outfile], { env, stdio: 'inherit', windowsHide: true, timeout: 120000 })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
