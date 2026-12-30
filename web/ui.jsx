import { engineMessage } from '../shared/messages.mjs'
import { useLanguage } from './language.jsx'
import { useEffect, useRef, useState } from 'preact/hooks'
import { X, LoaderCircle, ChevronDown, FileMusic, FileVideo, FileImage, CircleCheck, CircleAlert, Info } from 'lucide-preact'

export const apiKey = document.querySelector('meta[name="qz-key"]').content
export async function api(path, body) {
  let response
  try {
    response = await fetch('/api/' + path, body === undefined ? {} : {
      method:'POST',headers:{'content-type':'application/json','x-qz-key':apiKey,'x-qz-language':document.documentElement.lang},body:JSON.stringify(body)
    })
  } catch { throw new Error('无法连接本地引擎，请确保启动窗口仍在运行。') }
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || '操作失败，请重试。')
  return data
}

export const sizeOf = n => {
  if (n == null || !isFinite(n)) return '—'
  const i = Math.min(5, !n ? 0 : Math.floor(Math.log(n)/Math.log(1024)))
  return Number((n/1024**i).toFixed(i ? n/1024**i >= 100 ? 0 : 1 : 0)) + ' ' + ['B','KB','MB','GB','TB','PB'][i]
}
export function clock(time) {
  const seconds = Math.floor(time)
  return [seconds >= 3600 ? Math.floor(seconds/3600) : null,Math.floor(seconds/60)%60,seconds%60]
    .filter(n=>n!=null).map(n=>String(n).padStart(2,'0')).join(':')
}
export const upper = f => (f || '').toUpperCase()
const encoders = {videotoolbox:'Apple VideoToolbox',nvenc:'NVIDIA NVENC',qsv:'Intel Quick Sync',amf:'AMD AMF'}
export const encoderNames = caps => [...new Set([caps.h264,caps.hevc].map(driver=>encoders[driver]).filter(Boolean))].join(' / ')
export const codecName = code => ({h264:'H.264', hevc:'HEVC',subrip:'SRT',mov_text:'MOV Text',pcm_s16le:'PCM',pcm_s24le:'PCM',pcm_s24be:'PCM'})[code] || upper(code)
const audioLanguages = {
  eng:['English','英语'],zho:['Chinese','中文'],chi:['Chinese','中文'],jpn:['Japanese','日语'],
  kor:['Korean','韩语'],spa:['Spanish','西班牙语'],fre:['French','法语'],fra:['French','法语'],
  deu:['German','德语'],ger:['German','德语'],yue:['Cantonese','粤语'],und:['','']
}
export function trackName(a,i,{language,t}) {
  const lang = audioLanguages[a.lang]?.[language==='en'?0:1] ?? a.lang
  return [String(i+1), lang,a.title && a.title !== lang ? a.title : '',codecName(a.codec),
    a.channels ? t('{count} 声道',{count:a.channels}) : '',a.default ? t('默认') : ''].filter(Boolean).join(' · ')
}
export const dayTime = (n,language) => new Date(n).toLocaleString(language==='zh'?'zh-CN':'en-US',
  {month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
export const busy = j => ['running','queued','saving','cancelling'].includes(j.status)
export const editable = j => !!j.media && ['ready','error','cancelled'].includes(j.status)

export function IconButton({icon:Icon,label,cls='',size=19, ...props}) {
  return <button type="button" class={'icon-button ' + cls} title={label} aria-label={label} {...props}><Icon size={size}/></button>
}
export function Spinner({size = 18}) {
  const {t} = useLanguage()
  return <LoaderCircle class="spinner" size={size} aria-label={t('处理中')}/>
}
export function Switch({value,onChange,label,disabled}) {
  return <button type="button" role="switch" aria-checked={value} disabled={disabled} aria-label={label} class={'switch ' + (value ? 'on' : '')} onClick={()=>onChange(!value)}><span/></button>
}
export function Select({value,onChange,options,label,disabled,cls=''}) {
  return <span class={'select ' + cls}>
    <select value={value} disabled={disabled} aria-label={label} onChange={e=>onChange(e.currentTarget.value)}>
      {options.map(([val,text])=><option key={val} value={val}>{text}</option>)}
    </select>
    <ChevronDown size={16}/>
  </span>
}
export function Segment({options, value, onChange,label}) {
  return <div class="segments" role="group" aria-label={label}>
    {options.map(([v,name])=><button key={v} type="button" aria-pressed={v===value} onClick={()=>onChange(v)}>{name}</button>)}
  </div>
}
export function Modal({title,sub,close,children,footer,cls='',icon:Icon}) {
  const {t} = useLanguage()
  const dialog = useRef(null)
  const startedOutside = useRef(false)
  useEffect(()=>{
    const el = dialog.current
    const previous = document.activeElement
    el.showModal()
    const overflow = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    el.querySelector('[data-focus]')?.focus()
    return () => {
      el.close()
      document.documentElement.style.overflow = overflow
      previous?.focus?.({preventScroll:true})
    }
  },[])
  return <dialog ref={dialog} aria-label={title} class={'modal ' + cls} onCancel={e=>{e.preventDefault();close()}}
    onPointerDown={e=>{startedOutside.current = e.target === dialog.current}}
    onClick={e=>{if(e.target === dialog.current && startedOutside.current) close()}}>
    <div class="modal-inner">
      <header class="modal-head">
        <div class="modal-title">{Icon && <span class="modal-symbol"><Icon size={21}/></span>}
          <div><h2>{title}</h2>{sub && <p title={sub}>{sub}</p>}</div>
        </div>
        <IconButton icon={X} label={t('关闭')} onClick={close} size={21}/>
      </header>
      <div class="modal-content">{children}</div>
      {footer && <div class="modal-footer">{footer}</div>}
    </div>
  </dialog>
}
export function Confirm({title, description, action, close, onAccept}) {
  const {t} = useLanguage()
  return <Modal title={t(title)} close={close} cls="confirm" footer={<>
    <button class="button neutral" onClick={close}>{t('取消')}</button>
    <button class="button destructive" onClick={()=>{close();onAccept()}}>{t(action)}</button>
  </>}>
    <p class="confirm-text">{typeof description==='function' ? description(t) : t(description)}</p>
  </Modal>
}
export function FileIcon({type,size=25}) {
  const Icon = ({audio:FileMusic,image:FileImage,video:FileVideo})[type] || FileVideo
  return <span class={'file-icon tone-' + type}><Icon size={size}/></span>
}
export function StatusToast({toast,dismiss}) {
  const {t} = useLanguage()
  useEffect(()=>{
    if (!toast) return
    const timer = setTimeout(dismiss,toast.kind === 'error' ? 6000 : 3300)
    return ()=>clearTimeout(timer)
  },[toast])
  if(!toast) return null
  const Icon = toast.kind === 'error' ? CircleAlert : toast.kind === 'info' ? Info : CircleCheck
  return <div role="status" class={'toast ' + toast.kind}>
    <Icon size={19}/><span>{typeof toast.text==='function' ? toast.text(t) : engineMessage(t,toast.text)}</span><IconButton label={t('关闭提示')} icon={X} size={15} onClick={dismiss}/>
  </div>
}
export function Thumb({job}) {
  const [broken,setBroken] = useState(false)
  return job.media?.thumbnail && !broken ? <img src={'/api/thumb/' + job.id} alt="" loading="lazy" onError={()=>setBroken(true)}/> :
    <FileIcon type={job.media?.type || job.type || 'video'}/>
}
