import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { get, request } from 'node:http'
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm, symlink, stat, truncate } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import sharp from 'sharp'
import { createService } from '../lib/http.mjs'
import { Library } from '../lib/files.mjs'

async function setup(t) {
  const base = await mkdtemp(join(tmpdir(),'fileconvert-clean-'))
  const output = join(base,'Downloads','轻转')
  await mkdir(output,{recursive:true})
  const app = await createService({base,defaultDir:output,caps:{mac:false}})
  t.after(async()=>{
    await app.close()
    await rm(base,{recursive:true,force:true})
  })
  app.server.listen(0,'127.0.0.1')
  await once(app.server,'listening')
  const origin = 'http://127.0.0.1:' + app.server.address().port
  const url = origin + '/api/'
  const key = (await (await fetch(origin)).text()).match(/name="qz-key" content="([^"]+)"/)[1]
  const clear = async (body={},auth=key) => {
    const response = await fetch(url+'clear-cache',{method:'POST',headers:{'x-qz-key':auth},body:JSON.stringify(body)})
    return {status:response.status,...await response.json()}
  }
  return {base,output,app,url,key,clear}
}

const pic = () => sharp({create:{width:30,height:30,channels:3,background:'#4573ef'}}).png().toBuffer()
async function wait(app,id,state) {
  for(let n=0;n<500;n++) {
    const view = app.queue.items.get(id)?.view
    if (view?.status === state) return view
    if (view?.status === 'error') assert.fail(view.error)
    await delay(10)
  }
  assert.fail('Did not reach '+state)
}

test('manual clear forgets all history and idle jobs, preserving saved downloads, local inputs, settings and unrelated files',async t=>{
  const {base,output,app,clear,url} = await setup(t)
  const source = join(base,'原图.png'), downloaded = join(base,'Downloads','另存为.jpg')
  const data = await pic()
  await writeFile(source,data)
  const id = await app.queue.add(source,'原图.png',true,'jpg')
  const ready = await wait(app,id,'ready')
  app.queue.start([{id,config:ready.config}])
  const done = await wait(app,id,'done')
  const resultPath = app.queue.getResult(id).path
  const expected = await readFile(resultPath)
  const transfer = await fetch(url+'download/'+id)
  await writeFile(downloaded,Buffer.from(await transfer.arrayBuffer()))
  assert.equal(app.queue.items.size,1)
  assert.equal(app.library.list().total,1)
  for (let i=0;i<55;i++) app.library.save({...done.result,id:randomUUID()},output)
  app.library.update({parallel:4,acceleration:false})

  const abandoned = join(base,'work-99999999-'+randomUUID())
  const other = join(base,'work-'+process.pid+'-'+randomUUID())
  await mkdir(abandoned)
  await mkdir(other)
  const elsewhere = join(other,randomUUID()+'.mkv')
  const unrelated = join(app.temp,'keep.png')
  const link = join(app.temp,randomUUID()+'.png')
  const folderLink = join(base,'work-99999998-'+randomUUID())
  const onlyInOutput = join(output,randomUUID()+'.png')
  await writeFile(onlyInOutput,data)
  await writeFile(elsewhere,data)
  await writeFile(unrelated,data)
  let fileSymlink = true
  try { await symlink(onlyInOutput,link) }
  catch (error) {
    if (process.platform!=='win32' || error.code!=='EPERM') throw error
    fileSymlink = false
    t.diagnostic('File symlinks require Windows Developer Mode. Testing directory junction protection.')
  }
  await symlink(output,folderLink,process.platform==='win32'?'junction':'dir')
  const orphan = join(abandoned,randomUUID()+'.mp4')
  const intermediate = join(app.temp,randomUUID()+'.jpg.decoded.png')
  await writeFile(orphan,'orphan')
  await writeFile(intermediate,'intermediate')
  const thumb = app.queue.items.get(id).thumb
  const bytes = (await stat(thumb)).size + 'orphan'.length + 'intermediate'.length
  assert.equal((await clear({},'bad-token')).status,403)
  assert.equal((await clear({path:downloaded})).status,400)
  assert.equal((await fetch(url+'clear-cache')).status,404)
  assert.equal(app.library.list().total,56)

  const response = await clear()
  assert.deepEqual(response,{status:200,jobs:1,records:56,active:0,files:3,bytes,failed:0})
  assert.equal(app.queue.items.size,0)
  assert.equal((await (await fetch(url+'history')).json()).total,0)
  assert.equal((await fetch(url+'download/'+id)).status,404)
  assert.equal((await readFile(join(base,'library.sqlite'))).includes(Buffer.from('原图.png')),false)
  assert.equal((await stat(join(base,'library.sqlite-wal'))).size,0)
  for(const path of [orphan,thumb,intermediate,abandoned]) await assert.rejects(stat(path),{code:'ENOENT'})
  assert.deepEqual(await readFile(resultPath),expected)
  assert.deepEqual(await readFile(downloaded),expected)
  for (const path of [source,elsewhere,unrelated,onlyInOutput]) assert.deepEqual(await readFile(path),data)
  if (fileSymlink) assert.deepEqual(await readFile(link),data)
  const reopened = new Library(base,output)
  assert.equal(reopened.list().total,0)
  assert.equal(reopened.settings.parallel,4)
  assert.equal(reopened.settings.acceleration,false)
  reopened.close()
  assert.deepEqual(await clear(),{status:200,jobs:0,records:0,active:0,files:0,bytes:0,failed:0})
})

