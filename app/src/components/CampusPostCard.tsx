import { useState } from 'react'
import type { FeedPost } from '../data/types'
import { openFeed } from '../data/feedBrowse'
import { navigate } from '../router'
import { IconEye, IconHeart, IconImage, IconLocation } from './icons'
import {PostTextCover} from './PostTextCover'
import {textCoverVariant} from '../data/textCover'

/** Shared author label and type-specific surfaces for the campus scrapbook. */
export function CampusPostCard({ post, pending, local, onLike, onRemove, onRepublish, browseIds }: {
  browseIds?: string[]
  post: FeedPost
  pending: boolean
  local: boolean
  onLike: () => void
  onRemove: () => void
  onRepublish: () => void
}) {
  const [broken, setBroken] = useState(false)
  const image = post.images[0]
  const sticker = post.imageMode === 'sticker'
  const paperVariant = textCoverVariant(post.id)
<<<<<<< HEAD
  const heading = post.title || post.text
=======
  const awaitingReview = post.status === 'pending_review'
>>>>>>> origin/main
  return <article className={`square-card ${image ? 'square-card--image' : 'square-card--text'} ${sticker ? 'square-card--sticker' : ''} square-card--paper-${paperVariant} ${post.text.length <= 45 ? 'square-card--short' : ''}`} data-feed-id={post.id}>
    {/*
      待审核（迁移 050）：内容已提交但**别人看不到**。
      必须明示，否则作者会以为发失败了并重复发布。
    */}
    {awaitingReview && <span className="square-card__pending" data-feed-pending="1">审核中 · 仅自己可见</span>}
    {/*
      匿名帖（2026-11-05）没有可去的主页，所以**不渲染按钮**（而不是渲染一个点了没反应的按钮）：
      `aria-disabled` 的按钮对读屏用户是"不可用"，对点得动的用户是"骗我点了一下"。
      用 span 保持同样的布局类名，视觉一致但语义正确。
    */}
    {post.anonymous ? (
      <span className="square-card__author square-card__author--anon" data-anon-author>
        <img src={post.author.avatar} alt="" loading="lazy" /><span>{post.author.name}</span>
        <span className="anon-tag" data-anon-tag>匿名</span>
      </span>
    ) : (
      <button className="square-card__author" onClick={() => navigate('user', { id: post.author.id })} aria-label={`查看${post.author.name}的主页`}>
        <img src={post.author.avatar} alt="" loading="lazy" /><span>{post.author.name}</span>
      </button>
    )}
    <a className="square-card__open" onClick={e => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) { e.preventDefault(); openFeed(post.id, browseIds ?? [post.id]) } }} href={`#/feed?id=${encodeURIComponent(post.id)}`} aria-label={`查看帖子：${heading || '校园照片'}`}>
      {image ? <div className="square-card__media" style={{ aspectRatio: post.ratio || (sticker ? '4 / 5' : '1 / 1') }}>
        {broken ? <span className="square-card__unavailable"><IconImage size={28} />图片暂时无法显示</span> : <img src={image} alt={post.text ? '' : '校园照片'} loading="lazy" onError={() => setBroken(true)} />}
      </div> : <PostTextCover id={post.id} text={heading}/>}
      {image && heading && <h2 className="square-card__text">{heading}</h2>}
    </a>
    <div className="square-card__info">
      {post.location && <p className="square-card__location"><IconLocation size={14} /><span>{post.location}</span></p>}
      <button className={`square-card__like ${post.liked ? 'is-liked' : ''}`} aria-label={`${post.liked ? '取消点赞' : '点赞'}，${post.likes} 赞`} aria-pressed={post.liked} disabled={pending || local} onClick={onLike}>
        <IconHeart size={20} filled={post.liked} /><span>{post.likes}</span>
      </button>
      {/* ⭐ 2026-11-06：点击数（服务端去重统计）。用 span 而不是 button —— 它不可点，
          做成按钮会让人以为能点开什么（与"仅本机"角标同一原则）。 */}
      <span className="square-card__views" data-feed-views title="点开次数">
        <IconEye size={18} /><span>{post.views ?? 0}</span>
      </span>
    </div>
    {local && <div className="square-card__local" data-feed-local-actions>
      <span data-feed-local-tag>仅本机</span>
      <button data-feed-local-republish onClick={onRepublish}>重新发布</button>
      <button data-feed-local-remove onClick={onRemove}>删除</button>
    </div>}
  </article>
}
