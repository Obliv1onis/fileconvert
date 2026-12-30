import { engineMessage, strategyText, layoutText } from '../shared/messages.mjs'
import { useLanguage } from './language.jsx'
import { useState } from 'preact/hooks'
import { Cpu, HardDrive, FolderOpen, ShieldCheck, FileVideo, FileMusic, FileImage, SlidersHorizontal, Search,
  Check, Settings, Gauge, Download, CircleAlert, ArrowRight, X, Layers, Info, Power } from 'lucide-preact'
import { input, output, labels, groupOf, configFor, describe, copyVideo, mp4Family, selectedSubs, switchable, qualityLabels, modes, audioMatches, directAudio, keepAudio, videoAudioPlan, channelName } from '../shared/formats.mjs'
import { Modal, Switch, Segment, Select, IconButton, FileIcon, upper, sizeOf, trackName, codecName, clock, encoderNames } from './ui.jsx'

const icons = {video:FileVideo,audio:FileMusic,image:FileImage}
const lossless = ['flac','wav','aiff']
const compressedImages = ['jpg','webp','avif','heic']
const localOptions = (options,t) => Object.entries(options).map(([value,label])=>[value,t(label)])
const asNumbers = (ns,suffix='') => ns.map(n=>[n,n+suffix])

export function PathsDialog({close,importer}) {
  const {t} = useLanguage()
  const [paths,setPaths] = useState('')
  const [error,setError] = useState('')
  const submit = async () => {
    setError('')
    try { await importer.native('paths',paths); close() }
    catch (e) { setError(e.message) }
  }
  return <Modal title={t('粘贴本机路径')} icon={HardDrive} cls="path-modal" close={close} footer={<>
    <button class="button neutral" onClick={close}>{t('取消')}</button>
    <button class="button primary" disabled={!paths.trim() || importer.loading} onClick={submit}>{t(importer.loading?'正在读取':'直接添加')}</button>
  </>}>
    {importer.mac && <p>{t('在访达中选中文件或文件夹，按')} <kbd>⌥</kbd> + <kbd>⌘</kbd> + <kbd>C</kbd> {t('复制路径。')}</p>}
    {importer.windows && <p>{t('在文件资源管理器中选中文件或文件夹，按住 Shift 并单击鼠标右键，选择“复制为路径”。')}</p>}
    <textarea data-focus rows="5" spellcheck={false} value={paths} aria-label={t('本机文件路径')}
      placeholder={t(importer.windows ? '每行一条完整路径，例如 D:\\Videos\\录像.mkv' : '每行一条完整路径，例如 ~/Movies/录像.mkv')} onInput={e=>setPaths(e.currentTarget.value)}/>
    <p class="note">{t('直接读取原件，无需临时复制。添加文件夹会包含子文件夹中的媒体文件。')}</p>
    {error && <div role="alert" class="warning"><CircleAlert size={16}/>{engineMessage(t,error)}</div>}
  </Modal>
}

export function FormatDialog({allowed,current,select,close,mac,subtitle}) {
  const {t} = useLanguage()
  const catalog = !allowed
  const [query,setQuery] = useState('')
  const [side,setSide] = useState('out')
  const available = side === 'in' ? input : output
  const groups = Object.keys(available).map(type=>{
    const formats = (side === 'in' ? input[type] : Object.keys(output[type])).filter(f=>{
      if (side === 'out' && !mac && f==='heic') return false
      if (allowed && !allowed.includes(f)) return false
      const searchTerm = query.toLowerCase().trim().replace(/^\./,'')
      return [f,labels[type],t(labels[type]),output[type][f],t(output[type][f])].join(' ').toLowerCase().includes(searchTerm)
    })
    return {type,formats,Icon:icons[type]}
  }).filter(group=>group.formats.length)
  return <Modal title={t(catalog ? '全部格式' : '选择输出格式')} sub={subtitle} close={close} cls="format-modal" icon={Layers}>
    {catalog && <Segment label={t('查看格式')} value={side} onChange={setSide} options={[['out',t('输出格式')],['in',t('输入格式')]]}/>}
    <div class="search-field"><Search size={17}/><input data-focus value={query} onInput={e=>setQuery(e.currentTarget.value)} placeholder={t('搜索格式，如 MP4、MP3')} aria-label={t('搜索格式')}/>{query && <IconButton icon={X} size={16} label={t('清空搜索')} onClick={()=>setQuery('')}/>}</div>
    <div class="format-scroll">
      {groups.map(({type,formats,Icon})=><section class={'format-group tone-' + type} key={type}>
        <h3><Icon size={18}/>{t(labels[type])}<span>{formats.length}</span></h3>
        <div class={'format-grid ' + (side==='in'?'input-grid':'')}>
          {formats.map(f=><button key={f} class={'format-option ' + (current===f?'active':'')}
            onClick={()=>select(f,side)}>
            <span>{upper(f)}{current===f && <Check size={15}/>}</span>
            {side==='out' && <small>{t(f==='gif' && !catalog && allowed?.includes('mp4') ? '视频转动图' : output[type][f])}</small>}
          </button>)}
        </div>
      </section>)}
      {!groups.length && <div class="quiet-empty">{t('没有找到匹配的格式')}</div>}
    </div>
    {catalog && <div class="format-foot"><Info size={15}/>{t(side==='out' ? '选择目标格式后添加文件，可用格式取决于原文件。' : '选择输入格式可直接筛选对应的文件。')}</div>}
  </Modal>
}

