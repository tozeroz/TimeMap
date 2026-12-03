import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { commentAvatar, postAvatar, mediaUrl, relativeTime, type ApiPostDetail, type ApiCommentNode } from '../api/client'
import { getSession } from '../api/session'
import { feedBrowse } from '../data/feedBrowse'
import { goBack, navigate } from '../router'
import { IconBack, IconClose, IconComment, IconEdit, IconEye, IconHeart, IconLocation } from './icons'
import { PhotoViewer } from './PhotoViewer'
import './postreader.css'

const publishTimeFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

interface Props {
  post: ApiPostDetail; comments: ApiCommentNode[]; total: number; busy: boolean
  draft: string; onDraft: (value: string) => void; notice: string; offline: boolean
  onLike: () => void; onFavorite: () => void; onSend: (parentId?: string, anonymous?: boolean) => Promise<boolean>
  onDeleteComment: (id: string) => void; onMore: () => void; onShare: () => void
  /** 048：评论点赞。commentLikeBusy 是正在提交的那条评论 id（只锁这一条）。 */
  onLikeComment: (id: string) => void; commentLikeBusy: string | null
  onStep: (direction: number) => void
}

function Bookmark({ filled }: { filled: boolean }) {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M6 3.5h12v17l-6-4-6 4z" strokeLinejoin="round" /></svg>
}

/** Focus-contained sheet. Background is inert while it is open. */
function Sheet({ title, children, onClose, focusInput = false }: { title: string; children: ReactNode; onClose: () => void; focusInput?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  const [keyboardInset, setKeyboardInset] = useState(0)
  const start = useRef(0)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const content = document.querySelector('.reader__base')
    content?.setAttribute('inert', '')
    const target = focusInput ? ref.current?.querySelector<HTMLElement>('textarea') : ref.current?.querySelector<HTMLElement>('button')
    target?.focus()
    return () => { content?.removeAttribute('inert'); previous?.focus() }
  }, [focusInput])
  useEffect(() => {
    const viewport = window.visualViewport
    const update = () => {
      const root = document.querySelector('.reader')?.getBoundingClientRect()
      setKeyboardInset(root && viewport ? Math.max(0, root.bottom - viewport.height - viewport.offsetTop) : 0)
    }
    viewport?.addEventListener('resize', update)
    viewport?.addEventListener('scroll', update)
    update()
    return () => { viewport?.removeEventListener('resize', update); viewport?.removeEventListener('scroll', update) }
  }, [])
  return <div className="reader__scrim" style={{ bottom: keyboardInset }} onClick={onClose}>
    <section className="reader__sheet" ref={ref} role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()} onKeyDown={e => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      if (e.key !== 'Tab') return
      const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not([disabled]),textarea,a[href]') ?? [])
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
    }}>
      <div className="reader__handle" onTouchStart={e => { start.current = e.touches[0].clientY }} onTouchEnd={e => { if (e.changedTouches[0].clientY - start.current > 60) onClose() }}><span /></div>
      <header className="reader__sheetHead"><h2>{title}</h2><button onClick={onClose} aria-label="关闭面板"><IconClose size={22} /></button></header>
      {children}
    </section>
  </div>
}

