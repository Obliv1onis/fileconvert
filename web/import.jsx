import { useLanguage } from './language.jsx'
import { useState, useEffect, useRef } from 'preact/hooks'
import { ChevronDown, ChevronRight, FolderPlus, HardDrive, Plus, ClipboardList, Upload, ShieldCheck,
  Infinity, Files, Clapperboard, Music2, AudioLines, Image, ArrowRight, X, FolderOpen, Cpu, ArrowUpRight } from 'lucide-preact'
import { apiKey, api, Spinner, Switch, sizeOf, upper, encoderNames } from './ui.jsx'
import { input, extOf, groupOf } from '../shared/formats.mjs'

const presets = [
  {from:'mkv',to:'mp4',caption:'默认保留音轨',tone:'violet',icon:Clapperboard},
  {from:'mp4',to:'mp3',caption:'提取视频音频',tone:'teal',icon:Music2},
  {from:'flac',to:'mp3',caption:'压缩音频体积',tone:'blue',icon:AudioLines},
  {from:'png',to:'jpg',caption:'转换图片格式',tone:'orange',icon:Image}
]
const accepts = [...new Set(Object.values(input).flat())].map(f=>'.'+f).join(',')
async function* walk(entry) {
  if (entry.name.startsWith('.')) return
  if (entry.isFile) {
    yield await new Promise((ok,fail)=>entry.file(ok,fail))
  } else if (entry.isDirectory) {
    const reader = entry.createReader()
    for (;;) {
      const entries = await new Promise((ok,fail)=>reader.readEntries(ok,fail))
      if (!entries.length) break
      for (const child of entries) yield* walk(child)
    }
  }
}

