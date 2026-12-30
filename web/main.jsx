import { LanguageProvider, useLanguage } from './language.jsx'
import { render } from 'preact'
import './base.css'
import './home.css'
import './workspace.css'
import './dialogs.css'
import './responsive.css'
import { useRef, useState, useEffect, useLayoutEffect } from 'preact/hooks'
import { Settings, Sun, Moon, ArrowRightLeft, History, WifiOff, BrushCleaning, Languages } from 'lucide-preact'
import { Home, useImport, LocalBar } from './import.jsx'
import { IconButton, Confirm, StatusToast, Spinner, api, editable, sizeOf } from './ui.jsx'
import { Jobs, Records } from './queue.jsx'
import { SettingsDialog, FormatDialog, OptionsDialog, PreviewDialog, PathsDialog } from './dialogs.jsx'
import { configFor, formatsFor } from '../shared/formats.mjs'

const readChoices = () => {
  try { return JSON.parse(sessionStorage.getItem('qz-choices')) || {} } catch { return {} }
}

function Header({online,tab,navigate,dark,toggle,settings,n,clearCache,clearing}) {
  const {language,toggleLanguage,t} = useLanguage()
  const [tipHidden,hideTip] = useState(false)
  return <header class="site-header"><div class="header-inner">
    <button class="brand" onClick={()=>navigate('home')} aria-label={t('轻转首页')}><img width="37" height="37" src="/logo.svg" alt=""/><span>{t('轻转')}</span></button>
    <nav aria-label={t('主导航')}>
      <button aria-current={tab==='home'?'page':undefined} onClick={()=>navigate('home')}><ArrowRightLeft size={17}/>{t('格式转换')}{n>0 && <em>{n}</em>}</button>
      <button aria-current={tab==='history'?'page':undefined} onClick={()=>navigate('history')}><History size={18}/>{t('转换记录')}</button>
    </nav>
    <div class="header-tools">
      <div class={'connection ' + online} title={t(online==='on'?'服务只监听本机回环地址':'请检查本地启动窗口')}>
        {online==='off'? <WifiOff size={15}/> : <i/>}<span>{t(online==='on'?'本地引擎就绪':online==='off'?'引擎已断开':'正在连接')}</span>
      </div>
      <div class="tool-separator"/>
      <button class="text-button quiet cache-button" type="button" aria-label={t('清理缓存')}
        aria-describedby="cache-tip" disabled={online!=='on'||clearing} aria-busy={clearing}
        onPointerEnter={()=>hideTip(false)} onFocus={()=>hideTip(false)} onKeyDown={e=>{if(e.key==='Escape') hideTip(true)}}
        onClick={()=>{hideTip(true);clearCache()}}>
        {clearing ? <Spinner size={16}/> : <BrushCleaning size={17}/>}<span>{t(clearing?'清理中…':'清理缓存')}</span>
      </button>
      <span id="cache-tip" role="tooltip" hidden={tipHidden}>{t('清空任务列表、转换记录和临时文件。')}<br/>{t('保留下载文件、原件和正在处理的任务。')}</span>
      <button type="button" class="language-button" onClick={toggleLanguage} lang={language==='en'?'zh-CN':'en'}
        title={language==='en'?'Switch to Chinese / 切换到中文':'切换到英文 / Switch to English'}>
        <Languages size={17}/><span>{language==='en'?'中文':'English'}</span>
      </button>
      <IconButton icon={dark?Sun:Moon} label={t(dark?'切换到浅色模式':'切换到深色模式')} onClick={toggle} size={20}/>
      <IconButton icon={Settings} label={t('设置')} onClick={settings} size={20}/>
    </div>
  </div></header>
}

