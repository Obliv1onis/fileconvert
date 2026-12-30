import { engineMessage, strategyText } from '../shared/messages.mjs'
import { useLanguage } from './language.jsx'
import { useState, useEffect } from 'preact/hooks'
import { ArrowRight, ArrowRightLeft, ChevronDown, ChevronRight, ChevronLeft, CircleAlert, CircleCheck, Ban, FolderOpen, Download, SlidersHorizontal,
  X, Trash2, RotateCcw, Play, Search, History, HardDrive, Eye } from 'lucide-preact'
import { FilePicker } from './import.jsx'
import { FileIcon, Thumb, Spinner, IconButton, busy, editable, sizeOf, upper, codecName, clock, dayTime, api, Segment } from './ui.jsx'
import { groupOf, describe, input, formatsFor, selectedSubs } from '../shared/formats.mjs'

export function ResultActions({result,act,preview}) {
  const {t} = useLanguage()
  return <div class="row-actions">
    <IconButton label={t('预览')} icon={Eye} onClick={()=>preview(result)}/>
    <IconButton label={t('显示文件')} icon={FolderOpen} onClick={()=>act('reveal',{id:result.id})}/>
    <a class="icon-button" title={t('另存为')} aria-label={t('另存为')} download={result.name} href={'/api/download/' + result.id}><Download size={18}/></a>
  </div>
}
function Meter({progress,unknown=false}) {
  return <div class={'meter ' + (unknown?'unknown':'')} role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(progress)}><i style={{width:progress + '%'}}/></div>
}
function ItemIdentity({job}) {
  const {t} = useLanguage()
  const m = job.media
  const properties = [
    upper(job.ext),
    sizeOf(job.size),m?.duration ? clock(m.duration) : '',
    m?.width ? m.width + ' × ' + m.height : '',
    codecName(m?.video?.codec || m?.audios?.[0]?.codec),
    m?.audios?.length>1 ? t('{count} 条音轨',{count:m.audios.length}) : ''
  ]
  return <div class="identity">
    <div class="thumbnail"><Thumb job={{...job,type:job.type || groupOf(job.ext,input)}}/></div>
    <div class="identity-details">
      <div class="file-title"><strong title={job.name}>{job.name}</strong>{job.local && <span class="native-mark" title={t('本机直读')}><HardDrive size={12}/>{t('直读')}</span>}</div>
      <div class="properties">{properties.filter(Boolean).map((p,i)=><span key={i}>{p}</span>)}</div>
    </div>
  </div>
}
function Transfer({item,remove}) {
  const {t} = useLanguage()
  return <article class="job transfer">
    <ItemIdentity job={item}/>
    <div class="transfer-info">
      {item.error ? <span class="row-error"><CircleAlert size={16}/>{engineMessage(t,item.error)}</span> : <>
        <div class="progress-note">{t(item.status==='waiting'?'等待读取':'正在读取到本机')}<strong>{item.progress}%</strong></div>
        <Meter progress={item.progress}/>
      </>}
    </div>
    <IconButton label={t('取消添加')} icon={X} onClick={()=>remove(item.id)}/>
  </article>
}
function Job({job,c,showFormat,showOptions,act,preview,start}) {
  const {t} = useLanguage()
  const {id,status:s,error,media:m,progress,result} = job
  const done = s === 'done'
  const active = busy(job)
  const canEdit = editable(job)
  const stop = () => act('cancel',{ids:[id]})
  const skipped = canEdit && groupOf(c.format)==='video' && c.subs!=='none' && m.subs.length - selectedSubs(m,c).length
  return <article class={'job ' + s}>
    <ItemIdentity job={job}/>
    {s === 'probing' ? <div class="job-state"><Spinner/>{t('正在分析文件…')}</div> :
      !m ? <div class="job-state failed"><CircleAlert size={16}/>{engineMessage(t,error)}</div> :
      done ? <div class="job-state success"><div><CircleCheck size={17}/>{t(result.audioVerified ? '完成 · 音频已验证' : '转换完成')}</div>
        <span title={result.name}>{upper(result.format)} · {sizeOf(result.size)} · {Math.max(.1,result.elapsed/1000).toFixed(1)} {t('秒')}</span>
      </div> :
      active ? <div class="job-state processing">
        <div class="progress-note">
          <span>{s==='running'?strategyText(t,job.strategy):t(s==='queued'?'等待转换':s==='saving'?'正在保存':'正在取消')}</span>
          {s==='running' && <strong>{Math.floor(progress)}%</strong>}
        </div>
        <Meter progress={progress} unknown={s==='running' && !m.duration}/>
        {s==='running' && <small>{[upper(c.format),job.speed ? job.speed.toFixed(1) + '×' : '',job.eta>0 ? t('剩余约 {time}',{time:clock(job.eta)}) : ''].filter(Boolean).join('  ·  ')}</small>}
      </div> :
      <div class="job-target">
        <div class="target-select"><ArrowRight class="to-icon" size={18}/>
          <button class="select-fmt" aria-label={t('输出格式') + ' ' + upper(c.format)} onClick={()=>showFormat(job)}>{upper(c.format)}<ChevronDown size={16}/></button>
          <IconButton label={t('转换设置')} icon={SlidersHorizontal} onClick={()=>showOptions(job)}/>
        </div>
        <span class="job-plan">{strategyText(t,describe(m,c))}</span>
      </div>}
    <div class="end-actions">
      {done && <ResultActions result={result} act={act} preview={preview}/>}
      {active && <button disabled={s==='cancelling'||s==='saving'} class="button neutral small" onClick={stop}><Ban size={15}/>{t('取消')}</button>}
      {canEdit && <button class="start-one" onClick={()=>start([job])}>{s==='ready'? <><Play size={14} fill="currentColor"/>{t('转换')}</> : <><RotateCcw size={15}/>{t('重试')}</>}</button>}
      {!active && <IconButton label={t('移除')} icon={X} cls="remove" size={18} onClick={()=>act('remove',{ids:[id]})}/>}
    </div>
    {(job.note || (m && error) || !!skipped || s==='cancelled') && <div class={'item-hint ' + (error?'danger':'')}>
      <CircleAlert size={14}/>{engineMessage(t,error || job.note) || (s==='cancelled' ? t('已取消转换，原文件未更改。') : t('{count} 条字幕无法导出至当前格式，可在转换设置中查看。',{count:skipped}))}
    </div>}
  </article>
}