export function useImport({notify, toQueue, enabled, caps, visible, modal, openPaths}) {
  const {t} = useLanguage()
  const fileRef = useRef(null)
  const folderRef = useRef(null)
  const [intent,setIntent] = useState(null)
  const [loading,setLoading] = useState(false)
  const [dragging,setDragging] = useState(false)
  const [pending,setPending] = useState([])
  const tasks = useRef([])
  const refresh = () => setPending([...tasks.current])
  const startTransfers = () => {
    let running = tasks.current.filter(t=>t.req).length
    for (const t of tasks.current) {
      if (running >= 2) break
      if (t.req || t.error) continue
      running++
      t.status = 'loading'
      const req = t.req = new XMLHttpRequest()
      req.open('POST','/api/upload?to=' + (t.to || ''))
      req.setRequestHeader('x-file-name',encodeURIComponent(t.name))
      req.setRequestHeader('x-qz-key',apiKey)
      req.responseType = 'json'
      req.upload.onprogress = e => {
        if (e.lengthComputable) {
          t.progress = Math.round(e.loaded / e.total * 100)
          refresh()
        }
      }
      req.onloadend = () => {
        if (req.status === 200 || t.removed) {
          tasks.current = tasks.current.filter(p=>p.id!==t.id)
        } else {
          t.error = req.response?.error || '读取文件失败，请检查磁盘空间和本地引擎。'
          t.status = 'error'
        }
        t.req = null
        startTransfers()
      }
      req.send(t.file)
    }
    refresh()
  }
  const remove = id => {
    const task = tasks.current.find(p=>p.id===id)
    if (!task) return
    task.removed = true
    tasks.current = tasks.current.filter(p=>p!==task)
    task.req?.abort()
    refresh()
  }
  const clearIdle = () => {
    tasks.current = tasks.current.filter(t=>!t.error)
    if (fileRef.current) fileRef.current.value = ''
    if (folderRef.current) folderRef.current.value = ''
    setIntent(null)
    refresh()
  }
  const add = (list, preset=intent) => {
    if (!enabled) return notify('本地引擎正在连接，请稍后再试。','error')
    const files = Array.from(list)
    if (!files.length) return notify('没有找到可读取的文件。','info')
    let skipped = 0
    for (const file of files) {
      const type = groupOf(extOf(file.name),input)
      if (!type || !file.size || file.name.startsWith('.') || (preset?.from && extOf(file.name)!==preset.from)) {
        skipped++
        continue
      }
      tasks.current.push({id:crypto.randomUUID(),type,name:file.name,file,size:file.size,
        progress:0,status:'waiting',to:preset?.to})
    }
    if (skipped) {
      if (skipped === files.length && preset?.from) notify(t=>t('请选择 {format} 文件，或退出当前快捷转换。',{format:upper(preset.from)}),'error')
      else notify(t=>t('已跳过 {count} 个空文件或不支持的文件。',{count:skipped}),'info')
    }
    if (skipped < files.length) {
      setIntent(null)
      toQueue()
      startTransfers()
    }
  }
  const browse = (preset = intent,folder = false) => {
    setIntent(preset)
    const element = (folder ? folderRef : fileRef).current
    element.accept = preset?.from ? '.' + preset.from : accepts
    element.value = ''
    element.click()
  }
  const native = async (kind,paths) => {
    if (!caps.picker && kind !== 'paths') return browse(intent,kind === 'folder')
    setLoading(true)
    try {
      const result = await api('pick',{kind,paths,to:intent?.to || '',from:intent?.from || ''})
      if (result.cancelled) return
      if (result.skipped) notify(t=>t('已添加 {added} 个文件，跳过 {skipped} 个不支持的文件。',result),'info')
      setIntent(null)
      toQueue()
    } catch(e) {
      if (kind === 'paths') throw e
      notify(e.message,'error')
    }
    finally { setLoading(false) }
  }
  useEffect(()=>{
    const onDrop = async e => {
      e.preventDefault()
      setDragging(false)
      if (modal) return
      const items = Array.from(e.dataTransfer.items || [])
      const entries = items.map(i=>i.webkitGetAsEntry?.()).filter(Boolean)
      if (!entries.some(e=>e.isDirectory)) return add(e.dataTransfer.files)
      setLoading(true)
      try {
        const files = []
        for (const entry of entries) for await (const file of walk(entry)) files.push(file)
        add(files)
      } catch { notify('无法读取部分文件夹，请使用本机直读添加。','error') }
      finally { setLoading(false) }
    }
    const enter = e => {
      if (!Array.from(e.dataTransfer?.types || []).includes('Files')) return
      e.preventDefault()
      if (!modal) setDragging(true)
    }
    const leave = e => { if (!e.relatedTarget) setDragging(false) }
    const paste = e => {
      if (!modal && visible && e.clipboardData?.files?.length) add(e.clipboardData.files)
    }
    window.addEventListener('dragover',enter)
    window.addEventListener('dragleave',leave)
    window.addEventListener('drop',onDrop)
    window.addEventListener('paste',paste)
    return ()=>{
      window.removeEventListener('dragover',enter)
      window.removeEventListener('dragleave',leave)
      window.removeEventListener('drop',onDrop)
      window.removeEventListener('paste',paste)
    }
  },[intent,enabled,visible,modal])
  const inputs = <>
    <input ref={fileRef} type="file" multiple hidden aria-label={t('选择本地文件')} onChange={e=>add(e.currentTarget.files)}/>
    <input ref={folderRef} type="file" multiple webkitdirectory="" hidden aria-label={t('选择文件夹')} onChange={e=>add(e.currentTarget.files)}/>
    {dragging && <div class="drag-cover"><div><Upload size={38}/><strong>{t('松开鼠标添加文件')}</strong></div></div>}
  </>
  return {remove,clearIdle,inputs,pending,browse,native,openPaths,loading,intent,setIntent,mac:caps.mac,windows:caps.windows,picker:caps.picker,enabled}
}

export function FilePicker({importer,small=false}) {
  const {t} = useLanguage()
  const {browse,native,picker,loading,enabled} = importer
  const [expanded,setExpanded] = useState(false)
  const ref = useRef()
  useEffect(()=>{
    if(!expanded) return
    const closeOutside = e=>{if(!ref.current?.contains(e.target)) setExpanded(false)}
    const closeOnKey = e=>{if(e.key==='Escape') setExpanded(false)}
    window.addEventListener('pointerdown',closeOutside)
    window.addEventListener('keydown',closeOnKey)
    return ()=>{
      window.removeEventListener('pointerdown',closeOutside)
      window.removeEventListener('keydown',closeOnKey)
    }
  },[expanded])
  const action = fn => e => {e.stopPropagation();setExpanded(false);fn()}
  return <div class={'picker ' + (small?'small':'')} ref={ref} onClick={e=>e.stopPropagation()}>
    <div class="split-button">
      <button type="button" disabled={!enabled || loading} onClick={action(()=>browse())}>
        {loading ? <Spinner/> : <Plus size={small ? 18 : 22} strokeWidth={2.3}/>}
        {t(loading ? '正在读取' : small ? '添加文件' : '选择文件')}
      </button>
      <span/>
      <button type="button" class="picker-arrow" disabled={!enabled || loading} aria-label={t('更多添加方式')} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><ChevronDown size={17} strokeWidth={2.4}/></button>
    </div>
    {expanded && <div class="picker-menu">
      {picker && <button onClick={action(()=>native('files'))}><HardDrive size={19}/><span><b>{t('本机直读')}</b><small>{t('无需临时复制，适合大文件')}</small></span></button>}
      <button onClick={action(()=>native('folder'))}><FolderPlus size={19}/><span><b>{t('添加文件夹')}</b><small>{t(picker ? '直接读取文件夹和子文件夹' : '包含所有子文件夹')}</small></span></button>
      <button onClick={action(importer.openPaths)}><ClipboardList size={19}/><span><b>{t('粘贴本机路径')}</b><small>{t('按路径直接读取文件或文件夹')}</small></span></button>
    </div>}
  </div>
}