function Row({label,hint,children,stack=false}) {
  return <div class={'option-row ' + (stack ? 'stack' : '')}>
    <div><strong>{label}</strong>{hint && <p>{hint}</p>}</div>{children}
  </div>
}

export function OptionsDialog({job,value,close,save,count}) {
  const {t,language} = useLanguage()
  const m = job.media
  const [c,set] = useState(value)
  const [apply,setApply] = useState(false)
  const f = c.format
  const group = groupOf(f)
  const isVideo = group === 'video'
  const copy = isVideo && copyVideo(m,c)
  const hasModes = switchable.includes(f)
  const retained = selectedSubs(m,c)
  const skipped = m.subs.length - retained.length
  const strict = c.mode === 'copy'
  const change = patch=>set(old=>configFor(m,f,{...old,...patch}))
  const audioPlan = isVideo && mp4Family.includes(f) ? videoAudioPlan(m,c) : []
  const surround = audioPlan[0]?.stereo ? audioPlan[1] : null
  const soundHint = surround
    ? t(surround.copy ? '默认播放 AAC 立体声，同时保留原始 {codec} {layout} 音轨。' : '默认播放 AAC 立体声，另存一条 AAC {layout} 音轨。',{
      codec:codecName(surround.source.codec),layout:layoutText(t,channelName(surround.source))
    })
    : keepAudio(m,f) ? t('转换后会检查默认音轨能否解码。') : ''
  const trackOptions = [
    ...([...switchable,'webm','ts'].includes(f) ? [['all',t('保留全部音轨')]] : []),
    ['default',t('默认音轨')],
    ...m.audios.map((a,i)=>[String(a.index),trackName(a,i,{language,t})]),
    ...(isVideo && !keepAudio(m,f) ? [['none',t('移除音频')]] : [])
  ]
  const mip = m.video && [m.width + ' × ' + m.height,codecName(m.video.codec),m.video.hdr?'HDR':''].filter(Boolean)
  const info = [upper(job.ext),...(mip || []), m.audios.length ? t('{count} 条音轨',{count:m.audios.length}) : '',m.subs.length ? t('{count} 条字幕',{count:m.subs.length}) : ''].filter(Boolean)
  const tooltip = strict ? '只复制原始流。编码不兼容时将提示失败，不自动转码。' :
    c.mode === 'auto' && hasModes ? (copy ? '优先直接复制源视频。音频和文字字幕按容器兼容性处理。' : '当前编码或分辨率需要转码，将使用 H.264。') : ''
  const isAudio = group === 'audio'
  const invalid = isVideo && strict && skipped > 0 && c.subs !== 'none'
  return <Modal title={t('转换设置 · {format}',{format:upper(f)})} sub={job.name} close={close} icon={SlidersHorizontal} cls="options-modal" footer={<>
    {count > 1 && <label class="apply-all"><input type="checkbox" checked={apply} onChange={e=>setApply(e.currentTarget.checked)}/>{t('应用到同类文件')}</label>}
    <button class="button neutral" onClick={close}>{t('取消')}</button><button class="button primary" disabled={invalid} onClick={()=>save(c,apply)}>{t('确定')}</button>
  </>}>
    <div class="plan">
      <span>{info.join('  ·  ')}</span><ArrowRight size={16}/><strong>{strategyText(t,describe(m,c))}</strong>
    </div>
    {isVideo && <>
      {hasModes && <Row label={t('视频模式')} stack>
        <Segment label={t('视频模式')} value={c.mode} options={localOptions(modes,t)} onChange={mode=>change({mode,...(mode==='copy'?{size:0}:{})})}/>
        {tooltip && <p>{t(tooltip)}</p>}
      </Row>}
      {!copy && <Row label={t('画质')}><Segment options={localOptions(qualityLabels,t)} label={t('视频画质')} value={c.quality} onChange={quality=>change({quality})}/></Row>}
      {!strict && <Row label={t('分辨率')} hint={t('仅缩小，保持原始比例')}>
        <Select label={t('分辨率')} value={c.size} options={[[0,t('保持原始分辨率')],...asNumbers([2160,1080,720,480],'p')]} onChange={n=>change({size:+n})}/>
      </Row>}
    </>}
    {(isVideo || isAudio) && m.audios.length > 0 && (m.type==='video' || m.audios.length>1) && <Row label={t(isAudio?'提取音轨':'音轨')} stack={m.audios.length>1 || !!soundHint}>
      <Select label={t('音轨')} value={c.track} options={trackOptions} onChange={track=>change({track})}/>
      {soundHint && <p>{soundHint}</p>}
    </Row>}
    {isVideo && !m.audios.length && <p class="detail-note">{t('原视频没有音轨，转换后仍然无声。')}</p>}
    {isVideo && m.subs.length > 0 && <Row label={t('字幕')} hint={t(hasModes ? '保留兼容轨道，MP4 文字字幕可能失去原样式。' : '当前容器不导出字幕。')}>
      <Switch label={t('保留兼容字幕')} disabled={!hasModes} value={hasModes && c.subs==='auto'} onChange={on=>change({subs:on?'auto':'none'})}/>
    </Row>}
    {isVideo && m.subs.length > 0 && <div class="track-details">{m.subs.map((s,i)=><div key={s.index}><span>{trackName(s,i,{language,t})}</span>
      <span>{t(retained.includes(s) ? (f==='mkv' || s.codec==='mov_text' ? '保留' : '转为文字字幕') : '不导出')}</span></div>)}</div>}
    {isVideo && mp4Family.includes(f) && <Row label={t('优化在线播放')} hint={t('将索引移至开头，大文件会增加写入时间。')}>
      <Switch value={c.faststart} label={t('优化在线播放')} onChange={faststart=>change({faststart})}/>
    </Row>}
    {isAudio && audioMatches(m,c) && <Row label={t('保留原音轨')} hint={t('直接复制所选音轨，无需重新编码，保留原始音质。')}>
      <Switch label={t('保留原音轨')} value={c.originalAudio} onChange={originalAudio=>change({originalAudio})}/>
    </Row>}
    {isAudio && !directAudio(m,c) && <>
      {!lossless.includes(f) && <Row label={t('音频码率')}>
        <Select label={t('音频码率')} value={c.bitrate} onChange={n=>change({bitrate:+n})}
          options={asNumbers(f==='wma'?[96,128,160,192]:[96,128,160,192,256,320],' kbps')}/>
      </Row>}
      {f !== 'opus' && <Row label={t('采样率')}>
        <Select label={t('采样率')} value={c.rate} onChange={n=>change({rate:+n})} options={[[0,t('自动匹配')],[44100,'44.1 kHz'],[48000,'48 kHz'],...(lossless.includes(f)?[[96000,'96 kHz']]:[])]}/>
      </Row>}
      {f !== 'ogg' && <Row label={t('声道')}>
        <Select label={t('声道')} value={c.channels} onChange={n=>change({channels:+n})} options={[[0,t('自动匹配')],[2,t('立体声')],[1,t('单声道')]]}/>
      </Row>}
      {f==='opus' && <p class="detail-note">{t('Opus 输出使用 48 kHz 采样率。')}</p>}
      {f==='ogg' && <p class="detail-note">{t('Vorbis 输出使用立体声。')}</p>}
    </>}
    {m.type==='image' && <>
      {compressedImages.includes(f) && <Row label={t('图像质量')} stack>
        <div class="range"><input type="range" min="1" max="100" aria-label={t('图像质量')} value={c.imageQuality} onInput={e=>change({imageQuality:+e.currentTarget.value})}/><b>{c.imageQuality}%</b></div>
      </Row>}
      <p class="detail-note">{t('保留原始尺寸 {width} × {height}。',m)}{['jpg','bmp','heic'].includes(f) && m.alpha ? t('透明区域将填充为白色。') : ''}{m.pages>1 && !['gif','webp'].includes(f) ? t('静态图片只导出第一帧。') : ''}</p>
    </>}
    {m.type==='video' && f==='gif' && <p class="detail-note">{t('输出循环动图，宽度最大 720 像素，每秒 12 帧，不含音频。长视频可能产生较大的文件。')}</p>}
    {invalid && <div class="warning"><CircleAlert size={16}/>{t('仅重新封装无法复制这些字幕。请选择智能转换或关闭字幕。')}</div>}
    {isVideo && !invalid && m.video?.hdr && !copy && <div class="warning"><CircleAlert size={16}/>{t('重新编码可能改变 HDR 色彩，建议优先保留原视频流。')}</div>}
  </Modal>
}

