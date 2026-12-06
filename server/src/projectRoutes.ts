import { randomUUID } from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { TimemapCtx } from './timemap.ts'
import { registerProjectReviewRoutes } from './projectReviewRoutes.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const names = new Intl.Collator('zh-CN', { sensitivity: 'variant', numeric: false })
export interface ProjectFields {
  name: string; summary: string; groupName: string | null; memberCount: number | null
  projectUrl: string | null; experienceUrl: string | null; coverImageId: string | null; position: number; published: boolean
  description?: string | null; category?: string | null; features?: string[]; experienceNotes?: string | null; showcaseImageIds?: string[]
  experienceType?: 'web' | 'mini_program'; miniProgramName?: string | null; miniProgramCode?: string | null; miniProgramImageId?: string | null
}
export interface Project extends ProjectFields { id: string; likeCount: number; likedByMe: boolean }

/** Complete class catalogue: sort before returning, never sort a truncated page. */
export function sortProjects(items: Project[], popular: boolean) {
  return items.sort((a, b) => (popular ? b.likeCount - a.likeCount : a.position - b.position)
    || names.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

export function parseProject(payload: unknown): { fields?: ProjectFields; errors: string[] } {
  const errors: string[] = []
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { errors: ['请填写项目信息'] }
  const p = payload as Record<string, unknown>
  const allowed = ['name', 'summary', 'groupName', 'memberCount', 'projectUrl', 'experienceUrl', 'coverImageId', 'position', 'published', 'description', 'category', 'features', 'experienceNotes', 'showcaseImageIds', 'experienceType', 'miniProgramName', 'miniProgramCode', 'miniProgramImageId']
  if (Object.keys(p).some(k => !allowed.includes(k))) errors.push('包含不支持的项目字段')
  const text = (key: string, label: string, max: number) => {
    const value = typeof p[key] === 'string' ? p[key].trim() : ''
    if (!value || Array.from(value).length > max) errors.push(`${label}须为 1–${max} 字`)
    return value
  }
  const name = text('name', '项目名称', 80), summary = text('summary', '一句话简介', 160)
  const optionalText = (key: string, label: string, max: number) => {
    if (p[key] === undefined || p[key] === null || p[key] === '') return null
    if (typeof p[key] !== 'string') { errors.push(`${label}格式不正确`); return null }
    const value = p[key].trim()
    if (Array.from(value).length > max) errors.push(`${label}不能超过 ${max} 字`)
    return value || null
  }
  const groupName = optionalText('groupName', '小组名称', 60)
  const projectUrl = optionalText('projectUrl', '项目链接', 2048), experienceUrl = optionalText('experienceUrl', '体验网址', 2048)
  for (const [value, label] of [[projectUrl, '项目链接'], [experienceUrl, '体验网址']]) {
    if (!value) continue
    try {
      const url = new URL(value)
      if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw new Error()
    } catch { errors.push(`请填写有效的 HTTP/HTTPS ${label}`) }
  }
  const memberCount = p.memberCount === undefined || p.memberCount === '' ? null : p.memberCount, position = p.position
  if (memberCount !== null && (typeof memberCount !== 'number' || !Number.isInteger(memberCount) || memberCount < 1 || memberCount > 100)) errors.push('小组人数须为 1–100 的整数，或留空')
  if (typeof position !== 'number' || !Number.isInteger(position) || position < 0 || position > 10000) errors.push('展示顺序须为 0–10000 的整数')
  if (typeof p.published !== 'boolean') errors.push('请选择展示状态')
  const coverImageId = typeof p.coverImageId === 'string' && UUID.test(p.coverImageId) ? p.coverImageId : null
  if (p.coverImageId !== undefined && p.coverImageId !== null && p.coverImageId !== '' && !coverImageId) errors.push('封面 ID 格式不正确')
  const extra: Pick<ProjectFields, 'description' | 'category' | 'features' | 'experienceNotes' | 'showcaseImageIds'> = {}
  const mini: Pick<ProjectFields, 'experienceType' | 'miniProgramName' | 'miniProgramCode' | 'miniProgramImageId'> = {}
  if ('experienceType' in p) {
    if (p.experienceType !== 'web' && p.experienceType !== 'mini_program') errors.push('请选择有效的体验方式')
    else mini.experienceType = p.experienceType
  }
  if ('miniProgramName' in p) mini.miniProgramName = optionalText('miniProgramName', '小程序名称', 80)
  if ('miniProgramCode' in p) mini.miniProgramCode = optionalText('miniProgramCode', '小程序分享口令', 2048)
  if ('miniProgramImageId' in p) {
    mini.miniProgramImageId = typeof p.miniProgramImageId === 'string' && UUID.test(p.miniProgramImageId) ? p.miniProgramImageId : null
    if (p.miniProgramImageId !== null && p.miniProgramImageId !== '' && !mini.miniProgramImageId) errors.push('小程序码图片 ID 格式不正确')
  }
  if ('description' in p) extra.description = optionalText('description', '项目介绍', 4000)
  if ('category' in p) extra.category = optionalText('category', '分类', 24)
  if ('experienceNotes' in p) extra.experienceNotes = optionalText('experienceNotes', '体验提示', 1000)
  if ('features' in p) {
    if (!Array.isArray(p.features) || p.features.length > 4 || p.features.some(f => typeof f !== 'string' || !f.trim() || Array.from(f.trim()).length > 80)) errors.push('核心功能最多 4 项，每项 1–80 字')
    else extra.features = p.features.map(f => (f as string).trim())
  }
  if ('showcaseImageIds' in p) {
    if (!Array.isArray(p.showcaseImageIds) || p.showcaseImageIds.length > 8 || p.showcaseImageIds.some(id => typeof id !== 'string' || !UUID.test(id)) || new Set(p.showcaseImageIds).size !== p.showcaseImageIds.length) errors.push('详情展示图最多 8 张，图片 ID 必须有效且不重复')
    else extra.showcaseImageIds = p.showcaseImageIds as string[]
  }
  return errors.length ? { errors } : { errors, fields: { name, summary, groupName, projectUrl, experienceUrl, memberCount: memberCount as number | null, position: position as number, published: p.published as boolean, coverImageId, ...extra, ...mini } }
}

const SELECT = `select p.id, p.name, p.summary, p.group_name as "groupName",
  p.description,p.category,p.features,p.experience_notes as "experienceNotes",
  p.experience_type as "experienceType", p.mini_program_name as "miniProgramName", p.mini_program_code as "miniProgramCode", p.mini_program_image_id as "miniProgramImageId",
  coalesce((select jsonb_agg(i.media_id order by i.position) from training_project_images i where i.project_id=p.id),'[]'::jsonb) as "showcaseImageIds",
  (select count(*)::int from training_project_reviews r where r.project_id=p.id and r.deleted_at is null) as "reviewCount",
  p.member_count as "memberCount", p.project_url as "projectUrl", p.experience_url as "experienceUrl", p.cover_image_id as "coverImageId",
  p.position, p.published, (select count(*)::int from training_project_likes l where l.project_id=p.id) as "likeCount",
  exists(select 1 from training_project_likes l where l.project_id=p.id and l.user_id=$1::uuid) as "likedByMe"
  from training_projects p`

export function registerProjectRoutes(ctx: TimemapCtx) {
  registerProjectReviewRoutes(ctx)
  const { app, db, resolveSession } = ctx
  async function user(req: FastifyRequest, reply: FastifyReply, admin = false) {
    const s = await resolveSession(req.headers.authorization)
    if (s.kind === 'db_down') { reply.code(503).send({ error: 'not_ready' }); return null }
    if (s.kind === 'none') { reply.code(401).send({ error: 'unauthorized' }); return null }
    if (admin && s.user.role !== 'admin') { reply.code(403).send({ error: 'forbidden' }); return null }
    return s.user
  }
  const failed = (reply: FastifyReply, err: unknown) => {
    if (db.noteFailure(err) === 'transient') return ctx.dbUnavailable(reply, err)
    app.log.error(err)
    return reply.code(500).send({ error: 'project_operation_failed' })
  }
  app.get('/api/projects', async (req, reply) => {
    reply.header('cache-control', 'private, no-store')
    const session = await resolveSession(req.headers.authorization)
    if (session.kind === 'db_down') return reply.code(503).send({ error: 'not_ready' })
    try {
      const r = await db.pool.query<Project>(SELECT + ' where p.published', [session.kind === 'ok' ? session.user.userId : null])
      const items = sortProjects(r.rows, (req.query as { view?: string }).view === 'popular')
      return { items, total: items.length }
    } catch (err) { return failed(reply, err) }
  })
  app.get('/api/admin/projects', async (req, reply) => {
    reply.header('cache-control', 'private, no-store')
    const u = await user(req, reply, true); if (!u) return
    try { return { items: sortProjects((await db.pool.query<Project>(SELECT, [u.userId])).rows, false) } }
    catch (err) { return failed(reply, err) }
  })

  app.get('/api/projects/:id', async (req, reply) => {
    reply.header('cache-control', 'private, no-store')
    const id = (req.params as { id: string }).id
    if (!UUID.test(id)) return reply.code(400).send({ error: 'invalid_id' })
    const session = await resolveSession(req.headers.authorization)
    if (session.kind === 'db_down') return reply.code(503).send({ error: 'not_ready' })
    try {
      const r = await db.pool.query<Project>(SELECT + ' where p.id=$2 and p.published', [session.kind === 'ok' ? session.user.userId : null, id])
      return r.rows[0] ?? reply.code(404).send({ error: 'not_found' })
    } catch (err) { return failed(reply, err) }
  })

  for (const method of ['POST', 'PUT'] as const) app.route({
    method, url: method === 'POST' ? '/api/admin/projects' : '/api/admin/projects/:id',
    handler: async (req, reply) => {
      const u = await user(req, reply, true); if (!u) return
      const id = method === 'POST' ? randomUUID() : (req.params as { id: string }).id
      if (!UUID.test(id)) return reply.code(400).send({ error: 'invalid_id' })
      const parsed = parseProject(req.body)
      if (!parsed.fields) return reply.code(400).send({ error: 'invalid_payload', details: parsed.errors })
      const p = parsed.fields
      let client
      try {
        client = await db.pool.connect()
        await client.query('begin')
        const previous = method === 'PUT' ? (await client.query('select description,category,features,experience_notes,experience_type,mini_program_name,mini_program_code,mini_program_image_id from training_projects where id=$1 for update', [id])).rows[0] : undefined
        if (method === 'PUT' && !previous) { await client.query('rollback'); return reply.code(404).send({ error: 'not_found' }) }
        // Lock the media row while attaching it; only public uploaded images can be used.
        const miniProgramImageId = p.miniProgramImageId === undefined ? previous?.mini_program_image_id ?? null : p.miniProgramImageId
        const miniProgramName = p.miniProgramName === undefined ? previous?.mini_program_name ?? null : p.miniProgramName
        const miniProgramCode = p.miniProgramCode === undefined ? previous?.mini_program_code ?? null : p.miniProgramCode
        const experienceType = p.experienceType ?? previous?.experience_type ?? 'web'
        if (experienceType === 'mini_program' && (!miniProgramName || (!miniProgramCode && !miniProgramImageId))) {
          await client.query('rollback'); return reply.code(400).send({ error: 'invalid_payload', details: ['请填写小程序名称，并提供小程序码或分享口令'] })
        }
        const imageIds = [...new Set([...(p.coverImageId ? [p.coverImageId] : []), ...(p.showcaseImageIds ?? []), ...(miniProgramImageId ? [miniProgramImageId] : [])])]
        if (imageIds.length) {
          const media = await client.query("select id from media where id=any($1::uuid[]) and scope='public' and mime like 'image/%' for key share", [imageIds])
          if (media.rows.length !== imageIds.length) { await client.query('rollback'); return reply.code(400).send({ error: 'invalid_payload', details: ['列表封面、详情展示图和小程序码须为已上传的公开图片'] }) }
        }
        const args = [id, p.name, p.summary, p.groupName, p.memberCount, p.experienceUrl, p.coverImageId, p.position, p.published, p.projectUrl,
          p.description === undefined ? previous?.description ?? null : p.description,
          p.category === undefined ? previous?.category ?? null : p.category,
          JSON.stringify(p.features === undefined ? previous?.features ?? [] : p.features),
          p.experienceNotes === undefined ? previous?.experience_notes ?? null : p.experienceNotes,
          experienceType, miniProgramName, miniProgramCode, miniProgramImageId]
        const r = method === 'POST'
          ? await client.query(`insert into training_projects(id,name,summary,group_name,member_count,experience_url,cover_image_id,position,published,project_url,description,category,features,experience_notes,experience_type,mini_program_name,mini_program_code,mini_program_image_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14,$15,$16,$17,$18) returning id`, args)
          : await client.query(`update training_projects set name=$2,summary=$3,group_name=$4,member_count=$5,experience_url=$6,cover_image_id=$7,position=$8,published=$9,project_url=$10,description=$11,category=$12,features=$13::jsonb,experience_notes=$14,experience_type=$15,mini_program_name=$16,mini_program_code=$17,mini_program_image_id=$18,updated_at=now() where id=$1 returning id`, args)
        if (!r.rows.length) { await client.query('rollback'); return reply.code(404).send({ error: 'not_found' }) }
        if (p.showcaseImageIds !== undefined) {
          await client.query('delete from training_project_images where project_id=$1', [id])
          for (const [position, mediaId] of p.showcaseImageIds.entries()) await client.query('insert into training_project_images(project_id,media_id,position) values($1,$2,$3)', [id, mediaId, position])
        }
        await client.query('insert into audit_log(id,actor_id,action,target_type,target_id,reason) values($1,$2,$3,$4,$5,$6)', [randomUUID(), u.userId, method === 'POST' ? 'project_create' : 'project_update', 'project', id, p.published ? '项目上架/更新' : '项目下架/草稿'])
        await client.query('commit')
        return reply.code(method === 'POST' ? 201 : 200).send({ id })
      } catch (err) { await client?.query('rollback').catch(() => {}); return failed(reply, err) }
      finally { client?.release() }
    },
  })

  for (const method of ['PUT', 'DELETE'] as const) app.route({
    method, url: '/api/projects/:id/like', handler: async (req, reply) => {
      const u = await user(req, reply); if (!u) return
      const id = (req.params as { id: string }).id
      if (!UUID.test(id)) return reply.code(400).send({ error: 'invalid_id' })
      let client
      try {
        client = await db.pool.connect(); await client.query('begin')
        // Serialize likes/cancellations and publication changes for this project.
        const p = await client.query('select published from training_projects where id=$1 for update', [id])
        if (!p.rows[0]?.published) { await client.query('rollback'); return reply.code(404).send({ error: 'not_found' }) }
        if (method === 'PUT') await client.query('insert into training_project_likes(project_id,user_id) values($1,$2) on conflict do nothing', [id, u.userId])
        else await client.query('delete from training_project_likes where project_id=$1 and user_id=$2', [id, u.userId])
        const result = await client.query<Project>(SELECT + ' where p.id=$2', [u.userId, id])
        await client.query('commit')
        return { likeCount: result.rows[0].likeCount, likedByMe: result.rows[0].likedByMe }
      } catch (err) { await client?.query('rollback').catch(() => {}); return failed(reply, err) }
      finally { client?.release() }
    },
  })
}
