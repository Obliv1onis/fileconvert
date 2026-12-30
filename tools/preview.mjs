// Isolated, local-only screenshots. No personal browser profile or user media is touched.
import './build.mjs'
import { chromium } from 'playwright-core'
import { createService } from '../lib/http.mjs'
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { run, ffmpeg } from '../lib/process.mjs'
import sharp from 'sharp'

const onlyHome = process.argv.includes('--home')
const scratch = await mkdtemp(join(tmpdir(),'fileconvert-browser-'))
const output = join(scratch,'output')
const qa = '.local/qa'
await mkdir(qa,{recursive:true,mode:0o700})
const app = await createService({base:scratch,defaultDir:output})
app.server.listen(0,'127.0.0.1')
await once(app.server,'listening')
const origin = 'http://127.0.0.1:' + app.server.address().port
const errors = []
let browser
try {
  const windowsApps = [process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean)
  const executablePath = process.env.CHROME_PATH || [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome','/usr/bin/chromium',
    ...windowsApps.map(root=>join(root,'Google','Chrome','Application','chrome.exe')),
    ...windowsApps.map(root=>join(root,'Microsoft','Edge','Application','msedge.exe'))
  ].find(existsSync)
  browser = await chromium.launch({executablePath,headless:true,args:['--disable-background-networking','--no-first-run']})
  const page = await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:900},deviceScaleFactor:1})
  page.setDefaultTimeout(process.platform==='win32' ? 60000 : 12000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{
    if(r.status()<400 || r.status()===400 && r.url().endsWith('/api/pick') && r.request().postData()?.includes('example.org')) return
    errors.push('Unexpected response ' + r.status() + ' ' + r.url())
  })
  await page.route('**/*',route=>{
    if (route.request().url().startsWith(origin + '/')) return route.continue()
    errors.push('Unexpected outgoing request')
    return route.abort()
  })
  const button = name=>page.getByRole('button',{name,exact:true})
  const click = name=>button(name).click()
  const visible = text=>page.getByText(text,{exact:true}).first().waitFor()
  const shot = async (name,width,height) => {
    if (width) await page.setViewportSize({width,height})
    await page.evaluate(async()=>{await document.fonts.ready})
    await page.waitForTimeout(240)
    const overflow = await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)
    if (overflow > 1) errors.push(name + ' overflows by ' + overflow)
    await page.screenshot({path:join(qa,name+'.png'),animations:'disabled',fullPage:true})
    console.log('Checked',name)
  }
  await page.goto(origin)
  // A fresh profile starts in English even when the system locale is Chinese.
  await visible('Engine ready')
  assert.equal(await page.locator('html').getAttribute('lang'),'en')
  assert.equal(await page.title(),'FileConvert · Local file converter')
  assert.equal(await button('FileConvert home').innerText(),'FileConvert')
  await shot('home')
  await shot('laptop',1280,760)
  if (process.argv.includes('--readme')) {
    // Stop above the temporary output directory, which varies by machine.
    const {y} = await page.locator('.local-bar').boundingBox()
    await mkdir('docs',{recursive:true})
    await page.screenshot({path:'docs/converter.png',clip:{x:0,y:0,width:1280,height:Math.floor(y)}})
  }
  await shot('short',1280,720)
  await shot('mobile',390,844)
  await shot('english-small',320,700)
  if (!onlyHome) {
    await import('./english.mjs').then(m=>m.verifyEnglish({page,shot,button,click,visible,scratch,output,app,assert,ffmpeg,run}))
    await page.setViewportSize({width:1366,height:840})
    await click('中文')
    await visible('本地引擎就绪')
    assert.equal(await page.title(),'轻转 · 本地文件转换器')
    assert.equal(await button('轻转首页').innerText(),'轻转')
    await shot('chinese-home')
    await page.reload()
    await visible('本地引擎就绪')
    assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN')
    await import('./workflows.mjs').then(m=>m.verify({page,shot,button,click,visible,scratch,output,app,assert,ffmpeg,run,sharp}))
  }
  assert.deepEqual(errors,[])
} catch (e) {
  console.error(errors)
  const page = browser?.contexts()[0]?.pages()[0]
  await page?.screenshot({path:join(qa,'failed.png'),fullPage:true}).catch(()=>{})
  throw e
} finally {
  await browser?.close()
  await app.close()
  await rm(scratch,{recursive:true,force:true})
}
