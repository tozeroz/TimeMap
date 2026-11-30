/**
 * 领域类型（Round 319 从 `mock.ts` **逐字**搬出）。
 *
 * ⚠️ 这里**只有类型**，没有任何数据。
 * 为什么要有这个文件：原来这些类型与**编造数据**混在同一个 `mock.ts` 里，
 * 于是"想用类型"就不得不 import 那个文件（连带假数据一起进作用域）。
 * 搬出后，"类型"与"假数据"在**物理上**分开 ⇒ 不会再顺手用到后者。
 * （依据：审核 63 的 "production code should not contain importable fabricated business data"）
 */
export interface User {
  id: string
  name: string
  avatar: string
  school?: string
  mbti?: string
  zodiac?: string
  college?: string
  major?: string
  grade?: string
}

export interface FeedPost {
  title?: string
  id: string
  author: User
  text: string
  images: string[]
  /** 配图宽高比（瀑布流错落感的来源；原版是不同尺寸的真实照片，这里按比例还原） */
  ratio?: string
  imageMode?: 'photo' | 'sticker'
  likes: number
  comments: number
  liked: boolean
  /**
   * ⭐ 2026-11-06：点击数（服务端按「同一人同一天只算一次」去重后的点开次数）。
   * 与点赞/评论并列展示；排序用的点击率由服务端算，前端不参与。
   */
  views?: number
  location?: string
  topic?: string
  createdAt: string
  /**
   * 匿名帖（2026-11-05）。为 true 时 `author` 已经是帖内固定随机名称+ 系统头像，
   * 且**不允许**提供作者主页跳转（跳过去就等于点名）。
   */
  anonymous?: boolean
  /**
   * 迁移 050（内容审核）：作者自己的帖子可能是 `pending_review`。
   * 卡片/详情必须据此显示「待审核」，不能让作者以为已经公开。
   */
  status?: 'published' | 'pending_review' | 'rejected' | 'removed'
}

export interface Comment {
  id: string
  author: User
  text: string
  time: string
  likes: number
  replies?: Comment[]
}

export interface ChatThread {
  id: string
  peer: User
  lastMessage: string
  time: string
  unread: number
  messages: ChatMessage[]
}

export interface ChatMessage {
  id: string
  from: 'me' | 'peer'
  text: string
  time: string
}

export interface BoardNote {
  id: string
  author: User
  text: string
  time: string
  color: string
}

export interface GroupChat {
  id: string
  name: string
  memberCount: number
  notice: string
  members: User[]
  messages: ChatMessage[]
}
