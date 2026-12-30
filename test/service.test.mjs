import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, readFile, readdir, stat, access, mkdir, link } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createService } from '../lib/http.mjs'
import { ffmpeg, run } from '../lib/process.mjs'
import { once } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'
import { Library } from '../lib/files.mjs'

let app, dir, folder, source, body, url, key
before(async () => {
  dir = await mkdtemp(join(tmpdir(),'fileconvert-api-'))
  folder = join(dir,'output')
  source = join(dir,'手持拍摄.mkv')
  await run(ffmpeg,['-loglevel','error','-f','lavfi','-i','testsrc2=s=640x360:r=30:d=2',
    '-f','lavfi','-i','sine=duration=2','-c:v','libx264','-c:a','aac',source])
  body = await readFile(source)
  app = await createService({base:dir,defaultDir:folder})
  app.server.listen(0,'127.0.0.1')
  await once(app.server,'listening')
  url = 'http://127.0.0.1:' + app.server.address().port
  key = (await (await fetch(url)).text()).match(/name="qz-key" content="([^"]+)"/)[1]
})
after(async () => {
  await app?.close()
  if (dir) await rm(dir,{recursive:true,force:true})
})
const http = (path,opts) => fetch(url + '/api/' + path,{signal:AbortSignal.timeout(12000),...opts})
async function post(path,data) {
  const r = await http(path,{method:'POST',body:JSON.stringify(data),headers:{'x-qz-key':key}})
  const value = await r.json()
  assert.equal(r.status,200,JSON.stringify(value))
  return value
}
async function push(name,data=body,to='mp4') {
  const r = await http('upload?to=' + to,{method:'POST',body:data,headers:{'x-qz-key':key,'x-file-name':encodeURIComponent(name)}})
  const value = await r.json()
  assert.equal(r.status,200,JSON.stringify(value))
  return value.id
}
const job = id => app.queue.items.get(id).view
async function wait(id,states) {
  const since = Date.now()
  while (!states.includes(job(id).status)) {
    if (Date.now()-since > (process.platform==='win32' ? 90000 : 20000) || job(id).status === 'error') assert.fail(JSON.stringify(job(id)))
    await pause(20)
  }
  return job(id)
}
test('local session, same-origin and untrusted requests',async () => {
  const health = await http('health')
  assert.equal(health.status,200)
  assert.deepEqual(await health.json(),{app:'fileconvert',ready:true})
  assert.equal((await http('history',{headers:{Origin:'https://example.org'}})).status,403)
  assert.equal((await http('settings',{method:'POST'})).status,403)
  assert.equal((await http('start',{method:'POST',body:'invalid',headers:{'x-qz-key':key}})).status,400)
  assert.equal((await http('upload',{method:'POST',body:'abc',headers:{'x-qz-key':key,'x-file-name':'../file.txt'}})).status,400)
  assert.equal((await fetch(url + '/.local/library.sqlite')).status,404)
})
test('bulk conversion, SSE, filename collision and byte-range playback',async () => {
  const controller = new AbortController()
  const events = await http('events',{signal:controller.signal})
  const reader = events.body.getReader()
  assert.match(new TextDecoder().decode((await reader.read()).value),/"init"/)
  const ids = await Promise.all([push('视频 1.mkv'),push('视频 1.mkv'),push('视频 1.mkv')])
  await Promise.all(ids.map(id=>wait(id,['ready'])))
  const thumbnail = await http('thumb/' + ids[0])
  assert.ok((await thumbnail.arrayBuffer()).byteLength > 120)
  await post('start',{items:ids.map(id=>({id,config:job(id).config}))})
  await Promise.all(ids.map(id=>wait(id,['done'])))
  assert(ids.every(id=>job(id).result.audioVerified && app.library.find(id).record.audioVerified))
  assert.match(new TextDecoder().decode((await reader.read()).value),/"job"/)
  controller.abort()
  const paths = ids.map(id=>app.queue.getResult(id).path)
  assert.equal(new Set(paths).size,3)
  assert.ok(paths.includes(join(folder,'视频 1 (3).mp4')))
  const data = await readFile(paths[0])
  const range = await http('file/' + ids[0],{headers:{range:'bytes=14-29'}})
  assert.equal(range.status,206)
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), data.subarray(14,30))
  const suffix = await http('file/' + ids[0],{headers:{range:'bytes=-200'}})
  assert.deepEqual(Buffer.from(await suffix.arrayBuffer()),data.subarray(-200))
  assert.equal((await http('file/' + ids[0],{headers:{range:'bytes=999999999-'}})).status,416)
  const files = (await readdir(app.temp)).filter(n=>n.endsWith('mkv'))
  assert.equal(files.length,0)
  await post('remove',{ids})
  assert.equal(app.queue.items.size,0)
  const persisted = new Library(dir,folder)
  assert.equal(persisted.list({type:'video',query:'视频'}).total,3)
  persisted.close()
  const r = await http('download/' + ids[0])
  assert.match(r.headers.get('content-disposition'),/attachment/)
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),data)
  await post('forget',{id:ids[0]})
  assert.equal((await http('file/' + ids[0])).status,404)
  assert.deepEqual(await readFile(paths[0]),data)
})
test('active and queued jobs cancel cleanly and can restart',async () => {
  await post('settings',{parallel:1,acceleration:false})
  const ids = await Promise.all([push('取消 1.mkv'),push('取消 2.mkv')])
  await Promise.all(ids.map(id=>wait(id,['ready'])))
  await post('start',{items:ids.map(id=>({id,config:{format:'webm'}}))})
  assert.equal(job(ids[1]).status,'queued')
  await post('cancel',{ids})
  await Promise.all(ids.map(id=>wait(id,['cancelled'])))
  await post('start',{items:ids.map(id=>({id,config:{format:'mp3'}}))})
  await Promise.all(ids.map(id=>wait(id,['done'])))
  await post('remove',{ids})
  assert.equal((await readdir(folder)).filter(n=>n.startsWith('.')).length,0)
})
test('direct reads leave originals intact, stale and malformed input fail without blocking the queue',async () => {
  const before = await stat(source)
  const id = await app.queue.add(source,'手持拍摄.mkv',true)
  await wait(id,['ready'])
  await post('start',{items:[{id,config:{format:'mp4'}}]})
  await wait(id,['done'])
  await post('remove',{ids:[id]})
  assert.equal((await stat(source)).mtimeMs,before.mtimeMs)
  assert.deepEqual(await readFile(source),body)
  const second = await app.queue.add(source,'手持拍摄.mkv',true)
  await wait(second,['ready'])
  await writeFile(source,'replaced')
  await post('start',{items:[{id:second,config:{format:'mp4'}}]})
  await wait(second,['error'])
  assert.match(job(second).error,/变化/)
  const bad = await push('损坏.mp4',Buffer.from('not a video'))
  await wait(bad,['error'])
  await post('remove',{ids:[bad,second]})
  await access(source)
  assert.equal(app.queue.items.size,0)
  assert.equal((await readdir(app.temp)).length,0)
})

