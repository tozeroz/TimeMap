import { useEffect, useMemo, useRef, useState } from 'react'
import qrcode from 'qrcode-generator'
import { API_ORIGIN, getAppRelease, type ApiAppRelease } from '../api/client'
import { IconClose } from './icons'
import './appdownload.css'

/** Browser installation entry; uses the same published APK as native update checks. */
export function AppDownloadDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [release, setRelease] = useState<ApiAppRelease | null>(null)
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [size, setSize] = useState<number | null>(null)
  const ua = navigator.userAgent
  const ios = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const wechat = /MicroMessenger/i.test(ua)
  const desktop = !ios && !/Android/i.test(ua) && window.matchMedia('(pointer: fine)').matches
  const apkUrl = useMemo(() => {
    if (!release?.configured || !release.apkUrl) return null
    try {
      const url = new URL(release.apkUrl, API_ORIGIN + '/')
      // Older release manifests use HTTP on our download host; HTTPS pages need HTTPS downloads.
      if (url.protocol === 'http:' && window.location.protocol === 'https:' && url.host === new URL(API_ORIGIN).host) url.protocol = 'https:'
      return ['https:', 'http:'].includes(url.protocol) ? url.href : null
    } catch { return null }
  }, [release])
  const qrPath = useMemo(() => {
    if (!desktop || !apkUrl) return null
    const url = new URL(window.location.href)
    url.search = ''; url.hash = '/me?download=1'
    const code = qrcode(0, 'M')
    code.addData(url.href); code.make()
    const count = code.getModuleCount()
    let path = ''
    for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) {
      if (code.isDark(row, col)) path += `M${col + 4},${row + 4}h1v1h-1z`
    }
    return { path, size: count + 8 }
  }, [desktop, apkUrl])

  useEffect(() => {
    // Wait for the drawer to unmount and restore its focus before opening the dialog.
    const frame = requestAnimationFrame(() => dialog.current?.showModal())
    return () => cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    let alive = true
    void getAppRelease().then(result => {
      if (!alive) return
      if (result.ok) { setRelease(result.value); setPhase('ready') }
      else setPhase('error')
    })
    return () => { alive = false }
  }, [attempt])

  useEffect(() => {
    if (!apkUrl) return
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 6000)
    // Size is optional: a server without CORS/Content-Length must not block downloading.
    void fetch(apkUrl, { method: 'HEAD', signal: controller.signal }).then(response => {
      const bytes = Number(response.headers.get('content-length'))
      if (!controller.signal.aborted && response.ok && Number.isFinite(bytes) && bytes > 0) setSize(bytes)
    }).catch(() => {}).finally(() => window.clearTimeout(timeout))
    return () => { controller.abort(); window.clearTimeout(timeout) }
  }, [apkUrl])

  return <dialog ref={dialog} className="app-download no-scrollbar" aria-labelledby="app-download-title" aria-describedby="app-download-subtitle"
    onClose={onClose} onClick={event => {
      if (event.target !== event.currentTarget) return
      const rect = event.currentTarget.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.current?.close()
    }}>
    <button className="app-download__close" aria-label="关闭下载弹窗" onClick={() => dialog.current?.close()}><IconClose size={22} /></button>
    <img className="app-download__logo" src={`${import.meta.env.BASE_URL}timemap-logo.png`} width="72" height="72" alt="TimeMap 图标" />
    <h2 id="app-download-title">下载 TimeMap</h2>
    <p id="app-download-subtitle" className="app-download__subtitle">把校园生活，装进口袋</p>
    <div className="app-download__release">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m6.7 2.4 1.4 2.4a8 8 0 0 1 7.8 0l1.4-2.4.9.5-1.4 2.5A7.8 7.8 0 0 1 20 11H4a7.8 7.8 0 0 1 3.2-5.6L5.8 2.9zM4 12h16v6a2 2 0 0 1-2 2h-1v2h-2v-2H9v2H7v-2H6a2 2 0 0 1-2-2z"/><circle cx="8" cy="8" r="1" fill="var(--c-surface-sunken)"/><circle cx="16" cy="8" r="1" fill="var(--c-surface-sunken)"/></svg>
      <div><strong>Android 安卓版</strong><span aria-live="polite">{phase === 'loading' ? '正在读取版本信息…' : release?.configured && release.latestVersion ? `v${release.latestVersion}${size ? ` · ${(size / 1024 / 1024).toFixed(1)} MB` : ''}` : '暂无可用版本信息'}</span></div>
    </div>
    {ios ? <p className="app-download__message" role="status">暂仅提供安卓安装包，iPhone / iPad 可继续使用网页版。</p>
      : wechat ? <p className="app-download__message" role="status">请点击微信右上角「…」，选择「在浏览器中打开」后下载安装包。</p>
      : phase === 'error' ? <div className="app-download__message" role="status"><p>版本信息加载失败，请重试。</p><button className="app-download__retry" onClick={() => { setPhase('loading'); setRelease(null); setSize(null); setAttempt(value => value + 1) }}>重新加载</button></div>
      : apkUrl ? <>
        {qrPath && <div className="app-download__qr"><svg role="img" aria-label="手机扫码打开下载页" viewBox={`0 0 ${qrPath.size} ${qrPath.size}`} shapeRendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d={qrPath.path} fill="black"/></svg><p>使用安卓手机扫码下载</p></div>}
        <a className="app-download__button" href={apkUrl}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/></svg>下载安卓安装包</a>
        <p className="app-download__help">下载后打开 APK 文件<br/>按系统提示完成安装</p>
      </> : <button className="app-download__button" disabled>{phase === 'loading' ? '正在加载…' : '安装包暂未提供'}</button>}
    <p className="app-download__footer">暂仅支持安卓设备</p>
  </dialog>
}