export function PostReader(p: Props) {
  const { post } = p
  const publishedAt = new Date(post.createdAt)
  const hasPublishTime = Number.isFinite(publishedAt.getTime())
  const publishTime = hasPublishTime ? publishTimeFormat.format(publishedAt) : '发布时间未知'
  const images = post.images ?? []
  const [index, setIndex] = useState(() => Math.min(feedBrowse.images[post.id] ?? 0, Math.max(0, images.length - 1)))
  const [sheet, setSheet] = useState<'comments' | 'body' | 'more' | null>(null)
  const [preview, setPreview] = useState(false)
  const [focusInput, setFocusInput] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [broken, setBroken] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [hint, setHint] = useState('')
  const [anonymous, setAnonymous] = useState(false)
  const [replyTarget, setReplyTarget] = useState<{ id: string; author: string } | null>(null)

  const gesture = useRef<{ x: number; y: number; time: number; axis: 'x' | 'y' | null } | null>(null)
  const moved = useRef(false)
  const input = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const area = input.current
    if (!area || sheet !== 'comments') return
    const resize = () => {
      area.style.height = 'auto'
      const max = Number.parseFloat(getComputedStyle(area).maxHeight) || 96
      area.style.height = `${Math.min(area.scrollHeight, max)}px`
      area.style.overflowY = area.scrollHeight > max ? 'auto' : 'hidden'
    }
    resize()
    let width = area.clientWidth
    const observer = new ResizeObserver(() => {
      if (area.clientWidth === width) return
      width = area.clientWidth
      resize()
    })
    observer.observe(area)
    return () => observer.disconnect()
  }, [p.draft, sheet])
  const wasBusy = useRef(false)
  const list = useRef<HTMLDivElement>(null)
  const sourceIndex = feedBrowse.ids.indexOf(post.id)
  const chars = Array.from(p.draft.trim()).length
  const me = getSession()?.user
  const allowAnonymousComments = post.anonymous === true || post.allowAnonymousComments !== false
  const forceAnonymous = post.anonymous === true && post.authorId === me?.id
  const image = images[index]
  const close = () => { setSheet(null); setDeleteId(null); input.current?.blur() }
  const openComments = (focus: boolean) => { setFocusInput(focus); setSheet('comments') }
  const changeImage = (next: number) => { if (next >= 0 && next < images.length) { setIndex(next); feedBrowse.images[post.id] = next } }
  const step = (direction: number) => {
    if (sourceIndex < 0 || (!feedBrowse.ids[sourceIndex + direction] && !(direction > 0 && feedBrowse.more?.cursor))) { setHint(direction > 0 ? '已经到底啦' : '已经是第一条了'); return }
    feedBrowse.switched = true
    p.onStep(direction)
  }
  const overlayOpen = Boolean(sheet || preview)
  useEffect(() => {
    if (!overlayOpen) return
    const token = crypto.randomUUID()
    window.history.pushState({ readerOverlay: token }, '', window.location.href)
    const back = () => { setSheet(null); setPreview(false); setDeleteId(null) }
    window.addEventListener('popstate', back)
    return () => {
      window.removeEventListener('popstate', back)
      if (window.history.state?.readerOverlay === token) window.history.back()
    }
  }, [overlayOpen])
  useEffect(() => { feedBrowse.images[post.id] = index }, [post.id, index])
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sheet) { e.preventDefault(); close(); return }
      if (sheet || preview || (e.target as HTMLElement).matches('input,textarea')) return
      if (e.key === 'ArrowLeft') changeImage(index - 1)
      if (e.key === 'ArrowRight') changeImage(index + 1)
      if (e.key === 'ArrowDown') { e.preventDefault(); step(1) }
      if (e.key === 'ArrowUp') { e.preventDefault(); step(-1) }
    }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  })
  useEffect(() => {
    if (!hint) return
    const timer = window.setTimeout(() => setHint(''), 2200)
    return () => clearTimeout(timer)
  }, [hint])
  useEffect(() => {
    if (wasBusy.current && !p.busy && sheet === 'comments') input.current?.focus()
    wasBusy.current = p.busy
  }, [p.busy, sheet])
  useEffect(() => { if (!p.draft && list.current) list.current.scrollTop = 0 }, [p.draft])

  return <div className={`reader${post.title ? ' reader--titled' : ''}`} data-feed-id={post.id}>
    {/*
      待审核（迁移 050）：作者自己能点进来预览，但**别人看不到**这条。
      不说明的话，作者会以为已经公开、还会去问朋友"你看到我发的了吗"。
    */}
    {post.status === 'pending_review' && (
      <p className="reader__pending" data-reader-pending="1" role="status">
        审核中，只有你自己能看到这条内容；通过后会出现在校园广场。
      </p>
    )}
    <div className="reader__base">
      <header className="reader__header">
        <button onClick={() => goBack('campus')} aria-label="返回"><IconBack size={26} /></button>
        {!post.anonymous && post.authorId ? <button type="button" className="reader__identity" data-reader-author
          aria-label={`查看${post.author}的主页`} onClick={() => navigate('user', { id: post.authorId! })}>
          <img src={postAvatar(post)} className="reader__avatar" alt="" />
          <span className="reader__author">{post.author}</span>
        </button> : <span className="reader__identity">
          <img src={postAvatar(post)} className="reader__avatar" alt="" />
          <span className="reader__author">{post.author}</span>
        </span>}
        {post.anonymous && <span className="anon-tag" data-anon-tag>匿名</span>}
        <button onClick={() => setSheet('more')} aria-label="更多操作"><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="4" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="20" cy="12" r="1.8"/></svg></button>
      </header>
      {p.offline && <p className="reader__offline">当前离线 · 显示上次加载的内容</p>}
      <main className="reader__content" key={post.id} onTouchStart={e => {
        if (e.touches.length !== 1 || (e.target as HTMLElement).closest('button,a')) { gesture.current = null; return }
        const t = e.touches[0]; gesture.current = { x: t.clientX, y: t.clientY, time: Date.now(), axis: null }; moved.current = false
      }} onTouchMove={e => {
        const g = gesture.current; if (!g || e.touches.length !== 1) return
        const x = Math.abs(e.touches[0].clientX - g.x), y = Math.abs(e.touches[0].clientY - g.y)
        if (Math.max(x, y) > 12) { moved.current = true; if (!g.axis) { if (x > y * 1.3) g.axis = 'x'; else if (y > x * 1.3) g.axis = 'y' } }
      }} onTouchCancel={() => { gesture.current = null }} onTouchEnd={e => {
        const g = gesture.current; gesture.current = null; if (!g || sheet || preview) return
        const t = e.changedTouches[0], dx = t.clientX - g.x, dy = t.clientY - g.y
        if (g.axis === 'x' && Math.abs(dx) > 45 && (e.target as HTMLElement).closest('.reader__media')) changeImage(index + (dx < 0 ? 1 : -1))
        if (g.axis === 'y' && (Math.abs(dy) > e.currentTarget.clientHeight * .2 || (Math.abs(dy) > 48 && Math.abs(dy) / (Date.now() - g.time) > .5))) step(dy < 0 ? 1 : -1)
      }}>
        {image ? <div className={`reader__media ${post.imageMode === 'sticker' ? 'reader__media--sticker' : ''}`}>
          {broken === image.id ? <div className="reader__imageError"><p>图片加载失败</p><button onClick={() => { setBroken(null); setAttempt(a => a + 1) }}>重新加载</button></div> : <img key={`${image.id}:${attempt}`} src={mediaUrl(image.id)} tabIndex={0} role="button" onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPreview(true) } }} alt={`${post.place ?? '校园'}的照片，第 ${index + 1} 张`} onError={() => setBroken(image.id)} onClick={() => { if (!moved.current) setPreview(true) }} />}
          {images.length > 1 && <><span className="reader__counter">{index + 1}/{images.length}</span><div className="reader__imageNav"><button aria-label="上一张图片" disabled={index === 0} onClick={() => changeImage(index - 1)}>‹</button><button aria-label="下一张图片" disabled={index === images.length - 1} onClick={() => changeImage(index + 1)}>›</button></div><div className="reader__dots" aria-hidden="true">{images.map((m, i) => <i className={i === index ? 'active' : ''} key={m.id} />)}</div></>}
          {image.height && image.width && image.height / image.width > 2.5 ? <span className="reader__swipeHint">点击查看长图</span> : sourceIndex >= 0 && sourceIndex < feedBrowse.ids.length - 1 && !feedBrowse.switched && <span className="reader__swipeHint"><span>⌃</span>上滑浏览下一条</span>}
        </div> : <div className="reader__paper"><span className="reader__eyebrow">CAMPUS MEMORIES · 校园记忆</span>{post.title && <h1 className="reader__title">{post.title}</h1>}<p>{post.body}</p><span className="reader__paperMark">BJTU TimeMap</span><button onClick={() => setSheet('body')}>展开全文</button></div>}
        {images.length > 0 && (post.title || post.body) && <section className="reader__caption">
          {post.title && <h1 className="reader__title">{post.title}</h1>}
          <button className="reader__bodyOpen" onClick={() => setSheet('body')} aria-label="展开全文"><p>{post.body}</p>{post.body.length > 70 && <span>展开全文</span>}</button>
        </section>}
      </main>
      <div className="reader__location">
        {post.place && <button className="reader__place" onClick={() => post.placeId ? navigate('poidetail', { id: post.placeId }) : setHint('该地点暂不可查看')}><IconLocation size={16}/><span>{post.place}</span></button>}
        <time className="reader__publishTime" dateTime={hasPublishTime ? publishedAt.toISOString() : undefined} title={hasPublishTime ? `发布时间（北京时间）：${publishTime}` : undefined} aria-label={`发布时间：${publishTime}`}>
          {publishTime}
        </time>
      </div>
      <footer className="reader__bar">
        <button className="reader__write" onClick={() => openComments(true)}><IconEdit size={18}/><span>留下我的评论…</span></button>
        <button className={`reader__action ${post.likedByMe ? 'is-liked' : ''}`} aria-label={post.likedByMe ? '取消点赞' : '点赞'} aria-pressed={post.likedByMe} disabled={p.busy} onClick={p.onLike}><IconHeart size={24} filled={post.likedByMe}/><span>{post.likeCount}</span></button>
        <button className={`reader__action ${post.favoritedByMe ? 'is-saved' : ''}`} data-favorite-toggle data-favorited={post.favoritedByMe ? '1' : '0'} data-favorite-count={post.favoriteCount} aria-label={post.favoritedByMe ? '取消收藏' : '收藏'} aria-pressed={post.favoritedByMe} disabled={p.busy} onClick={p.onFavorite}><Bookmark filled={post.favoritedByMe}/><span>{post.favoriteCount}</span></button>
        <button className="reader__action" aria-label="评论" onClick={() => openComments(false)}><IconComment size={24}/><span>{p.total}</span></button>
        {/* ⭐ 2026-11-06：点击数（迁移 036）。详情页里它只读 —— 不是按钮，点了没反应会让人困惑 */}
        <span className="reader__stat reader__stat--views" data-feed-views aria-label={`被点开 ${post.openCount ?? 0} 次`} title="被点开次数">
          <IconEye size={22}/><span>{post.openCount ?? 0}</span>
        </span>
      </footer>
    </div>
    {(p.notice || hint) && <p className="reader__toast" role="status">{hint || p.notice}</p>}
    {sheet && <Sheet title={sheet === 'comments' ? `评论 ${p.total}` : sheet === 'body' ? '校园记忆' : '更多操作'} onClose={close} focusInput={sheet === 'comments' && focusInput}>
      {sheet === 'comments' && <>
        <div className="reader__comments" ref={list}>
          {!p.comments.length && <p className="reader__empty">还没有评论，来留下第一条校园记忆吧</p>}
          {p.comments.flatMap(c => [c, ...c.replies]).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).map(c => <article className="reader__comment" key={c.id} data-comment-id={c.id}>
            <img src={commentAvatar(c)} alt=""/><div><h3>{c.author}{c.isPostAuthor && <span className="reader__authorBadge">楼主</span>}</h3>{c.replyTo && <p className="reader__replyTo">回复 {c.replyTo}</p>}<p>{c.body}</p><div className="reader__commentMeta"><time>{relativeTime(c.createdAt)}</time><button type="button" disabled={p.busy} onClick={() => { setReplyTarget({ id: c.id, author: c.author }); input.current?.focus() }}>回复</button>{(c.isMine ?? Boolean(c.authorId && c.authorId === me?.id)) && <button disabled={p.busy} data-comment-delete={c.id} onClick={() => setDeleteId(c.id)}>删除</button>}<button type="button" className={`reader__commentLike ${c.likedByMe ? 'is-liked' : ''}`} data-comment-like={c.id} data-liked={c.likedByMe ? '1' : '0'} data-like-count={c.likeCount ?? 0} aria-label={c.likedByMe ? '取消点赞这条评论' : '点赞这条评论'} aria-pressed={Boolean(c.likedByMe)} disabled={p.commentLikeBusy === c.id} onClick={() => p.onLikeComment(c.id)}><IconHeart size={15} filled={Boolean(c.likedByMe)} />{/* 与帖子点赞同一条展示规则：0 赞时只留图标，不渲染计数 */}{(c.likeCount ?? 0) > 0 && <span>{c.likeCount}</span>}</button></div></div>
          </article>)}
        </div>
        {deleteId && <div className="reader__deleteConfirm" role="alert"><span>删除这条评论？</span><button onClick={() => setDeleteId(null)}>取消</button><button disabled={p.busy} onClick={() => { p.onDeleteComment(deleteId); setDeleteId(null) }}>删除</button></div>}
        <form className="reader__compose" onSubmit={e => { e.preventDefault(); if (!p.busy && chars > 0 && chars <= 500) void p.onSend(replyTarget?.id, forceAnonymous || (allowAnonymousComments && anonymous)).then(sent => { if (sent) setReplyTarget(null) }) }}>
          {replyTarget && <div className="reader__replyTarget"><span>回复 {replyTarget.author}</span><button type="button" disabled={p.busy} onClick={() => setReplyTarget(null)}>取消回复</button></div>}
          {allowAnonymousComments ? <div className="reader__anonymous"><button type="button" role="switch" aria-checked={forceAnonymous || anonymous} aria-describedby="reader-anon-hint" disabled={p.busy || forceAnonymous} onClick={() => setAnonymous(v => !v)}>{forceAnonymous || anonymous ? '✓ ' : ''}匿名评论</button><span id="reader-anon-hint">{forceAnonymous ? '你将以匿名楼主身份发言' : anonymous ? '本帖内使用固定代号，其他帖子重新分配' : '将显示你的昵称；可逐条选择匿名'}</span></div> : <p className="reader__anonymous">作者未允许匿名评论，将显示你的昵称和头像。</p>}
          <label className="reader__draft"><IconEdit size={18}/><textarea ref={input} rows={1} aria-label={replyTarget ? `回复 ${replyTarget.author}` : '写下你的评论'} placeholder={replyTarget ? `回复 ${replyTarget.author}…` : '写下你的评论…'} value={p.draft} onChange={e => p.onDraft(e.target.value)} /></label>
          <button type="submit" disabled={p.busy || !chars || chars > 500}>{p.busy ? '发送中' : '发送'}</button>
          {chars > 450 && <p className="reader__limit" role="status">{chars}/500{chars > 500 ? '，请缩减后发送' : ''}</p>}
        </form>
      </>}
      {sheet === 'body' && <div className="reader__fullBody">{post.title && <h2 className="reader__title">{post.title}</h2>}<p>{post.body}</p><time>{relativeTime(post.createdAt)}{post.place ? ` · ${post.place}` : ''}</time></div>}
      {sheet === 'more' && <div className="reader__menu"><button data-feed-share onClick={() => { close(); p.onShare() }}>分享这段记忆</button><button data-post-more onClick={() => { close(); p.onMore() }} data-post-delete={post.authorId === me?.id ? '' : undefined}>{post.authorId === me?.id ? '删除帖子' : '举报帖子'}</button></div>}
    </Sheet>}
    {preview && <PhotoViewer label="帖子图片预览" photos={images.map((m, i) => ({ key: m.id, src: mediaUrl(m.id), title: `第 ${i + 1} 张`, meta: post.place }))} index={index} onIndexChange={changeImage} onClose={() => setPreview(false)} />}
  </div>
}
