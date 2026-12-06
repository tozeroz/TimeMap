import { useState } from 'react'
import { mediaUrl, type TrainingProject } from '../api/client'
import { AdminDialog } from './AdminPrimitives'
import './projectexperience.css'

export function ProjectExperience({ project, className, webLabel = '立即体验' }: { project: TrainingProject; className?: string; webLabel?: string }) {
  const [open, setOpen] = useState(false), [notice, setNotice] = useState(''), [failed, setFailed] = useState(false)
  async function copy() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(project.miniProgramCode!)
      setNotice('口令已复制，请前往微信粘贴使用')
    } catch { setNotice('自动复制失败，请长按或选中下方口令手动复制') }
  }
  if (project.experienceType !== 'mini_program') {
    return project.experienceUrl && /^https?:\/\//i.test(project.experienceUrl)
      ? <a className={className} href={project.experienceUrl} target="_blank" rel="noopener noreferrer">{webLabel} <span aria-hidden="true">↗</span></a> : null
  }
  return <>
    <button type="button" className={className} onClick={() => { setNotice(''); setFailed(false); setOpen(true) }}>体验小程序</button>
    {open && <AdminDialog title="体验小程序" onClose={() => setOpen(false)}>
      <div className="project-experience">
        <h4>{project.miniProgramName || project.name}</h4>
        {project.miniProgramImageId && !failed && <img className="project-experience__code" src={mediaUrl(project.miniProgramImageId)} alt={`${project.miniProgramName || project.name}小程序码`} onError={() => setFailed(true)} />}
        {failed && <p role="alert">小程序码加载失败，可使用下方口令或在微信搜索小程序名称。</p>}
        {project.miniProgramImageId && !failed && <p>用微信扫描小程序码；同一手机上可保存图片后，在微信扫一扫中从相册选择。</p>}
        <p>也可在微信搜索「{project.miniProgramName || project.name}」。</p>
        {project.miniProgramCode && <>
          <label htmlFor={`mini-program-code-${project.id}`}>分享口令</label>
          <textarea id={`mini-program-code-${project.id}`} readOnly rows={3} value={project.miniProgramCode} onFocus={e => e.currentTarget.select()} />
          <button type="button" className="project-experience__copy" onClick={() => void copy()}>复制口令</button>
        </>}
        {notice && <p role="status">{notice}</p>}
        {project.experienceNotes && <p className="project-experience__notes">{project.experienceNotes}</p>}
      </div>
    </AdminDialog>}
  </>
}
