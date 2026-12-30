// Shared by the local engine and the browser. No file paths cross this boundary.
export const input = {
  video: 'mkv mp4 mov avi webm m4v ts m2ts mts flv wmv mpg mpeg 3gp 3g2 vob ogv rm rmvb f4v mxf divx asf h264 hevc'.split(' '),
  audio: 'mp3 wav flac m4a aac ogg oga opus aif aiff wma ac3 eac3 dts ape alac mka amr caf mp2 m4b wv tta dsf'.split(' '),
  image: 'jpg jpeg png webp avif heic heif bmp tiff tif gif'.split(' ')
}

export const output = {
  video: { mp4: '通用视频', mkv: '多音轨与字幕', mov: 'QuickTime 视频', webm: 'VP9 网页视频', avi: 'MPEG-4 视频', ts: 'MPEG 传输流', m4v: 'Apple 视频' },
  audio: { mp3: '通用音频', wav: '无压缩 PCM', flac: '无损压缩', m4a: 'AAC 音频', aac: 'AAC 裸流', opus: '高效压缩', ogg: 'Vorbis 音频', aiff: '无压缩音频', wma: 'Windows 音频', ac3: '杜比数字音频' },
  image: { jpg: '兼容性好', png: '无损透明', webp: '网页图片', avif: '高效压缩', tiff: '无损位图', gif: 'GIF 图片', heic: '高效图片', bmp: '位图' }
}

export const labels = { video: '视频', audio: '音频', image: '图片' }
export const modes = { auto: '智能转换', h264: 'H.264', hevc: 'H.265 / HEVC', copy: '仅重新封装' }
export const qualityLabels = { high: '高画质', balanced: '均衡', compact: '小体积' }
export const textSubs = ['subrip', 'srt', 'ass', 'ssa', 'webvtt', 'mov_text', 'text']
export const mp4Family = ['mp4','m4v','mov']
export const switchable = [...mp4Family,'mkv']
export const videoCopyCodecs = ['h264','hevc']
export const keepAudio = (media,format) => media.sourceFormat === 'mkv' && format === 'mp4' && media.audios.length > 0
export const tracksOf = (media, track) => {
  const audio = media.audios || []
  if (track === 'none') return []
  if (track === 'all') return audio
  const picked = audio.find(stream => String(stream.index) === String(track))
  return [picked || audio.find(stream => stream.default) || audio[0]].filter(Boolean)
}
export function audioMatches(media, config) {
  const stream = tracksOf(media,config.track)[0]
  const codec = ({m4a:'aac',aac:'aac',mp3:'mp3',flac:'flac',ac3:'ac3',opus:'opus',ogg:'vorbis'})[config.format]
  return !!codec && stream?.codec === codec
}
export const directAudio = (media,config) => config.originalAudio && audioMatches(media,config)
export function extOf(name) {
  return /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() || ''
}
export function groupOf(ext, list = output) {
  return Object.keys(list).find(k => Array.isArray(list[k]) ? list[k].includes(ext) : Object.hasOwn(list[k],ext))
}
export function formatsFor(media, mac = true) {
  if (media.type === 'image') return Object.keys(output.image).filter(k => mac || !['heic','bmp'].includes(k))
  const formats = media.type === 'video' ? [...Object.keys(output.video),'gif'] : []
  if (media.audios?.length) formats.push(...Object.keys(output.audio))
  return formats
}
export function preferred(media, ext) {
  if (media.type === 'image') return ['jpg','jpeg'].includes(ext) ? 'png' : 'jpg'
  if (media.type === 'audio') return ext === 'mp3' ? 'wav' : 'mp3'
  if (ext === 'mp4') return media.audios?.length ? 'mp3' : 'mov'
  return 'mp4'
}

const normalize = (value, list, fallback) => list.includes(value) ? value : fallback
export function configFor(media, format, raw = {}) {
  const group = groupOf(format)
  const multitrack = [...switchable, 'webm','ts'].includes(format)
  const trackOptions = ['default', ...media.audios.map(s => String(s.index))]
  if (group === 'video' && !keepAudio(media,format)) trackOptions.push('none')
  if (multitrack) trackOptions.push('all')
  const channels = normalize(raw.channels, [0, 1, 2], 0)
  const bitrate = normalize(raw.bitrate, format === 'wma' ? [96,128,160,192] : [96,128,160,192,256,320], format === 'mp3' ? 320 : 192)
  const quality = normalize(raw.quality, Object.keys(qualityLabels), 'high')
  return {
    format,
    mode: switchable.includes(format) ? normalize(raw.mode, Object.keys(modes), 'auto') : 'auto',
    quality,
    size: normalize(raw.size, [0,480,720,1080,2160], 0),
    track: normalize(String(raw.track), trackOptions, multitrack ? 'all' : 'default'),
    subs: normalize(raw.subs, ['auto','none'], 'auto'),
    bitrate, channels,
    originalAudio:typeof raw.originalAudio==='boolean' ? raw.originalAudio : media.type === 'video' && format !== 'mp3',
    rate: normalize(raw.rate, [0,44100,48000,96000], 0),
    imageQuality: Math.max(1, Math.min(100, Math.round(Number(raw.imageQuality) || 90))),
    faststart: raw.faststart === true
  }
}

