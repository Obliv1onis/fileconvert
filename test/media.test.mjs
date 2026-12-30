import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { capabilities, run, ffmpeg, ffprobe, isMac } from '../lib/process.mjs'
import { inspect, convert } from '../lib/media.mjs'
import { macAudioReader, verifyAudio } from '../lib/verify-audio.mjs'
import { configFor, output, preferred, formatsFor, videoAudioPlan } from '../shared/formats.mjs'
import sharp from 'sharp'

let dir, caps, mkv, mp4, pic
const signal = new AbortController().signal
const check = async path => JSON.parse(await run(ffprobe,['-v','error','-show_streams','-show_format','-of','json',path]))
const ff = args => run(ffmpeg,['-v','error','-nostdin','-y',...args])
const fingerprint = (path,stream) => ff(['-i', path,'-map',stream,'-c','copy','-f','hash','-hash','md5','-'])
const centerOnly = 'aevalsrc=0|0|0.2*sin(2*PI*500*t)|0|0|0:c=5.1(side):s=48000:d=1'
async function audible(path) {
  for (const index of [0,1]) {
    const levels = await ff(['-i',path,'-map','0:a:'+index,'-af',
      'aformat=channel_layouts=stereo,astats=metadata=1:reset=0,ametadata=print:key=lavfi.astats.Overall.Peak_level:file=-','-f','null','-'])
    const peak = levels.split('Peak_level=').at(-1).trim()
    assert(Number(peak) > -50,'Center signal must reach the speakers, measured ' + peak + ' dB')
  }
  const checker = await macAudioReader()
  if (checker) {
    const tracks = JSON.parse(await run(checker,[path]))
    assert.deepEqual(tracks.map(t=>[t.enabled,t.channels]),[[true,2],[false,6]])
    for (const t of tracks) assert(t.frames && t.peak > 100 && !t.error)
  }
}
const transform = (src, m, format, options = {}, name = 'to') => {
  const config = configFor(m,format,options)
  const path = join(dir,name + '.' + format)
  return convert(src,path,m,config,caps,true,signal,() => {}).then(strategy => ({path,strategy}))
}
before(async () => {
  dir = await mkdtemp(join(tmpdir(),'fileconvert-media-'))
  caps = await capabilities()
  mkv = join(dir,'测试 “多音轨” & 100%.mkv')
  mp4 = join(dir,'sample.mp4')
  pic = join(dir,'透明图片.png')
  const sub = join(dir,'字幕.srt')
  await writeFile(sub, '1\n00:00:00,000 --> 00:00:00,600\n字幕 check\n\n')
  await ff(['-f','lavfi','-i','testsrc2=size=320x180:rate=24:duration=1',
    '-f','lavfi','-i','sine=frequency=500:duration=1:sample_rate=48000',
    '-i',sub,'-map','0:v','-map','1:a','-map','1:a','-map','2:s','-c:v','libx264','-pix_fmt','yuv420p',
    '-c:a:0','aac','-c:a:1','flac','-metadata:s:a:0','language=eng','-metadata:s:a:1','language=zho',
    '-c:s','srt',mkv])
  await ff(['-i',mkv,'-map','0:v','-map','0:a:0','-c','copy',mp4])
  await sharp({create:{width:80,height:48,channels:4,background:{r:10,g:166,b:135,alpha:.6}}}).png().toFile(pic)
})
after(async () => { if (dir) await rm(dir,{recursive:true,force:true}) })

