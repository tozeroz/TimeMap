import assert from 'node:assert/strict'
import { parseProject } from '../src/projectRoutes.ts'

const base = { name: '知行迷站', summary: '校园小程序', position: 0, published: true }
const code = '#小程序://知行迷站/qydKZdoWmEUNAUF'
const imageId = '11111111-2222-4333-8444-555555555555'
const mini = { ...base, experienceType: 'mini_program', miniProgramName: '知行迷站', miniProgramCode: code, miniProgramImageId: imageId }
assert.deepEqual(parseProject(mini).errors, [])
assert.equal(parseProject(mini).fields?.miniProgramCode, code)
assert.equal(parseProject(mini).fields?.miniProgramImageId, imageId)
assert.equal(parseProject({ ...mini, miniProgramName: ' 知行迷站 ', miniProgramCode: ` ${code} ` }).fields?.miniProgramCode, code)
for (const patch of [{ experienceType: 'other' }, { experienceType: null }, { miniProgramName: '字'.repeat(81) }, { miniProgramCode: '字'.repeat(2049) }, { miniProgramCode: 123 }, { miniProgramImageId: 'invalid' }, { experienceUrl: code }, { projectUrl: 'javascript:alert(1)' }]) {
  assert.ok(parseProject({ ...mini, ...patch }).errors.length, JSON.stringify(patch))
}
const legacy = parseProject(base).fields!
assert.ok(!('experienceType' in legacy)); assert.ok(!('miniProgramCode' in legacy)); assert.ok(!('miniProgramImageId' in legacy))
const cleared = parseProject({ ...mini, experienceType: 'web', miniProgramCode: null, miniProgramImageId: null, miniProgramName: null }).fields!
assert.equal(cleared.miniProgramCode, null); assert.equal(cleared.miniProgramImageId, null)
assert.equal(parseProject({ ...base, experienceUrl: 'https://example.com' }).fields?.experienceUrl, 'https://example.com')
console.log('PASS mini-program payload validation: share codes, public image IDs, limits, legacy omissions, explicit clearing and web URL validation.')