export function copyVideo(media, c) {
  if (!media.video || groupOf(c.format) !== 'video') return false
  if (c.mode === 'copy') return true
  if (c.mode !== 'auto' || c.size) return false
  if (c.format === 'mkv') return true
  if (c.format === 'webm') return ['vp8','vp9','av1'].includes(media.video.codec)
  if (c.format === 'avi') return false
  return videoCopyCodecs.includes(media.video.codec)
}
export function copyAudio(stream, c) {
  if (c.mode === 'copy' || (c.mode === 'auto' && c.format === 'mkv')) return true
  if (mp4Family.includes(c.format)) {
    // A 5.1(side) AAC program configuration element can be invisible to Apple players.
    // Remux standard AAC and preserve Dolby surround as an alternate track.
    if (stream.channels > 2 && ['ac3','eac3'].includes(stream.codec)) return true
    return stream.codec === 'aac' && (stream.channels <= 2 ||
      ['3.0','4.0','5.0','5.1','7.1','7.1(wide)'].includes(stream.layout))
  }
  if (c.mode === 'h264' || c.mode === 'hevc') return stream.codec === 'aac'
  if (c.format === 'webm') return ['opus','vorbis'].includes(stream.codec)
  if (c.format === 'avi') return stream.codec === 'mp3'
  return stream.codec === 'aac'
}
export function videoAudioPlan(media,c) {
  const track = keepAudio(media,c.format) && c.track === 'none' ? 'all' : c.track
  const selected = tracksOf(media,track)
  if (!selected.length) return []
  const main = selected.find(s=>s.default) || selected[0]
  const apple = mp4Family.includes(c.format)
  const stereo = apple && c.mode !== 'copy' && main.channels > 2
  // Some players always open the first track. Keep it in sync with the default flag.
  const ordered = apple ? [main,...selected.filter(s=>s!==main)] : selected
  const plan = ordered.map(source=>({
    source, copy:copyAudio(source,c), stereo:false, primary:!stereo && source === main
  }))
  if (stereo) plan.unshift({source:main,copy:false,stereo:true,primary:true})
  return plan
}
export const channelName = a => a.layout?.startsWith('5.1') || (a.channels === 6 && !a.layout)
  ? '5.1' : a.layout?.startsWith('7.1') ? '7.1' : a.channels + ' 声道'
export function selectedSubs(media, c) {
  if (c.subs === 'none' || !media.subs || !switchable.includes(c.format)) return []
  if (c.format === 'mkv') return media.subs.filter(s => s.codec !== 'mov_text' || c.mode !== 'copy')
  return media.subs.filter(s => c.mode === 'copy' ? s.codec === 'mov_text' : textSubs.includes(s.codec))
}
export function describe(media, c) {
  if (media.type === 'image') return ['jpg','webp','avif','heic'].includes(c.format) ? '质量 ' + c.imageQuality + '%' : '图片转换'
  const group = groupOf(c.format)
  if (group === 'audio') {
    if (directAudio(media,c)) return '原音轨提取 · ' + tracksOf(media,c.track)[0].codec.toUpperCase()
    const prefix = media.type === 'video' ? '提取音频' : '音频转换'
    if (['wav','flac','aiff'].includes(c.format)) return prefix + ' · ' + (c.format === 'flac' ? '无损' : 'PCM')
    return prefix + ' · ' + (c.format === 'wma' ? Math.min(192, c.bitrate) : c.bitrate) + ' kbps'
  }
  if (c.format === 'gif') return '生成动图 · 12 fps'
  const copied = copyVideo(media,c)
  const audio = videoAudioPlan(media,c)
  if (copied && audio[0]?.stereo) return 'AAC 立体声 + ' + channelName(audio[0].source)
  if (copied) {
    if (audio.some(s => !s.copy)) return '保留视频 · 转换音频'
    if (!audio.length) return media.audios.length ? '仅保留画面' : '原片无音轨'
    if (selectedSubs(media,c).some(s => c.format !== 'mkv' && s.codec !== 'mov_text')) return '保留音视频 · 转换字幕'
    return '无损封装'
  }
  const encoder = c.format === 'webm' ? 'VP9' : c.format === 'avi' ? 'MPEG-4' : c.mode === 'hevc' ? 'H.265' : 'H.264'
  return encoder + ' · ' + qualityLabels[c.quality]
}
