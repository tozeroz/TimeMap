import React, { useCallback, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AmapMap } from '../../../app/src/native/AmapMap'
import { RealMap } from '../../../app/src/native/RealMap'
import { PostReader } from '../../../app/src/components/PostReader'
import { FeedbackScreen } from '../../../app/src/screens/FeedbackScreen'
import { Shell } from '../../../app/src/components/Shell'
import type { MapHandle, MapMarker } from '../../../app/src/native/mapApi'
import type { ApiPostDetail } from '../../../app/src/api/client'
import '../../../app/src/styles/tokens.css'
import '../../../app/src/styles/global.css'

const markers: MapMarker[] = [
  { id: 'fixture-map', placeId: 'fixture-place', place: '测试地点', lat: 39.951, lng: 116.342, color: '#d33',
    postId: 'fixture-post', excerpt: '地图标记测试' },
  { id: 'fixture-bare', placeId: 'fixture-bare-place', place: '无帖地点', lat: 39.9518, lng: 116.3408, color: '#d33' },
  { id: 'fixture-photo', placeId: 'fixture-photo-place', place: '图片地点', lat: 39.9503, lng: 116.3433, color: '#d33',
    postId: 'fixture-photo-post', coverUrl: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="66" height="66"><rect width="66" height="66" fill="#92b584"/></svg>') },
]
function Fixture() {
  const scenario = new URLSearchParams(location.search).get('case')
  const [draft, setDraft] = useState('')
  const ready = useCallback((handle: MapHandle | null) => {
    ;(window as unknown as { feedbackMap: MapHandle | null }).feedbackMap = handle
  }, [])
  const noop = useCallback(() => {}, [])
  const clicked = useCallback((placeId: string, postId?: string) => {
    const state = window as unknown as { feedbackClicks: Array<{ placeId: string; postId?: string }> }
    state.feedbackClicks ??= []
    state.feedbackClicks.push({ placeId, postId })
  }, [])
  const failed = useCallback(() => document.body.dataset.sdkFailed = '1', [])
  if (scenario === 'map-amap' || scenario === 'map-raster') {
    ;(window as unknown as { feedbackMarkers: MapMarker[] }).feedbackMarkers = markers
    return <div style={{ position: 'relative', width: '100%', height: '100vh' }}>
      {scenario === 'map-amap' ? <AmapMap markers={markers} mapRef={ready} onMarkerClick={clicked} onSdkFailed={failed}/>
        : <RealMap markers={markers} mapRef={ready} onMarkerClick={clicked} onTilesFailed={noop}/>}
    </div>
  }
  if (scenario === 'feedback') return <Shell><FeedbackScreen/></Shell>
  const post = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001', author: '测试同学', authorId: null,
    title: '测试帖子标题', body: '测试帖子正文', place: '测试地点', createdAt: '2026-12-02T00:00:00Z',
    images: [], comments: [], likeCount: 0, favoriteCount: 0, commentCount: 0, liked: false, favorited: false,
    allowAnonymousComments: true } as unknown as ApiPostDetail
  return <Shell><PostReader post={post} comments={[]} total={0} busy={false} draft={draft} onDraft={setDraft}
    notice="" offline={false} onLike={noop} onFavorite={noop} onSend={async () => { setDraft(''); return true }}
    onDeleteComment={noop} onMore={noop} onShare={noop} onLikeComment={noop} commentLikeBusy={null} onStep={noop}/></Shell>
}
createRoot(document.getElementById('root')!).render(<Fixture/> )
