import { useEffect, useRef, useState } from 'react'
import { fetchMediaBlobUrl } from '../api/client'
import { IconClose } from './icons'
import './feedbackimage.css'

/** Fetch private screenshots with the current session; never expose a public media URL. */
export function FeedbackImage({ id, index }: { id: string; index: number }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    let alive = true, blobUrl = ''
    void fetchMediaBlobUrl(id).then(result => {
      if (!result.ok) { if (alive) setFailed(true); return }
      blobUrl = result.value
      if (alive) setUrl(blobUrl)
      else URL.revokeObjectURL(blobUrl)
    })
    return () => { alive = false; if (blobUrl) URL.revokeObjectURL(blobUrl) }
  }, [id, attempt])
  return <div className="feedback-image">
    {failed ? <button className="feedback-image__retry" onClick={() => { setFailed(false); setUrl(''); setAttempt(value => value + 1) }}>图片加载失败，点击重试</button>
      : url ? <button className="feedback-image__thumb" aria-label={`查看反馈图片 ${index + 1}`} onClick={() => dialog.current?.showModal()}><img src={url} alt={`反馈图片 ${index + 1}`} onError={() => setFailed(true)} /></button>
      : <span role="status" className="feedback-image__loading">图片加载中…</span>}
    <dialog ref={dialog} className="feedback-image__dialog" aria-label={`反馈图片 ${index + 1} 预览`}>
      <button className="feedback-image__close" aria-label="关闭图片预览" onClick={() => dialog.current?.close()}><IconClose size={24} /></button>
      {url && <img src={url} alt={`反馈图片 ${index + 1} 大图`} />}
    </dialog>
  </div>
}