test('manual clear during ingest and conversion leaves live files readable, removes idle uploads and is safe to repeat',async t=>{
  const {app,clear,url,key} = await setup(t)
  const data = await pic()
  const upload = request(url+'upload',{method:'POST',headers:{'x-qz-key':key,'x-file-name':'image.png'}})
  const response = once(upload,'response')
  upload.write(data.subarray(0,12))
  for (let n=0;n<100 && !(await readdir(app.temp)).length;n++) await delay(10)
  const pending = await clear()
  assert.equal(pending.active,1)
  assert.equal(pending.files,0)
  upload.end(data.subarray(12))
  const [res] = await response
  let text = ''
  for await (const part of res) text += part
  const {id} = JSON.parse(text)
  const job = await wait(app,id,'ready')
  assert.deepEqual(await readFile(app.queue.items.get(id).path),data)
  app.queue.start([{id,config:job.config}])
  const busy = await clear()
  assert.equal(busy.active,1)
  assert.equal(busy.jobs,0)
  const done = await wait(app,id,'done')
  const destination = app.queue.getResult(id).path
  assert.equal((await stat(destination)).size,done.result.size)
  const idle = await fetch(url+'upload',{method:'POST',headers:{'x-qz-key':key,'x-file-name':'idle.png'},body:data})
  const next = (await idle.json()).id
  await wait(app,next,'ready')
  const [a,b] = await Promise.all([clear(),clear()])
  assert.equal(a.status,200)
  assert.equal(b.status,200)
  assert.ok(Math.max(a.bytes,b.bytes)>=data.length)
  assert.equal(app.queue.items.size,0)
  assert.deepEqual(await readdir(app.temp),[])
  assert.equal((await stat(destination)).size,done.result.size)
})

test('an active browser download cannot be interrupted by manual cleanup',async t=>{
  const {output,app,clear,url} = await setup(t)
  const file = join(output,'large.mp4')
  const size = 64 * 1024**2
  await writeFile(file,'sample')
  await truncate(file,size)
  const id = randomUUID()
  app.library.save({id,name:'large.mp4',type:'video',original:'large.mkv',finished:Date.now(),size},output)
  const stream = get(url+'download/'+id)
  const [res] = await once(stream,'response')
  res.pause()
  try {
    const busy = await clear()
    assert.equal(busy.status,409)
    assert.equal(app.library.list().total,1)
  } finally {
    const closed = once(res,'close')
    res.destroy()
    await closed
  }
  for (let n=0;n<100 && (await clear()).status===409;n++) await delay(10)
  assert.equal(app.library.list().total,0)
  assert.equal((await stat(file)).size,size)
})