test('MKV → MP4 preserves H.264 and compatible AAC packets, converts FLAC and text subtitles',async () => {
  const m = await inspect(mkv,join(dir,'thumb.jpg'),signal)
  assert.equal(m.video.codec,'h264')
  assert.equal(m.audios.length,2)
  assert.equal(m.subs.length,1)
  assert.equal(m.thumbnail,true)
  assert.equal(preferred(m,'mkv'),'mp4')
  const {path,strategy} = await transform(mkv,m,'mp4')
  const result = await check(path)
  assert.match(strategy,/保留视频/)
  assert.deepEqual(result.streams.map(s => s.codec_name),['h264','aac','aac','mov_text'])
  assert.equal(result.streams[2].tags.language,'zho')
  for (const track of ['v:0','a:0']) assert.equal(await fingerprint(mkv,track),await fingerprint(path,track))
  const only = await transform(mkv,m,'mp4',{track:'1',subs:'none',mode:'copy'},'copy')
  assert.equal(only.strategy,'无损封装')
  assert.deepEqual((await check(only.path)).streams.map(s=>s.codec_name),['h264','aac'])
})
test('MP4 → MP3 defaults to 320 kbps with no video track',async () => {
  const m = await inspect(mp4,null,signal)
  assert.equal(preferred(m,'mp4'),'mp3')
  const {path} = await transform(mp4,m,'mp3')
  const {streams} = await check(path)
  assert.equal(streams.length,1)
  assert.equal(streams[0].codec_name,'mp3')
  assert.equal(streams[0].bit_rate,'320000')
})
test('extract AAC from MP4 into M4A without re-encoding or video packets',async () => {
  const m = await inspect(mp4,null,signal)
  const {path,strategy} = await transform(mp4,m,'m4a')
  assert.match(strategy,/原音轨/)
  assert.deepEqual((await check(path)).streams.map(s=>s.codec_name),['aac'])
  assert.equal(await fingerprint(mp4,'a:0'),await fingerprint(path,'a:0'))
  const reencoded = await transform(mp4,m,'m4a',{originalAudio:false,bitrate:96},'transcoded')
  assert.notEqual(await fingerprint(mp4,'a:0'),await fingerprint(reencoded.path,'a:0'))
})
test('H.265 remux uses hvc1, incompatible MKV is transcoded, silent video stays silent',async () => {
  const hevc = join(dir,'h265.mkv')
  const vp9 = join(dir,'vp9.mkv')
  await ff(['-i',mp4,'-c:v','libx265','-x265-params','log-level=error','-an',hevc])
  await ff(['-i',mp4,'-c:v','libvpx-vp9','-an',vp9])
  const meta = await inspect(hevc,null,signal)
  assert(!formatsFor(meta).includes('mp3'))
  const h = await transform(hevc,meta,'mp4')
  assert.equal((await check(h.path)).streams[0].codec_tag_string,'hvc1')
  assert.equal(await fingerprint(hevc,'v'),await fingerprint(h.path,'v'))
  const v = await transform(vp9,await inspect(vp9,null,signal),'mp4')
  assert.equal((await check(v.path)).streams[0].codec_name,'h264')
})
test('movie-style MKV retains chapters, all channels and text when remuxing 10-bit HEVC',async () => {
  const source = join(dir,'电影级样本.mkv')
  const chapter = join(dir,'chapters.txt')
  await writeFile(chapter,';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=900\ntitle=片头\n')
  await ff(['-i',mp4,'-f','lavfi','-i',centerOnly,
    '-i',join(dir,'字幕.srt'),'-i',chapter,'-map','0:v','-map','1:a','-map','2:s','-map_chapters','3',
    '-c:v','libx265','-pix_fmt','yuv420p10le','-x265-params','log-level=error',
    '-c:a','ac3','-b:a','448k','-c:s','ass','-metadata:s:s:0','language=zho',source])
  const m = await inspect(source,null,signal)
  assert.equal(m.video.pix,'yuv420p10le')
  assert.equal(m.audios[0].channels,6)
  assert.equal(m.audios[0].layout,'5.1(side)')
  assert.equal(configFor(m,'mp4',{track:'none'}).track,'all')
  assert.equal(m.subs[0].codec,'ass')
  const {path} = await transform(source,m,'mp4',{},'surround')
  assert.equal(await fingerprint(source,'v:0'),await fingerprint(path,'v:0'))
  const info = JSON.parse(await run(ffprobe,['-v','error','-show_chapters','-show_streams','-of','json',path]))
  assert.equal(info.chapters[0].tags.title,'片头')
  assert.equal(info.streams[0].codec_tag_string,'hvc1')
  assert.equal(info.streams[1].codec_name,'aac')
  assert.equal(info.streams[1].channel_layout,'stereo')
  assert.equal(info.streams[1].disposition.default,1)
  assert.equal(info.streams[2].codec_name,'ac3')
  assert.equal(info.streams[2].channels,6)
  assert.equal(info.streams[2].disposition.default,0)
  assert.equal(await fingerprint(source,'a:0'),await fingerprint(path,'a:1'))
  assert.equal(info.streams[3].codec_name,'mov_text')
  assert.equal(info.streams[3].tags.language,'zho')
  await audible(path)
})
test('nonstandard six-channel AAC is repaired, strict copy cannot silently publish it',async()=>{
  const original = join(dir,'side.mkv'), old = join(dir,'old.mp4')
  await ff(['-i',mp4,'-f','lavfi','-i',centerOnly,'-map','0:v','-map','1:a','-c:v','copy','-c:a','ac3',original])
  await ff(['-i',original,'-c:v','copy','-c:a','aac','-b:a','384k',old])
  const m = await inspect(old,null,signal)
  const {path} = await transform(old,m,'mp4',{},'fixed')
  await audible(path)
  const {streams} = await check(path)
  assert.deepEqual(streams.slice(1).map(s=>[s.codec_name,s.channel_layout]),[['aac','stereo'],['aac','5.1']])
  assert.equal(await fingerprint(old,'v:0'),await fingerprint(path,'v:0'))
  const expected = videoAudioPlan(m,configFor(m,'mp4'))
  await assert.rejects(verifyAudio(old,expected,signal),/音轨数量/)
  if (m.audios[0].layout !== '5.1')
    await assert.rejects(transform(old,m,'mp4',{mode:'copy'},'bad-layout'),/5\.1 音轨/)
})
test('surround FLAC is converted to standard 5.1 and stereo with center dialogue on both tracks',async()=>{
  const src = join(dir,'flac-side.mkv')
  await ff(['-i',mp4,'-f','lavfi','-i',centerOnly,'-map','0:v','-map','1:a','-c:v','copy','-c:a','flac',src])
  const meta = await inspect(src,null,signal)
  const {path} = await transform(src,meta,'mp4',{mode:'h264'},'surround-flac')
  assert.deepEqual((await check(path)).streams.slice(1).map(s=>s.channel_layout),['stereo','5.1'])
  await audible(path)
})
test('multi-language MKV honors the default, preserves other tracks and accepts a single chosen language',async()=>{
  const src=join(dir,'多声道多语言.mkv')
  await ff(['-i',mp4,'-f','lavfi','-i',centerOnly,'-map','0:v','-map','0:a','-map','1:a',
    '-c','copy','-c:a:1','ac3','-disposition:a:0','0','-disposition:a:1','default',
    '-metadata:s:a:0','language=eng','-metadata:s:a:1','language=zho',src])
  const meta=await inspect(src,null,signal)
  const all = await transform(src,meta,'mp4',{track:'none'},'all')
  assert.deepEqual((await check(all.path)).streams.slice(1).map(s=>[s.codec_name,s.disposition.default,s.tags.language,s.channels]),
    [['aac',1,'zho',2],['ac3',0,'zho',6],['aac',0,'eng',1]])
  assert.equal(await fingerprint(src,'a:0'),await fingerprint(all.path,'a:2'))
  assert.equal(await fingerprint(src,'a:1'),await fingerprint(all.path,'a:1'))
  const single = await transform(src,meta,'mp4',{track:'1'},'single')
  const only = (await check(single.path)).streams.slice(1)
  assert.equal(only.length,1)
  assert.equal(only[0].tags.language,'eng')
  assert.equal(only[0].disposition.default,1)
  const strict = await transform(src,meta,'mp4',{mode:'copy'},'multicopy')
  assert.deepEqual((await check(strict.path)).streams.slice(1).map(s=>s.codec_name),['ac3','aac'])
  assert.equal(await fingerprint(src,'a:1'),await fingerprint(strict.path,'a:0'))
})
test('hardware preference and software mode both output usable H.264, with reporting',async t=>{
  const m = await inspect(mp4,null,signal)
  const config = configFor(m,'mp4',{mode:'h264',quality:'balanced'})
  for (const acceleration of [false,true]) {
    const path = join(dir,'acceleration-' + acceleration + '.mp4')
    const states = []
    const strategy = await convert(mp4,path,m,config,caps,acceleration,signal,patch=>states.push(patch))
    t.diagnostic(strategy)
    if (!acceleration) assert.doesNotMatch(strategy,/硬件/)
    assert.equal((await check(path)).streams[0].codec_name,'h264')
    assert.ok(states.some(s=>s.progress>0 && s.progress<=99))
    await ff(['-i',path,'-f','null','-'])
  }
})
test('a missing video driver falls back to the CPU and keeps MKV audio',async t=>{
  const unavailable = isMac ? 'nvenc' : 'videotoolbox'
  const media = await inspect(mkv,null,signal)
  const config = configFor(media,'mp4',{mode:'h264'})
  const states = []
  const path = join(dir,'fallback.mp4')
  const strategy = await convert(mkv,path,media,config,{...caps,h264:unavailable},true,signal,patch=>states.push(patch))
  assert.match(strategy,/软件编码/)
  assert(states.some(s=>s.audioVerified))
  const {streams} = await check(path)
  assert.deepEqual(streams.filter(s=>s.codec_type==='audio').map(s=>s.codec_name),['aac','aac'])
  assert.equal(streams[0].codec_name,'h264')
})
test('all video containers and animated GIF encode to readable output',async t => {
  const m = await inspect(mp4,null,signal)
  for (const f of [...Object.keys(output.video),'gif']) await t.test(f,async () => {
    const {path} = await transform(mp4,m,f,{mode:'h264',size:480})
    const result = await check(path)
    assert.equal(result.streams[0].codec_type,'video')
    if (f !== 'gif') assert.equal(result.streams[1].codec_type,'audio')
  })
})
test('all audio exports contain a decodable stream',async t => {
  const m = await inspect(mp4,null,signal)
  for (const f of Object.keys(output.audio)) await t.test(f,async () => {
    const {path} = await transform(mp4,m,f)
    const result = await check(path)
    assert.equal(result.streams[0].codec_type,'audio')
    await ff(['-i',path,'-t','0.3','-f','null','-'])
  })
})
test('all image outputs work and can be read back',async t => {
  const m = await inspect(pic,join(dir,'preview.jpg'),signal)
  assert.equal(m.width,80)
  for (const f of formatsFor(m,isMac)) await t.test(f, async () => {
    const {path} = await transform(pic,m,f)
    assert.ok((await stat(path)).size > 0)
    assert.equal((await inspect(path,join(dir,'roundtrip.jpg'),signal)).width,80)
  })
})