export function Home({importer,formats}) {
  const {t} = useLanguage()
  const {browse,intent,setIntent,native,picker,loading} = importer
  return <>
    <section class="intro">
      <h1>{t('文件格式转换器')}</h1>
      <div class="benefits">
        <span><ShieldCheck/>{t('本地处理')}</span><i/><span><Files/>{t('不限文件大小')}</span><i/><span><Infinity/>{t('不限转换次数')}</span>
      </div>
    </section>
    <section class="dropzone" aria-label={t('拖放文件')} onClick={()=>{if(!loading && importer.enabled) browse()}}>
      <svg class="drop-border" width="100%" height="100%" aria-hidden="true">
        <rect width="100%" height="100%" rx="22" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="8 7"/>
      </svg>
      {intent && <button class="preset-badge" onClick={e=>{e.stopPropagation();setIntent(null)}} aria-label={t('退出快捷转换')}>
        {intent.from && upper(intent.from)}{intent.to && <><ArrowRight size={15}/>{upper(intent.to)}</>}<X size={15}/>
      </button>}
      <img class="drop-art" src="/drop.svg" alt="" draggable="false" fetchpriority="high"/>
      <h2>{intent?.from ? t('拖拽 {format} 文件到这里',{format:upper(intent.from)}) : t('拖拽文件到这里')}</h2>
      <p class="import-tip">{intent?.to ? t('转换为 {format}，可一次添加多个文件',{format:upper(intent.to)}) : t('支持视频、音频和图片，可批量添加')}</p>
      <FilePicker importer={importer}/>
      <button type="button" class="direct" title={t('读取本机原文件，不生成输入副本')} disabled={loading || !importer.enabled}
        onClick={e=>{e.stopPropagation();if (picker) native('files'); else importer.openPaths()}}><HardDrive size={15}/>{t('大文件直读')}<ChevronRight size={13}/></button>
    </section>
    <section class="quick">
      <div class="section-head"><h2>{t('快捷转换')}</h2><button class="text-button more" onClick={formats}>{t('全部格式')}<ChevronRight size={16}/></button></div>
      <div class="preset-grid">
        {presets.map(p=><button key={p.from} class={'preset ' + p.tone + (intent?.from === p.from ? ' selected' : '')}
          disabled={!importer.enabled || loading} onClick={()=>browse({from:p.from,to:p.to})}>
          <span class="shortcut-icon"><p.icon size={24} strokeWidth={2}/></span>
          <span class="preset-body"><strong>{upper(p.from)}<ArrowRight size={16} strokeWidth={2.25}/>{upper(p.to)}</strong><span>{t(p.caption)}</span></span>
          <ArrowUpRight class="corner-arrow" size={15}/>
        </button>)}
      </div>
    </section>
  </>
}
export function LocalBar({settings,caps,act,changeFolder}) {
  const {t} = useLanguage()
  return <div class="local-bar">
    <div class="save-path"><FolderOpen size={17}/><span>{t('输出位置')}</span>
      <button class="path" title={t('打开 {path}',{path:settings?.folder || ''})} onClick={()=>act('reveal',{})}>{settings?.folder || t('读取中…')}</button>
      {caps.picker && <button class="text-button" onClick={changeFolder}>{t('更改')}</button>}
    </div>
    {(caps.h264 || caps.hevc) ?
      <div class="acceleration" title={t('需要重新编码时，优先使用 {encoder}',{encoder:encoderNames(caps)})}><Cpu size={17}/>{t('硬件加速')}
        <Switch value={!!settings?.acceleration} label={t('启用硬件加速')} onChange={acceleration=>act('settings',{acceleration})}/>
      </div> : settings?.free != null && <div class="acceleration"><HardDrive size={16}/>{t('可用空间 {size}',{size:sizeOf(settings.free)})}</div>}
  </div>
}
