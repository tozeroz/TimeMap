import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Read an existing issue and generate a local draft. Never modifies GitHub or overwrites a record.
const number = process.argv[2]
if (!number || !/^[1-9]\d*$/.test(number) || process.argv.length !== 3) {
  console.error('Usage: node tools/operations/new-bug-record.mjs <issue-number>')
  process.exit(1)
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const target = resolve(root, `docs/test/operations/bugs/BUG-${number}.md`)
if (existsSync(target)) {
  console.error(`Record already exists: ${target}`)
  process.exit(1)
}
let issue
try {
  issue = JSON.parse(execFileSync('gh', ['issue', 'view', number, '--repo', 'tozeroz/TimeMap',
    '--json', 'number,title,url,body'], { encoding: 'utf8', windowsHide: true }))
} catch {
  console.error('Cannot read issue. Install GitHub CLI (gh), sign in, and check repository access.')
  process.exit(1)
}
if (issue.number !== Number(number) || typeof issue.title !== 'string' || typeof issue.body !== 'string') {
  throw new Error('Unexpected issue data; no record written')
}
const template = readFileSync(resolve(root, 'docs/test/operations/bug-record-template.md'), 'utf8')
const content = template.replace('BUG-<Issue编号>：<标题>', `BUG-${number}：${issue.title.replace(/[\r\n]/g, ' ')}`)
  + `\n## Issue 快照（生成时内容，状态以 GitHub 为准）\n\n${issue.url}\n\n${issue.body}\n`
mkdirSync(dirname(target), { recursive: true })
writeFileSync(target, content, { encoding: 'utf8', flag: 'wx' })
console.log(`Created draft: ${target}`)
