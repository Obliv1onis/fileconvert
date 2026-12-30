import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { basename, join } from 'node:path'
import { configFor, describe, extOf, formatsFor, groupOf, preferred, selectedSubs } from '../shared/formats.mjs'
import { explainError, UserError } from './process.mjs'
import { inspect, convert } from './media.mjs'
import { displayPath, ensureOutput, publish, requireName } from './files.mjs'

export const discard = path => fs.unlink(path).catch(() => {})
const deletable = ['ready','error','cancelled','done']
const editable = ['ready','cancelled','error']
export class Queue extends EventEmitter {
  constructor(library, temp, caps) {
    super()
    this.library = library
    this.temp = temp
    this.caps = caps
    this.items = new Map()
    this.pendingProbes = []
    this.pendingJobs = []
    this.probes = new Set()
    this.workers = new Set()
    this.stopping = false
  }
  update(job, patch) {
    Object.assign(job.view, patch)
    if (this.items.has(job.view.id)) this.emit('message','job',job.view)
  }
  snapshot() { return [...this.items.values()].map(j=>j.view) }
  async add(path, original, local = false, intent = '') {
    const name = requireName(original)
    const stat = await fs.stat(path)
    if (!stat.isFile()) throw new UserError('请添加本机媒体文件。')
    const {size,mtimeMs} = stat
    if (size < 1) throw new UserError('文件为空，无法转换。')
    if (this.stopping) throw new UserError('本地引擎正在退出。')
    const id = randomUUID()
    const job = {
      path, mtimeMs, thumb:join(this.temp,id + '.jpg'), intent,
      view:{id, name, size, local, ext:extOf(name), status:'probing', progress:0}
    }
    this.items.set(id, job)
    this.update(job,{})
    this.pendingProbes.push(job)
    this.drain()
    return id
  }
  drain() {
    if (this.stopping) return
    for (const [list,active,limit,method,state] of [
      [this.pendingProbes,this.probes,3,'probe','probing'],
      [this.pendingJobs,this.workers,this.library.settings.parallel,'execute','queued']
    ]) {
      while (list.length && active.size < limit) {
        const job = list.shift()
        if (!this.items.has(job.view.id) || job.view.status !== state) continue
        const controller = job.controller = new AbortController()
        const task = this[method](job,controller.signal)
        active.add(task)
        task.catch(e=>this.update(job,{status:'error',error:explainError(e)})).finally(() => {
          active.delete(task)
          if (job.controller===controller) job.controller = null
          this.drain()
        })
      }
    }
  }
  async probe(job,signal) {
    try {
      const media = await inspect(job.path,job.thumb,signal)
      signal.throwIfAborted()
      const valid = formatsFor(media,this.caps.mac)
      const format = valid.includes(job.intent) ? job.intent : preferred(media,job.view.ext)
      const config = configFor(media,format)
      const mismatch = job.intent && format !== job.intent
      this.update(job,{media, status:'ready', config,
        note:mismatch ? (job.intent === 'mp3' && !media.audios.length ? '没有音轨，已切换输出格式。' : '目标格式不兼容，已自动调整。') : ''})
    } catch (e) {
      if (signal.aborted) return
      this.update(job,{status:'error',error:explainError(e,'probe')})
      if (!job.view.local) await discard(job.path)
    }
  }
  start(requests) {
    if (!Array.isArray(requests) || !requests.length) throw new UserError('请先选择需要转换的文件。')
    const planned = new Map()
    for (const {id,config} of requests) {
      const job = this.items.get(id)
      if (!job || !editable.includes(job.view.status) || !job.view.media) continue
      const m = job.view.media
      if (!config || !formatsFor(m,this.caps.mac).includes(config.format)) throw new UserError('此文件不支持所选的输出格式。')
      const clean = configFor(m,config.format,config)
      if (clean.mode === 'copy' && clean.size) throw new UserError('仅重新封装时无法更改分辨率。')
      if (clean.mode === 'copy' && clean.subs === 'auto' && selectedSubs(m,clean).length < m.subs.length)
        throw new UserError('仅重新封装无法保留这些字幕，请选择智能转换，或关闭字幕。')
      planned.set(job,clean)
    }
    if (!planned.size) throw new UserError('没有可开始的任务。')
    for (const [job,config] of planned) {
      job.settings = {...this.library.settings}
      this.update(job,{status:'queued', progress:0, speed:0, eta:0, strategy:describe(job.view.media,config), error:null, note:'', audioVerified:false, config})
      this.pendingJobs.push(job)
    }
    this.drain()
    return planned.size
  }
  async execute(job,signal) {
    const {view,settings:{folder,acceleration}} = job
    const {id,name,media,config} = view
    const temp = join(folder,'.fileconvert-' + randomUUID() + '.part.' + config.format)
    let tracked = false
    const started = Date.now()
    this.update(job,{status:'running',started})
    try {
      await ensureOutput(folder,this.library.defaultDir)
      if (view.local) {
        const stat = await fs.stat(job.path)
        if (stat.size !== view.size || stat.mtimeMs !== job.mtimeMs) throw new UserError('源文件已发生变化，请重新添加文件。')
      }
      signal.throwIfAborted()
      this.library.track(temp)
      tracked = true
      const strategy = await convert(job.path,temp,media,config,this.caps,acceleration,signal,patch => {
        if (!signal.aborted) this.update(job,patch)
      })
      signal.throwIfAborted()
      const {size} = await fs.stat(temp)
      if (!size) throw new UserError('未生成有效输出，请检查原始媒体。')
      signal.throwIfAborted()
      this.update(job,{status:'saving',progress:99.5,eta:0})
      const path = await publish(temp,folder,name,config.format)
      const record = {
        id, name:basename(path), folder:displayPath(folder), original:name, originalSize:view.size,
        format:config.format, type:groupOf(config.format), size, finished:Date.now(), strategy,
        elapsed:Date.now()-started, duration:media.duration, ...(view.audioVerified && {audioVerified:true})
      }
      job.output = {path,record}
      let note = ''
      try {
        this.library.save(record,folder)
        this.emit('message','library',{})
      } catch { note = '已保存文件，但无法写入转换记录。' }
      this.update(job,{status:'done',progress:100,result:record,note})
      if (!view.local) await discard(job.path)
    } catch (e) {
      if (signal.aborted) this.update(job,{status:'cancelled',progress:0, error:null})
      else {
        if (process.env.QZ_DEBUG) console.warn(e.message)
        this.update(job,{status:'error',error:explainError(e)})
      }
    } finally {
      if (tracked) await this.library.release(temp).catch(()=>{})
    }
  }
  cancel(ids) {
    for (const id of ids) {
      const job = this.items.get(id)
      if (!job) continue
      if (job.view.status === 'queued') {
        this.pendingJobs = this.pendingJobs.filter(item=>item !== job)
        this.update(job,{status:'cancelled',progress:0})
      } else if (job.view.status === 'running') {
        this.update(job,{status:'cancelling'})
        job.controller?.abort()
      }
    }
  }
  detach(ids, includeProbing = false) {
    const removed = []
    for (const id of ids) {
      const job = this.items.get(id)
      if (!job || !(deletable.includes(job.view.status) || (includeProbing && job.view.status === 'probing'))) continue
      if (job.view.status === 'probing') job.controller?.abort()
      this.items.delete(id)
      removed.push(job)
    }
    if (removed.length) this.emit('message','removed',removed.map(job=>job.view.id))
    return removed
  }
  async remove(ids) {
    const pending = []
    for (const job of this.detach(ids,true)) {
      pending.push(discard(job.thumb),discard(job.thumb+'.decoded.png'))
      if (!job.view.local) pending.push(discard(job.path))
    }
    await Promise.all(pending)
  }
  getResult(id) {
    const item = this.items.get(id)?.output || this.library.find(id)
    if (!item) throw new UserError('找不到此转换记录。',404)
    return item
  }
  async close() {
    this.stopping = true
    for (const job of this.items.values()) job.controller?.abort()
    await Promise.allSettled([...this.workers,...this.probes])
  }
}