export function SettingsDialog({settings,caps,act,changeFolder,close,shutdown}) {
  const {t} = useLanguage()
  const hw = caps.h264 || caps.hevc
  return <Modal title={t('本地设置')} icon={Settings} close={close} cls="settings-modal" footer={<>
    <button class="text-button quiet stop-engine" onClick={shutdown}><Power size={16}/>{t('退出引擎')}</button>
    <button class="button primary" onClick={close}>{t('完成')}</button>
  </>}>
    <div class="place">
      <div class="place-icon"><FolderOpen size={23}/></div>
      <div class="place-copy"><strong>{t('输出文件夹')}</strong><button title={t('在文件管理器打开')} onClick={()=>act('reveal',{})}>{settings.folder}</button>
        {settings.free!=null && <small>{t('可用空间 {size}',{size:sizeOf(settings.free)})}</small>}
      </div>
      {caps.picker && <div class="place-controls">
        <button class="button neutral small" onClick={changeFolder}>{t('更改')}</button>
        {!settings.defaultFolder && <button class="text-button" onClick={()=>act('settings',{resetOutput:true})}>{t('恢复默认')}</button>}
      </div>}
    </div>
    <p class="note">{t('遇到同名文件时自动添加序号，原文件不会被覆盖。')}</p>
    <Row label={<><Cpu size={17}/>{t('硬件加速')}</>} hint={hw ? t('优先使用 {encoder}，失败后自动改用软件编码。',{encoder:encoderNames(caps)}) : t('本机硬件编码不可用，将使用软件编码。')}>
      <Switch label={t('硬件加速')} disabled={!hw} value={!!hw && settings.acceleration} onChange={acceleration=>act('settings',{acceleration})}/>
    </Row>
    <Row label={<><Gauge size={17}/>{t('同时转换')}</>} hint={t('其他文件自动排队。大体积视频建议 1–2 个。')}>
      <Select value={settings.parallel} options={[1,2,3,4,5,6,7,8].map(count=>[count,t('{count} 个任务',{count})])} label={t('同时转换数量')} onChange={n=>act('settings',{parallel:+n})}/>
    </Row>
    <div class="privacy"><ShieldCheck size={20}/><div><strong>{t('文件仅在本机处理')}</strong>
      <p>{t('本机直读不复制原文件。浏览器添加会使用临时空间，完成转换、移除任务或退出引擎后清理。')}</p>
      <small>FFmpeg {caps.version}{hw ? '  ·  ' + [caps.h264?'H.264':'',caps.hevc?'HEVC':''].filter(Boolean).join(' / ') + ' ' + t('硬件编码') : ''}</small>
    </div></div>
  </Modal>
}