export function Jobs({jobs,configs,importer,act,modal,confirm,preview}) {
  const {t} = useLanguage()
  const {pending} = importer
  const count = jobs.length + pending.length
  const batchSize = 30
  const [page,setPage] = useState(0)
  const pages = Math.ceil(count/batchSize)
  const currentPage = Math.max(0,Math.min(page,pages-1))
  const first = currentPage * batchSize
  const last = first + batchSize
  const changePage = step => {
    setPage(currentPage+step)
    window.scrollTo({top:0,behavior:'instant'})
  }
  const ready = jobs.filter(editable)
  const processing = jobs.filter(busy)
  const done = jobs.filter(j=>j.status==='done')
  const pendingLoad = pending.some(j=>!j.error) || jobs.some(j=>j.status==='probing')
  const config = j => editable(j) ? configs[j.id] || j.config : j.config
  const allFormats = [...new Set(ready.map(j=>config(j).format))]
  const groupFormat = allFormats.length === 1 ? allFormats[0] : ''
  const removeAll = () => {
    const removable = jobs.filter(j=>!busy(j))
    const op = () => {
      pending.forEach(t=>importer.remove(t.id))
      if (removable.length) act('remove',{ids:removable.map(j=>j.id)})
    }
    if (!pending.length && removable.every(j=>j.status==='done')) op()
    else confirm('清空列表？','将移除未在转换的任务并释放临时文件。已保存的文件和原件不受影响。','清空列表',op)
  }
  const start = async selected => {
    for (let i=0;i<selected.length;i+=200) {
      const items = selected.slice(i,i+200).map(j=>({id:j.id,config:config(j)}))
      if (!await act('start',{items})) break
    }
  }
  const showFormat = job => {
    const targets = job ? [job] : ready
    const allowed = [...new Set(targets.flatMap(j=>formatsFor(j.media,importer.mac)))]
    modal({type:'format',targets,current:job ? config(job).format : groupFormat,allowed})
  }
  const showOptions = job => modal({type:'options',job,value:config(job)})
  const completed = done.length === count
  return <section class="queue-view">
    <div class="page-title">
      <h1>{t('转换队列')} <span>{count}</span></h1>
      <FilePicker importer={importer} small/>
    </div>
    <div class="queue-box">
      <div class="queue-toolbar">
        {ready.length ? <div class="bulk"><span>{t('全部转换为')}</span><button class="select-fmt" disabled={pendingLoad} onClick={()=>showFormat(null)}>{upper(groupFormat) || t('按文件设置')}<ChevronDown size={15}/></button></div>
          : <span class="live-state">{pendingLoad?t('正在读取文件'):processing.length ? t('{count} 个任务处理中',{count:processing.length}) : t(completed ? '已全部完成' : '任务列表')}</span>}
        <button class="text-button quiet" onClick={removeAll} disabled={processing.length===count}><Trash2 size={16}/>{t('清空列表')}</button>
      </div>
      <div class="job-list">
        {jobs.slice(first,last).map(j=><Job job={j} c={config(j)} key={j.id} {...{showFormat,showOptions,act,preview,start}}/>)}
        {last>jobs.length && pending.slice(Math.max(0,first-jobs.length),last-jobs.length).map(t=><Transfer key={t.id} item={t} remove={importer.remove}/>)}
      </div>
      <div class="queue-bottom">
        <div class="batch-info">{t('共 {count} 个文件',{count})} <i>·</i> {sizeOf([...jobs,...pending].reduce((sum,j)=>sum+j.size,0))}{done.length>0 && <span>{t('已完成 {done}/{total}',{done:done.length,total:count})}</span>}</div>
        {pages>1 && <div class="pages">
          <IconButton label={t('上一页任务')} icon={ChevronLeft} disabled={currentPage===0} onClick={()=>changePage(-1)}/>
          {currentPage+1} / {pages}
          <IconButton label={t('下一页任务')} icon={ChevronRight} disabled={currentPage+1===pages} onClick={()=>changePage(1)}/>
        </div>}
        <div class="batch-actions">
          {processing.length>0 && <button class="text-button quiet" onClick={()=>act('cancel',{ids:processing.map(j=>j.id)})}>{t('取消全部')}</button>}
          {completed ? <button class="button primary" onClick={()=>act('reveal',{})}><FolderOpen size={18}/>{t('打开输出文件夹')}</button> :
            <button class="button primary" disabled={!ready.length || pendingLoad || !importer.enabled} onClick={()=>start(ready)}>
              {pendingLoad ? <><Spinner/>{t('正在读取')}</> : processing.length && !ready.length ? <><Spinner/>{t('转换中')}</> :
                <><ArrowRightLeft size={19}/>{t('开始转换')}{ready.length>1 && ' (' + ready.length + ')'}</>}
            </button>}
        </div>
      </div>
    </div>
    <div class="queue-tip">{t('可继续拖入文件或文件夹，关闭网页后本地引擎会继续执行已开始的任务。')}</div>
  </section>
}

