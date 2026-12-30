import http from 'node:http'
import { createWriteStream, promises as fs } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join, basename, resolve, extname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { extOf } from '../shared/formats.mjs'
import { Queue, discard } from './queue.mjs'
import { sweepCache } from './cache.mjs'
import { Library, requireName, filesIn, ensureOutput, reveal, pick, localPaths, spaceAt } from './files.mjs'
import { capabilities, explainError, UserError } from './process.mjs'

const root = fileURLToPath(new URL('../',import.meta.url))
const publicFolder = join(root,'public')
const types = {
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.svg':'image/svg+xml','.woff2':'font/woff2','.jpg':'image/jpeg','.png':'image/png','.gif':'image/gif',
  '.webp':'image/webp','.avif':'image/avif','.heic':'image/heic','.tiff':'image/tiff','.bmp':'image/bmp',
  '.mp4':'video/mp4','.m4v':'video/mp4','.mkv':'video/x-matroska','.webm':'video/webm','.mov':'video/quicktime',
  '.avi':'video/x-msvideo','.ts':'video/mp2t','.mp3':'audio/mpeg','.m4a':'audio/mp4','.wav':'audio/wav',
  '.flac':'audio/flac','.aac':'audio/aac','.ogg':'audio/ogg','.opus':'audio/ogg','.aiff':'audio/aiff'
}
const send = (res,value,status = 200) => {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(value))
}
function invalid() { throw new UserError('请求参数有误。') }
async function jsonBody(req) {
  const parts = []
  let total = 0
  for await (const part of req) {
    total += part.length
    if (total > 16 * 1024 * 1024) invalid()
    parts.push(part)
  }
  if (!total) return {}
  try {
    const body = JSON.parse(Buffer.concat(parts).toString('utf8'))
    if (body && typeof body === 'object') return body
  } catch {}
  invalid()
}
async function streamFile(req,res,path,{download = false, size:expected} = {}) {
  let file
  try {
    file = await fs.open(path,'r')
    const {size} = await file.stat()
    if (expected != null && expected !== size) throw new UserError('输出文件已被更改，请在输出文件夹中查看。',409)
    const headers = {'Content-Type':types[extname(path).toLowerCase()] || 'application/octet-stream','Accept-Ranges':'bytes'}
    if (download) headers['Content-Disposition'] = "attachment; filename*=UTF-8''" + encodeURIComponent(basename(path)).replace(/['()*]/g,ch=>'%' + ch.charCodeAt(0).toString(16).toUpperCase())
    let start = 0, end = size - 1
    const range = req.headers.range
    if (range) {
      const pair = /^bytes=(\d*)-(\d*)$/.exec(range)
      if (pair) {
        start = pair[1] ? Number(pair[1]) : Math.max(0,size - Number(pair[2]))
        if (pair[1] && pair[2]) end = Math.min(end,Number(pair[2]))
      }
      if (!pair || start > end || start >= size) {
        res.writeHead(416,{'Content-Range':'bytes */' + size})
        res.end()
        return
      }
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size
    }
    headers['Content-Length'] = end - start + 1
    res.writeHead(range ? 206 : 200,headers)
    if (req.method === 'HEAD' || !size) return res.end()
    await pipeline(file.createReadStream({start,end,autoClose:false}),res)
  } catch (error) {
    if (error.code === 'ENOENT') throw new UserError('文件已被移动或删除。',404)
    throw error
  } finally { await file?.close().catch(()=>{}) }
}
export async function createService({base = resolve(process.env.QZ_DATA_DIR || join(root,'.local')), defaultDir, caps} = {}) {
  caps ||= await capabilities()
  await fs.mkdir(base,{recursive:true,mode:0o700})
  await sweepCache(base)
  const temp = join(base,'work-' + process.pid + '-' + randomUUID())
  await fs.mkdir(temp,{mode:0o700})
  const library = new Library(base,defaultDir)
  await library.recover()
  const queue = new Queue(library,temp,caps)
  const clients = new Set()
  const key = randomUUID()
  const session = randomUUID()
  const control = new AbortController()
  const uploads = new Set()
  let downloads = 0, clearing
  let version = 0
  const broadcast = (event,data) => {
    const message = 'data: ' + JSON.stringify({event,data,version:++version}) + '\n\n'
    for (const res of clients) res.write(message)
  }
  queue.on('message',broadcast)
  const beat = setInterval(() => {
    for (const res of clients) res.write(': local\n\n')
  },15000)
  beat.unref()

  async function clearCache() {
    if (downloads) throw new UserError('文件正在下载，请在下载结束后再清理。',409)
    // Forget the web entries synchronously, before yielding to new conversions.
    const records = library.clearHistoryCache()
    const removed = queue.detach(queue.items.keys())
    const active = queue.items.size + uploads.size
    broadcast('cleared',{})
    const keep = new Set()
    for (const job of removed) {
      if (job.view.local) keep.add(job.path)
      if (job.output) keep.add(job.output.path)
    }
    const result = await sweepCache(base,temp,()=>{
      for (const path of uploads) keep.add(path)
      for (const job of queue.items.values()) {
        keep.add(job.path)
        keep.add(job.thumb)
        keep.add(job.thumb+'.decoded.png')
      }
      return keep
    })
    const settings = await library.preferences()
    broadcast('settings',settings)
    return {...result,jobs:removed.length,records,active}
  }

  async function ingest(req,res,url) {
    let name
    try { name = requireName(decodeURIComponent(req.headers['x-file-name'] || '')) }
    catch { throw new UserError('无法识别文件名或格式。') }
    const path = join(temp,randomUUID() + '.' + extOf(name))
    uploads.add(path)
    try {
      const available = await spaceAt(temp)
      if (available && Number(req.headers['content-length']) > available) {
        throw new UserError('临时磁盘空间不足，请改用“大文件直读”。',507)
      }
      // Backpressure is handled by pipeline. No request buffering or upload time limit.
      const writer = createWriteStream(path,{flags:'wx',mode:0o600})
      await pipeline(req,writer)
      const id = await queue.add(path,name,false,url.searchParams.get('to') || '')
      send(res,{id})
    } catch (error) {
      await discard(path)
      throw error
    } finally { uploads.delete(path) }
  }
  async function choose(req,res,body) {
    if (!['files','folder','output','paths'].includes(body.kind)) invalid()
    const paths = body.kind === 'paths' ? localPaths(body.paths) : await pick(body.kind,control.signal,req.headers['x-qz-language'])
    if (paths.length === 0) return send(res,{cancelled:true})
    if (body.kind === 'output') {
      const folder = resolve(paths[0])
      await ensureOutput(folder,library.defaultDir)
      library.update({folder})
      const settings = await library.preferences()
      broadcast('settings',settings)
      return send(res,{settings})
    }
    let added = 0, skipped = 0
    for await (const path of body.kind === 'folder' ? filesIn(paths[0]) : paths) {
      try {
        if (body.from && extOf(path) !== body.from) { skipped++; continue }
        await queue.add(path,basename(path),true,body.to)
        added++
      } catch { skipped++ }
    }
    if (!added) throw new UserError('没有找到可转换的文件，请选择本机视频、音频或图片。')
    send(res,{added,skipped})
  }
  async function api(req,res,url,path) {
    if (req.method === 'POST') {
      if (req.headers['x-qz-key'] !== key) throw new UserError('本地会话已更新，请刷新网页。',403)
      if (path === '/api/upload') return ingest(req,res,url)
      const body = await jsonBody(req)
      switch (path) {
        case '/api/clear-cache': {
          if (Object.keys(body).length) invalid()
          clearing ??= clearCache().finally(()=>{clearing = null})
          return send(res,await clearing)
        }
        case '/api/shutdown': {
          if (body.confirm !== true) invalid()
          queue.stopping = true
          res.once('finish',()=>setImmediate(()=>close().catch(e=>console.error('关闭引擎失败',e.message))))
          return send(res,{ok:true})
        }
        case '/api/pick': return choose(req,res,body)
        case '/api/start': return send(res,{count:queue.start(body.items)})
        case '/api/cancel':
        case '/api/remove':
          if (!Array.isArray(body.ids)) invalid()
          if (path === '/api/cancel') queue.cancel(body.ids)
          else await queue.remove(body.ids)
          return send(res,{ok:true})
        case '/api/settings': {
          const next = {}
          if (Number.isInteger(body.parallel) && body.parallel >= 1 && body.parallel <= 8) next.parallel = body.parallel
          if (typeof body.acceleration === 'boolean') next.acceleration = body.acceleration
          if (body.resetOutput === true) next.folder = library.defaultDir
          library.update(next)
          queue.drain()
          const settings = await library.preferences()
          broadcast('settings',settings)
          return send(res,{settings})
        }
        case '/api/reveal': {
          if (body.id) await reveal(queue.getResult(body.id).path)
          else await reveal(await ensureOutput(library.settings.folder,library.defaultDir),true)
          return send(res,{ok:true})
        }
        case '/api/forget':
          if (body.all !== true && !body.id) invalid()
          library.forget(body.all === true ? null : body.id)
          broadcast('library',{})
          return send(res,{ok:true})
      }
    } else if (['GET','HEAD'].includes(req.method)) {
      if (path === '/api/health') return send(res,{app:'fileconvert',ready:true})
      if (path === '/api/events') {
        res.writeHead(200,{'Content-Type':'text/event-stream','Connection':'keep-alive','X-Accel-Buffering':'no'})
        res.write('retry: 1800\ndata: ' + JSON.stringify({event:'init',data:{jobs:queue.snapshot(),caps,session},version}) + '\n\n')
        clients.add(res)
        res.on('close',()=>clients.delete(res))
        return
      }
      if (path === '/api/history') return send(res,library.list(Object.fromEntries(url.searchParams)))
      if (path === '/api/settings') return send(res,await library.preferences())
      const match = /^\/api\/(file|thumb|download)\/([0-9a-f-]{36})$/.exec(path)
      if (match) {
        const [,type,id] = match
        if (type === 'thumb') {
          const job = queue.items.get(id)
          if (job?.view.media?.thumbnail) return streamFile(req,res,job.thumb)
        } else {
          const result = queue.getResult(id)
        const download = type === 'download'
        if (download) downloads++
        try { return await streamFile(req,res,result.path,{download,size:result.record.size}) }
        finally { if (download) downloads-- }
        }
      }
    }
    throw new UserError('没有找到该资源。',404)
  }
  const handle = async (req,res) => {
    const port = req.socket.localPort
    const host = req.headers.host
    if (!['127.0.0.1:' + port,'localhost:' + port].includes(host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host) ||
      ![undefined,'none','same-origin'].includes(req.headers['sec-fetch-site'])) {
      throw new UserError('仅允许从本机页面使用该服务。',403)
    }
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
    const url = new URL(req.url,'http://' + host)
    const path = url.pathname
    if (path.startsWith('/api/')) return api(req,res,url,path)
    if (['GET','HEAD'].includes(req.method)) {
      if (path === '/' || path === '/index.html') {
        const html = await fs.readFile(join(publicFolder,'index.html'),'utf8')
        res.writeHead(200,{'Content-Type':types['.html']})
        res.end(html.replace('__QZ_KEY__',key))
        return
      }
      if (/^\/(app\.js|app\.css|logo\.svg|drop\.svg|inter\.woff2)$/.test(path)) {
        return streamFile(req,res,join(publicFolder,path.slice(1)))
      }
    }
    throw new UserError('没有找到该页面。',404)
  }
  const server = http.createServer((req,res) => {
    handle(req,res).catch(error => {
      if (res.headersSent || res.destroyed) return res.destroy()
      if (process.env.QZ_DEBUG) console.warn(error.message)
      send(res,{error:explainError(error)},error.status || 500)
    })
  })
  server.requestTimeout = 0
  server.timeout = 0
  let closing
  function close() {
    if (closing) return closing
    return closing = (async () => {
      clearInterval(beat)
      control.abort()
      for (const res of clients) res.end()
      const stopped = new Promise(resolve=>server.close(resolve))
      server.closeAllConnections()
      await Promise.all([queue.close(),stopped,clearing?.catch(()=>{})])
      library.close()
      await fs.rm(temp,{recursive:true,force:true})
    })()
  }
  return {server,queue,library,temp,close}
}
