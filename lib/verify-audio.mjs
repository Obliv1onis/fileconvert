import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { run, isMac, ffprobe, ffmpeg, UserError } from './process.mjs'

const source = fileURLToPath(new URL('../tools/check-audio.swift',import.meta.url))
const cache = fileURLToPath(new URL('../.local/',import.meta.url))
let checker

// Build the small native reader once when the Mac already has developer tools.
// On other installations the conversion and FFmpeg decode checks remain available.
async function loadChecker() {
  if (!isMac) return null
  const bin = join(cache,'check-audio')
  const tmp = bin + '.' + process.pid
  try {
    const built = await stat(bin).catch(()=>null)
    if (built && built.mtimeMs >= (await stat(source)).mtimeMs) return bin
    await run('/usr/bin/xcode-select',['-p'],{timeout:3000})
    await mkdir(cache,{recursive:true,mode:0o700})
    await run('/usr/bin/swiftc',['-parse-as-library','-O',source,'-o',tmp],{timeout:60000})
    await rename(tmp,bin)
    return bin
  } catch {
    await rm(tmp,{force:true}).catch(()=>{})
    return null
  }
}
export const macAudioReader = () => checker ??= loadChecker()

const input = ['-v','error','-protocol_whitelist','file','-format_whitelist','mov,mp4,m4a,3gp,3g2,mj2']
export async function verifyAudio(file,plan,signal) {
  if (!plan.length) return
  try {
    const data = await run(ffprobe,[...input,'-of','json','-select_streams','a',
      '-show_entries','stream=codec_name,channels,channel_layout,nb_frames:stream_disposition=default','-i',file],
      {signal,timeout:60000})
    const {streams=[]} = JSON.parse(data)
    if (streams.length !== plan.length) throw new UserError('输出音轨数量不符，未保存文件。请检查源音轨或切换到智能转换。')
    for (const [index,{source,primary,stereo,copy}] of plan.entries()) {
      const track = streams[index]
      const channels = stereo ? 2 : !copy && source.channels > 8 ? 6 : source.channels
      if (!(Number(track.nb_frames) > 0) || track.channels !== channels ||
          track.codec_name !== (copy ? source.codec : 'aac') || !!track.disposition?.default !== primary) {
        throw new UserError('音轨为空或声道与预期不符，未保存文件。请检查源音轨。')
      }
      if (track.codec_name === 'aac' && channels === 6 && track.channel_layout !== '5.1') {
        throw new UserError('检测到播放器可能无法识别的 5.1 音轨，未保存文件。请改用智能转换。')
      }
    }
    // An audio header alone doesn't prove playback. Decode real samples without
    // playing them aloud. Silent intros are valid, so check frames, not loudness.
    const native = await macAudioReader()
    if (native) {
      const [main] = JSON.parse(await run(native,[file,'--primary'],{signal,timeout:30000}))
      if (!main?.enabled || main.error || !main.frames || main.channels !== streams[0].channels)
        throw new UserError('Mac 无法播放默认音轨，未保存文件。请使用智能转换或换一条音轨。')
    } else {
      await run(ffmpeg,['-nostdin','-xerror','-abort_on','empty_output',...input,'-i',file,
        '-map','0:a:0','-frames:a','5','-f','null','-'],{signal,timeout:30000})
    }
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof UserError) throw error
    throw new UserError('输出音频未通过解码检查，未保存文件。请检查源音轨或切换到智能转换。')
  }
}
