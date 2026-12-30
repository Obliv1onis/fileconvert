import { run, ffmpeg, ffprobe, UserError } from './process.mjs'
import { input, extOf, groupOf, tracksOf, copyVideo, videoAudioPlan, selectedSubs, mp4Family, describe, directAudio, channelName } from '../shared/formats.mjs'
import { verifyAudio } from './verify-audio.mjs'
import { hardwareArgs } from './encoders.mjs'
import { fileURLToPath } from 'node:url'

// Do not allow a local file to redirect the demuxer to a playlist or network URL.
const demuxers = 'matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,avi,mpeg,mpegts,mpegvideo,flv,asf,rm,mxf,h264,hevc,ogg,mp3,wav,flac,aac,aiff,ac3,eac3,dts,dtshd,ape,amr,caf,wv,tta,dsf'
const localInput = ['-protocol_whitelist','file','-format_whitelist',demuxers]
const worker = fileURLToPath(new URL('./pictures.mjs',import.meta.url))
const clean = s => (s || '').replace(/[\u0000-\u001f]/g,'').slice(0,100)
const asTrack = stream => ({
  index:stream.index, codec:stream.codec_name || 'unknown',
  lang:clean(stream.tags?.language), title:clean(stream.tags?.title),
  default:!!stream.disposition?.default
})
export async function inspect(path, thumb, signal) {
  const ext = extOf(path)
  const category = groupOf(ext,input)
  if (!category) throw new UserError('暂不支持这种文件格式。')
  if (category === 'image') {
    const data = await run(process.execPath, [worker, 'probe',path,thumb], {signal,timeout:90000})
    return {...JSON.parse(data), type:'image', audios:[], subs:[], duration:0, thumbnail:true}
  }
  const raw = await run(ffprobe, [
    '-v','error',...localInput,'-of','json',
    '-show_entries','format=duration:stream=index,codec_type,codec_name,width,height,pix_fmt,duration,channels,channel_layout,sample_rate,color_transfer,color_primaries:stream_disposition=default,attached_pic,timed_thumbnails:stream_tags=title,language:stream_side_data=rotation',
    '-i',path
  ], {signal, timeout:120000})
  const {streams = [],format} = JSON.parse(raw)
  const candidates = streams.filter(s => s.codec_type === 'video' && !s.disposition?.attached_pic && !s.disposition?.timed_thumbnails && s.width && s.height)
  const video = candidates.find(s => s.disposition?.default) || candidates[0]
  const audios = streams.filter(s => s.codec_type === 'audio').map(s => ({
    ...asTrack(s),channels:s.channels || 2,layout:s.channel_layout || '',rate:Number(s.sample_rate) || 0
  }))
  const subs = streams.filter(s => s.codec_type === 'subtitle').map(asTrack)
  if (!video && !audios.length) throw new UserError('没有检测到可转换的视频或音频轨道。')
  const duration = Number(format?.duration) || Math.max(0,...streams.map(s => Number(s.duration) || 0))
  const rotated = video?.side_data_list?.some(d => Math.abs(d.rotation || 0) % 180 === 90)
  const media = {
    type:video ? 'video' : 'audio', sourceFormat:ext,
    duration:Math.max(0,duration), audios, subs,
    ...(video && {
      video:{index:video.index,codec:video.codec_name,pix:video.pix_fmt,
        hdr:['smpte2084','arib-std-b67'].includes(video.color_transfer)},
      width:rotated ? video.height : video.width, height:rotated ? video.width : video.height
    })
  }
  if (video && thumb) {
    try {
      const seek = duration > 2 ? ['-ss',String(Math.min(4, duration / 10))] : []
      await run(ffmpeg, ['-hide_banner','-nostdin','-loglevel','error','-y',...localInput,...seek,
        '-threads','2','-i',path,'-map','0:' + video.index,'-an','-sn','-frames:v','1',
        '-vf','scale=200:128:force_original_aspect_ratio=decrease','-q:v','4','-update','1',thumb],
        {signal, timeout:12000})
      media.thumbnail = true
    } catch { signal?.throwIfAborted() }
  }
  return media
}

