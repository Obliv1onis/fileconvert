// Exercise the same double-click launcher as an end user, in a disposable
// profile. Suppress only the browser window. Does not need npm packages itself.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const windows = process.platform==='win32'
const profile = await mkdtemp(join(tmpdir(),'FileConvert launcher 测试 '))
const probe = createServer().listen(0,'127.0.0.1')
await once(probe,'listening')
const port = probe.address().port
await new Promise(resolve=>probe.close(resolve))
const origin = 'http://127.0.0.1:'+port
const env = {...process.env,QZ_DATA_DIR:profile,QZ_NO_OPEN:'1',PORT:String(port)}
const launch = () => {
  const program = windows ? process.env.ComSpec : './启动轻转.command'
  const child = spawn(program,windows ? ['/d','/c','call','Start FileConvert.cmd'] : [],{
    env,stdio:['ignore','pipe','inherit'],windowsHide:true
  })
  let text = ''
  child.stdout.on('data',chunk=>{text+=chunk;process.stdout.write(chunk)})
  return {child,closed:once(child,'close'),log:()=>text}
}
const engine = launch()
try {
  const deadline = Date.now()+180000
  let health
  while (Date.now()<deadline && engine.child.exitCode===null) {
    health = await fetch(origin+'/api/health',{signal:AbortSignal.timeout(2000)}).then(r=>r.json()).catch(()=>null)
    if (health?.ready) break
    await delay(300)
  }
  assert.deepEqual(health,{app:'fileconvert',ready:true})
  assert((await stat(join(profile,'library.sqlite'))).size>0)
  const html = await (await fetch(origin)).text()
  assert.match(html,/<title>FileConvert · Local file converter<\/title>/)
  assert.match(await (await fetch(origin+'/app.js')).text(),/qz-language/)
  const second = launch()
  const [code] = await second.closed
  assert.equal(code,0)
  assert.match(second.log(),/FileConvert is already running at/)
  const key = html.match(/name="qz-key" content="([^"]+)"/)[1]
  const response = await fetch(origin+'/api/shutdown',{method:'POST',headers:{'x-qz-key':key,'content-type':'application/json'},body:'{"confirm":true}'})
  assert(response.ok)
  assert.equal((await engine.closed)[0],0)
  console.log('Launcher, local web page, second launch and shutdown passed.')
} finally {
  if (engine.child.exitCode===null) engine.child.kill()
  await rm(profile,{recursive:true,force:true,maxRetries:3})
}