test('folder batches are recursively imported and queued beyond a full history page',async () => {
  const files = join(dir,'批量目录')
  await mkdir(join(files,'子目录'),{recursive:true})
  const first = join(files,'样本-0.mkv')
  await writeFile(first,body)
  await writeFile(join(files,'说明.txt'),'not media')
  for (let n=1;n<55;n++) await link(first,join(files,n%2 ? '子目录':'','样本-' + n + '.mkv'))
  await post('settings',{parallel:3})
  const {added} = await post('pick',{kind:'paths',paths:files,to:'mp4'})
  assert.equal(added,55)
  const ids = [...app.queue.items.keys()]
  await Promise.all(ids.map(id=>wait(id,['ready'])))
  let peak = 0
  const watch = () => { peak = Math.max(peak,app.queue.snapshot().filter(j=>j.status==='running').length) }
  app.queue.on('message',watch)
  await post('start',{items:ids.map(id=>({id,config:job(id).config}))})
  await Promise.all(ids.map(id=>wait(id,['done'])))
  app.queue.off('message',watch)
  assert.equal(peak,3)
  const page1 = app.library.list({query:'样本-'})
  const page2 = app.library.list({query:'样本-',offset:50})
  assert.equal(page1.total,55)
  assert.equal(page1.records.length,50)
  assert.equal(page2.records.length,5)
  assert.equal(new Set([...page1.records,...page2.records].map(r=>r.id)).size,55)
  await post('remove',{ids})
  assert.deepEqual(await readFile(first),body)
})

test('recovery clears only known interrupted partial outputs and keeps original media',async () => {
  const p = join(folder,'.fileconvert-' + randomUUID() + '.part.mp4')
  const safe = join(folder,'原文件.mp4')
  await writeFile(p,'unfinished')
  await writeFile(safe,'existing video')
  const record = app.library.db.prepare('INSERT INTO working(path,pid) VALUES(?,?)')
  record.run(p,99999999)
  record.run(safe,99999999)
  await app.library.recover()
  await assert.rejects(access(p),{code:'ENOENT'})
  assert.equal(await readFile(safe,'utf8'),'existing video')
})