function audioArgs(c, a, passthrough) {
  const args = ['-map','0:' + a.index,'-vn','-sn','-dn']
  if (passthrough) return [...args,'-c:a','copy']
  const codecs = {mp3:'libmp3lame',wav:'pcm_s24le',flac:'flac',aiff:'pcm_s24be',m4a:'aac',aac:'aac',opus:'libopus',ogg:'vorbis',wma:'wmav2',ac3:'ac3'}
  const f = c.format
  args.push('-c:a',codecs[f])
  if (!['wav','aiff','flac'].includes(f)) args.push('-b:a',(f === 'wma' ? Math.min(192,c.bitrate) : c.bitrate) + 'k')
  if (f === 'flac') args.push('-compression_level','6')
  if (f === 'ogg') args.push('-strict','experimental')
  if (f === 'wav') args.push('-rf64','auto')
  if (f === 'mp3') args.push('-id3v2_version','3')
  if (f === 'm4a') args.push('-movflags','+faststart')
  let channels = c.channels || a.channels
  if (['mp3','wma'].includes(f)) channels = Math.min(channels,2)
  if (f === 'ogg') channels = 2
  if (f === 'ac3' && channels > 6) channels = 6
  if (f === 'opus' && channels > 2) channels = 2
  if (channels && (c.channels || channels !== a.channels)) args.push('-ac',String(channels))
  if (['m4a','aac'].includes(f) && channels === 6) args.push('-af','channelmap=channel_layout=5.1')
  let rate = c.rate
  if (f === 'opus') rate = 48000
  if (f === 'mp3' && !rate && a.rate < 32000 && c.bitrate > 160) rate = 44100
  if (['mp3','ac3','wma'].includes(f) && (rate > 48000 || (!rate && a.rate > 48000))) rate = 48000
  if (rate) args.push('-ar',String(rate))
  return args
}

const qualityValue = (c, high, balanced, compact) => String(({high,balanced,compact})[c.quality])
function videoArgs(m, c, hardware) {
  const f = c.format
  const v = m.video
  const args = ['-map','0:' + v.index]
  if (f === 'gif') {
    const w = Math.min(c.size || 720,m.width)
    return [...args, '-an','-sn','-vf',
      'fps=12,scale=' + w + ':-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=single[p];[b][p]paletteuse=new=1',
      '-loop','0']
  }
  if (copyVideo(m,c)) {
    args.push('-c:v','copy')
    if (v.codec === 'hevc' && mp4Family.includes(f)) args.push('-tag:v','hvc1')
  } else {
    const size = c.size || Math.max(m.width,m.height)
    const w = m.width >= m.height ? Math.ceil(size * 16/9) : size
    const h = m.height > m.width ? Math.ceil(size * 16/9) : size
    const filter = c.size
      ? "scale=w='min(iw," + w + ")':h='min(ih," + h + ")':force_original_aspect_ratio=decrease:force_divisible_by=2"
      : 'pad=ceil(iw/2)*2:ceil(ih/2)*2'
    args.push('-vf',filter)
    const hevc = c.mode === 'hevc'
    const is10 = hevc && /10/.test(v.pix || '')
    if (f === 'webm') {
      args.push('-c:v','libvpx-vp9','-crf',qualityValue(c,25,32,39),'-b:v','0','-row-mt','1','-cpu-used','4')
    } else if (f === 'avi') {
      args.push('-c:v','mpeg4','-q:v',qualityValue(c,2,5,8))
    } else if (hardware) {
      args.push(...hardwareArgs(hevc ? 'hevc' : 'h264',hardware,c.quality,is10))
    } else {
      args.push('-c:v',hevc ? 'libx265' : 'libx264','-preset','fast','-crf',
        hevc ? qualityValue(c,20,25,30) : qualityValue(c,18,23,28))
      if (hevc) args.push('-x265-params','log-level=error:pools=4')
    }
    args.push('-threads:v','4')
    if (!hardware) args.push('-pix_fmt',is10 ? 'yuv420p10le' : 'yuv420p')
    if (hevc && mp4Family.includes(f)) args.push('-tag:v','hvc1')
  }
  const audios = videoAudioPlan(m,c)
  audios.forEach(({source:a,copy,stereo,primary},i) => {
    const spec = ':a:' + i
    args.push('-map','0:' + a.index)
    if (copy) args.push('-c' + spec,'copy')
    else {
      const codec = f === 'webm' ? 'libopus' : f === 'avi' ? 'libmp3lame' : 'aac'
      const surround = !stereo && a.channels > 2 && codec === 'aac'
      args.push('-c' + spec,codec,'-b' + spec,stereo ? '256k' : surround ? '512k' : '192k')
      if (codec === 'aac') args.push('-profile' + spec,'aac_low')
      if (stereo || (a.channels > 2 && codec !== 'aac')) args.push('-ac' + spec,'2')
      if (stereo) args.push('-ar' + spec,'48000')
      // Explicit 5.1 uses standard AAC channelConfiguration 6. Leaving 5.1(side)
      // to the encoder generates an AAC PCE that AVFoundation cannot open.
      if (surround && a.channels === 6) args.push('-filter' + spec,'channelmap=channel_layout=5.1')
      if (surround && a.channels > 8) args.push('-ac' + spec,'6')
    }
    if (mp4Family.includes(f)) {
      args.push('-disposition' + spec,primary ? '+default' : '-default')
      if (stereo || (i === 1 && audios[0].stereo)) {
        const label = stereo ? 'AAC Stereo' : (copy ? a.codec.toUpperCase() : 'AAC') + ' ' + channelName(a)
        args.push('-metadata:s' + spec,'handler_name=' + label)
      }
    } else if (audios.length === 1) args.push('-disposition' + spec,'default')
  })
  selectedSubs(m,c).forEach((s,i) => {
    const codec = f === 'mkv' ? (s.codec === 'mov_text' ? 'srt' : 'copy') : s.codec === 'mov_text' ? 'copy' : 'mov_text'
    args.push('-map','0:' + s.index,'-c:s:' + i,codec)
  })
  if (f === 'mkv' && c.subs !== 'none') args.push('-map','0:t?','-c:t','copy')
  if (mp4Family.includes(f)) {
    if (c.faststart) args.push('-movflags','+faststart')
    // The .m4v extension otherwise selects a raw MPEG-4 bitstream on some FFmpeg builds.
    if (f === 'm4v') args.push('-f','mp4')
  }
  if ([...mp4Family,'mkv'].includes(f)) args.push('-map_chapters','0')
  return args
}