export function Records({version,act,notify,confirm,preview,goHome}) {
  const {t,language} = useLanguage()
  const [query,setQuery] = useState('')
  const [type,setType] = useState('')
  const [offset,setOffset] = useState(0)
  const [result,setResult] = useState(null)
  useEffect(()=>{
    let stopped = false
    const timer = setTimeout(async ()=>{
      try {
        const page = await api('history?' + new URLSearchParams({query,type,offset}))
        if (!stopped) {
          if (!page.records.length && offset) setOffset(Math.max(0,offset-50))
          else setResult(page)
        }
      } catch(e) { if (!stopped) notify(e.message,'error') }
    },query ? 140 : 0)
    return ()=>{stopped=true;clearTimeout(timer)}
  },[version,query,type,offset])
  const clear = ()=>confirm('清空全部转换记录？','此操作将清空所有本机历史记录，已转换的文件仍保留在原位置。','清空记录',()=>act('forget',{all:true}))
  const total = result?.total || 0
  return <section class="records">
    <div class="page-title"><h1>{t('转换记录')}</h1>
      <button class="text-button quiet" disabled={!total && !query && !type} onClick={clear}><Trash2 size={17}/>{t('清空记录')}</button>
    </div>
    <div class="record-toolbar">
      <Segment label={t('筛选历史记录')} options={[['',t('全部')],['video',t('视频')],['audio',t('音频')],['image',t('图片')]]} value={type} onChange={v=>{setType(v);setOffset(0)}}/>
      <div class="search-field"><Search size={17}/><input value={query} placeholder={t('搜索文件名')} aria-label={t('搜索文件名')} onInput={e=>{setQuery(e.currentTarget.value);setOffset(0)}}/>{query && <IconButton label={t('重置')} icon={X} onClick={()=>setQuery('')}/>}</div>
    </div>
    <div class="queue-box">
      {!result ? <div class="quiet-empty"><Spinner/></div> : !total ? <div class="history-empty">
        <div class="empty-icon"><History size={35}/></div>
        <h2>{t(query || type ? '没有匹配的转换记录' : '还没有转换记录')}</h2>
        <p>{t(query || type ? '尝试更换筛选条件或文件名。' : '在本机完成转换后，可以在这里查看和打开文件。')}</p>
        <button class="button primary" onClick={query || type ? ()=>{setQuery('');setType('')} : goHome}>{t(query || type ? '重置筛选' : '去转换文件')}<ArrowRight size={17}/></button>
      </div> :
        result.records.map(r=><article class="record" key={r.id}>
          <div class="identity"><FileIcon type={r.type}/><div class="identity-details">
            <button class="record-name" title={r.name} onClick={()=>preview(r)}>{r.name}</button>
            <span class="record-path" title={r.folder}>{r.audioVerified && <span class="verified">{t(r.repairedFrom ? '音频已修复' : '音频已验证')} · </span>}{r.folder}</span>
          </div></div>
          <div class="record-format"><strong>{upper(r.original.split('.').at(-1))}<ArrowRight size={14}/>{upper(r.format)}</strong><span>{sizeOf(r.size)}</span></div>
          <time dateTime={new Date(r.finished).toISOString()}>{dayTime(r.finished,language)}</time>
          <div class="end-actions"><ResultActions result={r} act={act} preview={preview}/>
            <IconButton icon={Trash2} size={17} label={t('删除此记录')} cls="remove" onClick={()=>confirm('删除此记录？',t=>t('只删除“{name}”的记录，将保留本机文件。',{name:r.name}),'删除记录',()=>act('forget',{id:r.id}))}/>
          </div>
        </article>)}
    </div>
    {total>50 && <div class="pages"><IconButton label={t('上一页')} disabled={!offset} icon={ChevronLeft} onClick={()=>setOffset(offset-50)}/>
      {offset+1} – {Math.min(offset+50,total)} / {total}
      <IconButton label={t('下一页')} disabled={total<=offset+50} icon={ChevronRight} onClick={()=>setOffset(offset+50)}/>
    </div>}
  </section>
}