function App() {
  const {t} = useLanguage()
  const [tab,setTab] = useState(location.hash==='#history'?'history':'home')
  const [caps,setCaps] = useState({})
  const [online,setOnline] = useState('connecting')
  const [jobs,setJobs] = useState([])
  const [overrides,setOverrides] = useState(readChoices)
  const [settings,setSettings] = useState(null)
  const [dialog,modal] = useState(null)
  const [version,refresh] = useState(0)
  const [clearing,setClearing] = useState(false)
  const [cacheVersion,resetCache] = useState(0)
  const [toast,setToast] = useState(null)
  const [dark,setDark] = useState(()=>{try { return localStorage.getItem('qz-theme')==='dark' } catch { return false }})
  const [choosing,setChoosing] = useState(false)
  const [exited,setExited] = useState(false)
  const map = useRef(new Map())
  const notify = (text,kind='success')=>setToast({text,kind})
  const confirm = (title,description,action,onAccept)=>modal({type:'confirm',title,description,action,onAccept})
  const preview = record=>modal({type:'preview',record})
  const close = ()=>modal(null)
  const navigate = next => {
    setTab(next)
    if (location.hash !== (next==='history'?'#history':'')) history.pushState(null,'',next==='history'?'#history':'/')
    window.scrollTo({top:0,behavior:'instant'})
  }
  const act = async (path,body) => {
    try {
      const data = await api(path,body)
      if (data.settings) setSettings(data.settings)
      if (path==='forget') notify('已删除转换记录，本机文件已保留。')
      return data
    } catch(e) {notify(e.message,'error');return null}
  }
  const changeFolder = async () => {
    if (choosing) return
    setChoosing(true)
    const result = await act('pick',{kind:'output'})
    setChoosing(false)
    if (result?.settings && !dialog) notify('输出文件夹已更新')
  }
  const importer = useImport({notify,toQueue:()=>navigate('home'),enabled:online==='on' && !clearing,caps,visible:tab==='home',modal:!!dialog,openPaths:()=>modal({type:'paths'})})
  const count = jobs.length+importer.pending.length
  const active = jobs.filter(j=>['running','queued','saving'].includes(j.status)).length
  const clearCache = async () => {
    if (clearing) return
    setClearing(true)
    try {
      const result = await act('clear-cache',{})
      if (!result) return
      const {bytes,files,records,jobs:removed,failed,active:kept} = result
      if (failed) return notify('已清空转换记录，部分临时文件清理失败，请稍后重试。','error')
      const cleared = t => bytes ? t('已清理 {size} 缓存，本机文件已保留。',{size:sizeOf(bytes)}) : t('已清理缓存，本机文件已保留。')
      const changed = files || records || removed || importer.pending.some(t=>t.error)
      if (kept || importer.pending.some(t=>!t.error)) return notify('已清理闲置缓存，正在处理的任务和本机文件已保留。','info')
      notify(changed ? cleared : '没有需要清理的缓存。',changed ? 'success' : 'info')
    } finally { setClearing(false) }
  }

  useLayoutEffect(()=>{
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.querySelector('meta[name="theme-color"]').content = dark ? '#10171f' : '#f7f9fc'
    try { localStorage.setItem('qz-theme',dark?'dark':'light') } catch {}
  },[dark])
  useEffect(()=>{
    try {
      if (Object.keys(overrides).length) sessionStorage.setItem('qz-choices',JSON.stringify(overrides))
      else sessionStorage.removeItem('qz-choices')
    } catch {}
  },[overrides])
  useEffect(()=>{
    const onNav = ()=>setTab(location.hash==='#history'?'history':'home')
    window.addEventListener('popstate',onNav)
    return ()=>window.removeEventListener('popstate',onNav)
  },[])
  useEffect(()=>{
    const events = new EventSource('/api/events')
    let frame, libraryTimer, onceOnline = false, session
    const sync = () => {
      if (frame) return
      frame = requestAnimationFrame(()=>{
        frame = undefined
        setJobs(Array.from(map.current.values()))
      })
    }
    const prefs = ()=>api('settings').then(setSettings).catch(()=>{})
    events.onmessage = e => {
      const {event,data} = JSON.parse(e.data)
      if (event==='init') {
        if (onceOnline && session && data.session !== session) return location.reload()
        session = data.session
        onceOnline = true
        setOnline('on')
        setCaps(data.caps)
        map.current = new Map(data.jobs.map(j=>[j.id,j]))
        setOverrides(old=>Object.fromEntries(Object.entries(old).filter(([id])=>map.current.has(id))))
        sync()
        prefs()
        refresh(n=>n+1)
      } else if (event==='job') {
        map.current.set(data.id,data)
        sync()
      } else if (event==='removed') {
        data.forEach(id=>map.current.delete(id))
        setOverrides(old=>{
          const next={...old}
          data.forEach(id=>delete next[id])
          return next
        })
        sync()
      } else if (event==='cleared') {
        importer.clearIdle()
        setOverrides({})
        resetCache(n=>n+1)
        modal(d=>['preview','options','format'].includes(d?.type) ? null : d)
      } else if (event==='settings') setSettings(data)
      else if (event==='library') {
        if (!libraryTimer) libraryTimer = setTimeout(()=>{
          libraryTimer = null
          refresh(n=>n+1)
          prefs()
        },200)
      }
    }
    events.onerror = ()=>setOnline('off')
    return ()=>{events.close();cancelAnimationFrame(frame);clearTimeout(libraryTimer)}
  },[])
  useLayoutEffect(()=>{
    document.title = (active ? '(' + t('{count} 个任务',{count:active}) + ') ' : '') + t('轻转') + ' · ' + t(tab==='history'?'转换记录':'本地文件转换器')
  },[active,tab,t])

  const selectFormat = (format,side) => {
    close()
    if (!dialog.targets) return importer.browse(side==='in'?{from:format}:{to:format})
    const targets = dialog.targets.filter(j=>formatsFor(j.media,caps.mac).includes(format))
    setOverrides(old=>{
      const next = {...old}
      for (const j of targets) next[j.id] = configFor(j.media,format)
      return next
    })
    const diff = dialog.targets.length - targets.length
    if (diff) notify(t=>t('已更新 {updated} 项，其他 {skipped} 项不兼容，保留原设置。',{updated:targets.length,skipped:diff}),'info')
  }
  const sameType = dialog?.job ? jobs.filter(j=>editable(j) && j.media.type===dialog.job.media.type && formatsFor(j.media,caps.mac).includes(dialog.value.format)) : []
  const saveOptions = (value,apply) => {
    const targets = apply ? sameType : [dialog.job]
    setOverrides(old=>{
      const next = {...old}
      for (const j of targets) {
        const track = j.id!==dialog.job.id && /^\d+$/.test(value.track) ? 'default' : value.track
        next[j.id] = configFor(j.media,value.format,{...value,track})
      }
      return next
    })
    close()
    if(apply) notify(t=>t('已将转换设置应用到 {count} 个文件',{count:targets.length}))
  }
  const openPrefs = async () => {
    if (!settings || online!=='on') return notify('本地引擎暂未就绪。','info')
    modal({type:'settings'})
    try { setSettings(await api('settings')) } catch {}
  }
  const restartHint = caps.windows ? '请双击“Start FileConvert.cmd”，网页会自动重连。'
    : caps.mac ? '请双击“启动轻转.command”，网页会自动重连。' : '请在项目文件夹中运行 npm start，网页会自动重连。'
  const shutdown = () => confirm('退出本地引擎？',
    t=>(count ? t('未完成的任务将停止，临时文件将清理。') : '') + t('原文件、已保存的结果和记录会保留。') +
      t(caps.windows ? '下次使用时请双击“Start FileConvert.cmd”。'
        : caps.mac ? '下次使用时请双击“启动轻转.command”。' : '下次使用时请在项目文件夹中运行 npm start。'),
    '退出引擎',async ()=>{
      if (await act('shutdown',{confirm:true})) {
        setExited(true)
        map.current.clear()
        importer.pending.forEach(item=>importer.remove(item.id))
        setJobs([])
        setOverrides({})
        setOnline('off')
        navigate('home')
      }
    })
  return <>
    <Header {...{online,tab,navigate,dark,clearCache,clearing}} toggle={()=>setDark(!dark)} settings={openPrefs} n={active}/>
    <main class={tab==='history'?'workspace history-view':count?'workspace has-jobs':'workspace landing'}>
      {online==='off' && <div role="alert" class="connection-error"><WifiOff size={17}/>{t(exited?'本地引擎已退出。':'无法连接本地引擎。')}{t(restartHint)}</div>}
      {tab==='history' ? <Records key={cacheVersion} {...{version,act,notify,confirm,preview}} goHome={()=>navigate('home')}/> : <>
        {count ? <Jobs key={cacheVersion} {...{jobs,importer,act,modal,confirm,notify,preview}} configs={overrides}/> :
          <Home importer={importer} formats={()=>modal({type:'format'})}/>}
        <LocalBar {...{settings,caps,act,changeFolder}}/>
      </>}
    </main>
    {importer.inputs}
    {dialog?.type==='paths' && <PathsDialog importer={importer} close={close}/>}
    {dialog?.type==='format' && <FormatDialog {...dialog} mac={caps.mac} select={selectFormat} close={close} subtitle={dialog.targets?.length===1 ? dialog.targets[0].name : ''}/>}
    {dialog?.type==='options' && <OptionsDialog {...dialog} close={close} save={saveOptions} count={sameType.length}/>}
    {dialog?.type==='settings' && <SettingsDialog {...{settings,caps,act,changeFolder,close,shutdown}}/>}
    {dialog?.type==='preview' && <PreviewDialog {...dialog} act={act} close={close}/>}
    {dialog?.type==='confirm' && <Confirm {...dialog} close={close}/>}
    <StatusToast toast={toast} dismiss={()=>setToast(null)}/>
  </>
}
render(<LanguageProvider><App/></LanguageProvider>,document.getElementById('app'))
