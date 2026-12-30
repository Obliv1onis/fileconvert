import { createService } from './lib/http.mjs'
import { run, isMac, isWindows } from './lib/process.mjs'
import { openExplorer } from './lib/windows.mjs'
import { translate } from './shared/messages.mjs'

const port = Number(process.env.PORT || 3781)
const origin = 'http://127.0.0.1:' + port
const openBrowser = async () => {
  if (!process.argv.includes('--open')) return
  try {
    if (isWindows) await openExplorer(origin)
    else await run(isMac ? '/usr/bin/open' : 'xdg-open',[origin])
  } catch { console.log('Open ' + origin + ' in your browser.') }
}
async function start() {
  let running = false
  try {
    const res = await fetch(origin + '/api/health',{signal:AbortSignal.timeout(1200),redirect:'error'})
    running = (await res.json()).app === 'fileconvert'
  } catch {}
  if (running) {
    console.log('FileConvert is already running at ' + origin)
    return openBrowser()
  }
  await import('./tools/build.mjs')
  const app = await createService({})
  const stop = async () => {
    await app.close()
    process.exitCode = 0
  }
  process.once('SIGINT',stop)
  process.once('SIGTERM',stop)
  process.once('SIGHUP',stop)
  try {
    await new Promise((ok,fail) => {
      app.server.once('error',fail)
      app.server.listen(port,'127.0.0.1',ok)
    })
  } catch (e) {
    await app.close()
    throw e
  }
  console.log('\n  FileConvert  ·  ' + origin + '\n  FFmpeg ' + app.queue.caps.version +
    (app.queue.caps.h264 || app.queue.caps.hevc ? '  ·  Hardware encoding available' : '  ·  Software encoding') +
    '\n\n  Leave this terminal open. Press Ctrl+C to stop the server.\n')
  await openBrowser()
}
start().catch(error => {
  console.error(error.code === 'EADDRINUSE' ? 'Port ' + port + ' is in use. Set PORT to another number.' : translate('en',error.message))
  process.exitCode = 1
})