export function PreviewDialog({record,close,act}) {
  const {t} = useLanguage()
  const [failed,setFailed] = useState(false)
  const src = '/api/file/' + record.id
  const onError = ()=>setFailed(true)
  return <Modal title={record.name} sub={[upper(record.format),sizeOf(record.size),record.duration ? clock(record.duration) : ''].filter(Boolean).join(' · ')} cls="preview-modal" close={close}
    footer={<><a class="button neutral" href={'/api/download/' + record.id} download={record.name}><Download size={17}/>{t('另存为')}</a>
      <button class="button primary" onClick={()=>act('reveal',{id:record.id})}><FolderOpen size={17}/>{t('显示文件')}</button></>}>
    {failed ? <div class="preview-error"><FileIcon type={record.type}/><p>{t('浏览器无法预览此文件，请在本机打开或确认文件仍在原位。')}</p></div>
      : record.type === 'audio' ? <div class="audio-preview"><FileIcon type="audio" size={44}/><audio controls src={src} onError={onError}/></div>
      : record.type === 'image' ? <img class="image-preview" alt={record.name} src={src} onError={onError}/>
      : <video controls playsinline src={src} onError={onError}/>}
    <p class="preview-path"><FolderOpen size={15}/>{record.folder}</p>
  </Modal>
}
