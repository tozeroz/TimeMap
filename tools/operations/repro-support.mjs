import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync, symlinkSync, readFileSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const evidence = resolve(root, 'docs/test/operations/evidence')
mkdirSync(evidence, { recursive: true })
export const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim()
export const baseline = process.env.OPERATIONS_TEST_REF || 'origin/main'
export const sha = ref => git('rev-parse', '--verify', `${ref}^{commit}`)
export function snapshot(ref) {
  const commit = sha(ref)
  const dir = resolve(root, '.local/operations-repro', commit)
  const marker = join(dir, '.archive-ready-v2')
  if (!existsSync(marker)) {
    mkdirSync(dir, { recursive: true })
    const archive = join(dir, 'source.tar')
    const paths = git('ls-tree', '--name-only', commit, '--', 'app', 'server', 'shared', 'tools/remote/web-deploy-remote.sh').split('\n').filter(Boolean)
    writeFileSync(archive, execFileSync('git', ['archive', commit, ...paths],
      { cwd: root, maxBuffer: 100 * 1024 * 1024, windowsHide: true }))
    execFileSync('tar', ['-xf', archive, '-C', dir], { windowsHide: true })
    writeFileSync(marker, commit)
  }
  for (const part of ['app', 'server']) {
    const target = join(dir, part, 'node_modules')
    if (!existsSync(target)) symlinkSync(join(root, part, 'node_modules'), target, process.platform === 'win32' ? 'junction' : 'dir')
  }
  return { dir, commit }
}
export function save(name, data, destination = evidence) {
  mkdirSync(destination, { recursive: true })
  writeFileSync(join(destination, name), JSON.stringify({ capturedAt: new Date().toISOString(),
    node: process.version, platform: process.platform, source: 'git archive; shared installed dependencies; isolated local tests', ...data }, null, 2) + '\n')
}
export function playwright() {
  const require = createRequire(import.meta.url)
  const bundled = join(process.env.USERPROFILE || process.env.HOME, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
  return require(process.env.PLAYWRIGHT_MODULE_PATH || (existsSync(bundled) ? bundled : 'playwright'))
}
export function readSource(ref, path) { return git('show', `${ref}:${path}`) }
export function packageVersions() {
  return Object.fromEntries(['react', 'vite', 'typescript'].map(name => {
    const path = resolve(root, 'app/node_modules', name, 'package.json')
    return [name, JSON.parse(readFileSync(path, 'utf8')).version]
  }))
}
