import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, open, stat, readdir, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { run, ffmpeg, ffprobe, isMac, isWindows } from '../lib/process.mjs'
import { Library } from '../lib/files.mjs'
import { Queue } from '../lib/queue.mjs'

test('direct MKV import reads packets beyond 4 GiB without staging a source copy', {skip:!isMac && !isWindows,timeout:60000},async t=>{
  const dir = await mkdtemp(join(tmpdir(),'fileconvert-large-'))
  const output = join(dir,'out')
  const temp = join(dir,'work')
  await mkdir(temp)
  const lib = new Library(dir,output)
  const q = new Queue(lib,temp,{mac:isMac,h264:null,hevc:null})
  try {
    const small = join(dir,'live.mkv')
    const big = join(dir,'超过 4 GiB 的视频.mkv')
    const data = ['-v','error','-nostdin','-f','lavfi','-i','testsrc2=size=640x360:rate=24:duration=1',
      '-f','lavfi','-i','sine=duration=1','-c:v','libx264','-c:a','aac','-live','1',small]
    await run(ffmpeg,data)
    const sample = await readFile(small)
    const start = sample.indexOf(Buffer.from('1f43b675','hex'))
    assert.ok(start>0)
    // Separate, small EBML Void elements push all packets past the 32-bit boundary
    // while remaining readable by demuxers that use 32-bit element sizes.
    const hole = 5 * 1024**3
    const step = 256 * 1024**2
    const padding = Buffer.alloc(9)
    padding[0] = 0xec
    padding.writeBigUInt64BE((1n << 56n) + BigInt(step-padding.length),1)
    if (isWindows) {
      await (await open(big,'wx')).close()
      try { await run('fsutil.exe',['sparse','setflag',big]) }
      catch { t.skip('This volume does not allow sparse files.'); return }
    }
    const file = await open(big,isWindows ? 'r+' : 'wx')
    try {
      await file.truncate(hole+sample.length)
      await file.write(sample.subarray(0,start))
      for (let offset=0; offset<hole; offset+=step) await file.write(padding,0,padding.length,start+offset)
      await file.write(sample.subarray(start),0,sample.length-start,start+hole)
    } finally { await file.close() }
    const from = await stat(big)
    assert.ok(from.size > hole)
    t.diagnostic('Sparse sample ' + from.size + ' bytes' + (from.blocks ? ', allocated ' + from.blocks*512 + ' bytes' : ''))
    const id = await q.add(big,'超过 4 GiB 的视频.mkv',true)
    const view = q.items.get(id).view
    const wait = async state=>{
      const since = Date.now()
      while (view.status!==state) {
        if (view.status==='error' || Date.now()-since > 12000) assert.fail(JSON.stringify(view))
        await delay(15)
      }
    }
    await wait('ready')
    assert.equal(view.config.format,'mp4')
    assert.equal(view.size,from.size)
    assert.equal((await readdir(temp)).filter(n=>!n.endsWith('.jpg')).length,0)
    q.start([{id,config:view.config}])
    await wait('done')
    assert.equal(view.result.strategy,'无损封装')
    const info = JSON.parse(await run(ffprobe,['-v','error','-count_packets','-show_entries','stream=nb_read_packets,codec_name','-of','json',q.getResult(id).path]))
    assert.deepEqual(info.streams.map(s=>s.codec_name),['h264','aac'])
    assert.equal(info.streams[0].nb_read_packets,'24')
    assert.equal((await stat(big)).mtimeMs,from.mtimeMs)
  } finally {
    await q.close()
    lib.close()
    await rm(dir,{recursive:true,force:true})
  }
})