export function plan(source, destination, m, c, capabilities, accelerate) {
  const audioOnly = groupOf(c.format) === 'audio'
  const hw = !audioOnly && !copyVideo(m,c) && ['mp4','m4v','mov','mkv','ts'].includes(c.format) &&
    accelerate && capabilities[c.mode === 'hevc' ? 'hevc' : 'h264']
  const track = tracksOf(m,c.track)[0]
  if (audioOnly && !track) throw new UserError('当前文件没有可提取的音轨。')
  const modeArgs = audioOnly ? audioArgs(c,track,directAudio(m,c)) : videoArgs(m,c,hw)
  const args = [
    '-hide_banner','-nostdin','-loglevel','error','-nostats','-y','-abort_on','empty_output','-progress','pipe:1','-stats_period','0.3',
    ...localInput,'-i',source,'-map_metadata','0',...modeArgs,'-max_muxing_queue_size','4096',destination
  ]
  return {args, hardware:!!hw, strategy:describe(m,c) + (hw ? ' · 硬件加速' : '')}
}

function progressReader(duration, callback) {
  let pending = '', seconds = 0, speed
  return chunk => {
    pending += chunk
    const lines = pending.split('\n')
    pending = lines.pop()
    for (const line of lines) {
      const [key,value] = line.trim().split('=')
      if (key === 'out_time_us') seconds = Math.max(0, Number(value) / 1e6 || 0)
      if (key === 'speed') speed = parseFloat(value) || 0
      if (key === 'progress') callback({
        progress:duration ? Math.min(99, Math.round(1000 * seconds / duration) / 10) : 0,
        speed, eta:duration && speed ? Math.max(0,Math.ceil((duration - seconds)/speed)) : 0
      })
    }
  }
}
export async function convert(source, destination, media, config, caps, accelerate, signal, update) {
  if (media.type === 'image') {
    const strategy = describe(media,config)
    update({strategy, progress:10})
    await run(process.execPath,[worker,'convert',source,destination,JSON.stringify(config)],{signal})
    return strategy
  }
  const perform = async (c, useHardware, fallback) => {
    const {args,hardware,strategy} = plan(source,destination,media,c,caps,useHardware)
    const actual = strategy + (fallback ? ' · ' + fallback : '')
    update({strategy:actual,progress:0,speed:0,eta:0})
    try {
      await run(ffmpeg,args,{signal,onData:progressReader(media.duration, update)})
    } catch (error) {
      signal.throwIfAborted()
      if (/space left|disk full/i.test(error.message)) throw error
      if (hardware) return perform(c,false,'软件编码')
      if (/permission denied|read-only|not permitted|no such file/i.test(error.message)) throw error
      if (c.mode === 'auto' && copyVideo(media,c) && [...mp4Family,'mkv','ts'].includes(c.format)) {
        return perform({...c, mode:'h264'},accelerate,'兼容转码')
      }
      throw error
    }
    if (mp4Family.includes(c.format)) {
      const expected = videoAudioPlan(media,c)
      if (expected.length) {
        update({strategy:'正在检查音轨',progress:99,eta:0,speed:0})
        await verifyAudio(destination,expected,signal)
        update({strategy:actual,audioVerified:true})
      }
    }
    return actual
  }
  return perform(config,accelerate,'')
}
