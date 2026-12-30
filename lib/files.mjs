import { promises as fs, constants } from 'node:fs'
import { dirname, join, basename, parse, isAbsolute, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { run, isMac, isWindows, UserError } from './process.mjs'
import { checkWindowsFolder, openExplorer, windowsPath, windowsPicker, windowsStem } from './windows.mjs'
import { extOf, input, groupOf } from '../shared/formats.mjs'

export const defaultOutput = join(homedir(),'Downloads',isWindows ? 'FileConvert' : '轻转')
export const displayPath = path => path.startsWith(homedir() + '/') ? '~' + path.slice(homedir().length) : path

export function requireName(original) {
  const name = basename(original || '').replace(/[\x00-\x1f\x7f]/g,'').trim().normalize('NFC')
  if (!name || name.startsWith('.') || !groupOf(extOf(name),input)) throw new UserError('暂不支持这个文件，请选择视频、音频或图片。')
  return name
}

export async function spaceAt(path) {
  for (;;) {
    try {
      const {bsize,bavail} = await fs.statfs(path)
      return bsize * bavail
    } catch {
      if (dirname(path) === path) return null
      path = dirname(path)
    }
  }
}

export async function ensureOutput(path, defaultDir) {
  if (path === defaultDir) await fs.mkdir(path,{recursive:true})
  const stat = await fs.stat(path)
  if (!stat.isDirectory()) throw new UserError('输出文件夹已移动或不存在，请重新选择。')
  await fs.access(path,constants.W_OK)
  return path
}

export async function publish(temp,folder,sourceName,format) {
  // Publish a completed file without ever replacing a user's existing output, even with concurrent jobs.
  const stem = parse(sourceName).name.trim()
  const chars = Array.from(isWindows ? windowsStem(stem) : stem || '转换文件')
  while (Buffer.byteLength(chars.join('')) > 220) chars.pop()
  for (let count = 1; ; count++) {
    const file = chars.join('') + (count === 1 ? '' : ' (' + count + ')') + '.' + format
    const path = join(folder,file)
    try {
      try {
        await fs.link(temp,path)
      } catch (e) {
        if (!['EPERM','ENOSYS','EOPNOTSUPP','ENOTSUP','EXDEV'].includes(e.code)) throw e
        // External volumes such as exFAT may not support hard links.
        await fs.copyFile(temp,path,constants.COPYFILE_EXCL)
      }
      return path
    } catch (e) { if (e.code !== 'EEXIST') throw e }
  }
}

export async function cleanPartial(path) {
  return Promise.all([path,path+'.decoded.png',path+'.flat.png'].map(async item=>{
    try { await fs.unlink(item) } catch (e) { if (e.code!=='ENOENT') throw e }
  }))
}

export class Library {
  constructor(base, defaultDir = defaultOutput) {
    this.defaultDir = defaultDir
    this.db = new DatabaseSync(join(base,'library.sqlite'))
    this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;' +
      'CREATE TABLE IF NOT EXISTS prefs (id INTEGER PRIMARY KEY, data TEXT NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS working (path TEXT PRIMARY KEY, pid INTEGER NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS history (id TEXT PRIMARY KEY, folder TEXT, name TEXT, original TEXT, type TEXT, finished INTEGER, data TEXT NOT NULL);' +
      'CREATE INDEX IF NOT EXISTS bytime ON history(finished DESC);')
    const row = this.db.prepare('SELECT data FROM prefs WHERE id=1').get()
    this.settings = {folder:defaultDir, parallel:2, acceleration:true, ...(row ? JSON.parse(row.data) : {})}
  }
  track(path) {
    this.db.prepare('INSERT INTO working (path, pid) VALUES (?,?)').run(path,process.pid)
  }
  async release(path) {
    await cleanPartial(path)
    this.db.prepare('DELETE FROM working WHERE path=?').run(path)
  }
  async recover() {
    for (const {path,pid} of this.db.prepare('SELECT path,pid FROM working').all()) {
      if (!/^\.fileconvert-[a-f0-9-]{36}\.part\.[a-z0-9]+$/.test(basename(path))) continue
      try { process.kill(pid,0) } catch (e) {
        if (e.code==='ESRCH') await this.release(path).catch(()=>{})
      }
    }
  }
  update(fields) {
    const next = {...this.settings,...fields}
    this.db.prepare('INSERT OR REPLACE INTO prefs (id, data) VALUES (1, ?)').run(JSON.stringify(next))
    this.settings = next
  }
  async preferences() {
    const {folder, parallel, acceleration} = this.settings
    return {folder:displayPath(folder), parallel, acceleration, defaultFolder:folder === this.defaultDir, free:await spaceAt(folder)}
  }
  save(record,folder) {
    this.db.prepare('INSERT INTO history (id,folder,name,original,type,finished,data) VALUES (?,?,?,?,?,?,?)')
      .run(record.id,folder,record.name,record.original,record.type,record.finished,JSON.stringify(record))
  }
  list({query = '',type = '',offset = 0} = {}) {
    const q = String(query).trim().toLowerCase()
    const filter = ' WHERE (? = \'\' OR type = ?) AND (instr(lower(name),?) OR instr(lower(original),?))'
    const base = [String(type),String(type),q,q]
    const total = this.db.prepare('SELECT COUNT(*) AS total FROM history' + filter).get(...base).total
    const records = this.db.prepare('SELECT data FROM history' + filter + ' ORDER BY finished DESC, rowid DESC LIMIT 50 OFFSET ?')
      .all(...base,Math.max(0,parseInt(offset,10) || 0)).map(row=>JSON.parse(row.data))
    return {records,total}
  }
  find(id) {
    const row = this.db.prepare('SELECT folder,name,data FROM history WHERE id=?').get(id)
    if (row) return {path:join(row.folder,row.name),record:JSON.parse(row.data)}
  }
  forget(id) {
    if (id) return this.db.prepare('DELETE FROM history WHERE id=?').run(id).changes
    return this.db.prepare('DELETE FROM history').run().changes
  }
  clearHistoryCache() {
    const records = this.forget()
    // Reclaim pages formerly occupied by filenames and history. Preserve the
    // settings and live work tables even if another reader delays compaction.
    try {
      if (records || this.db.prepare('PRAGMA freelist_count').get().freelist_count) this.db.exec('VACUUM')
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    } catch { /* The deletion was committed independently of compaction. */ }
    return records
  }
  close() { this.db.close() }
}

let choosing = false
export async function pick(kind, signal, language) {
  if (!isMac && !isWindows) throw new UserError('此系统不支持本机文件选择窗口，请粘贴文件路径。')
  if (choosing) throw new UserError('已有一个选择窗口，请先在该窗口完成选择。')
  choosing = true
  const prompts = language === 'zh-CN' ? {
    files:'选择要直接转换的本机文件', folder:'选择文件夹，将读取其中的视频、音频和图片', output:'选择转换结果的保存位置'
  } : {
    files:'Choose local files to convert', folder:'Choose a folder of videos, audio files or images', output:'Choose where to save converted files'
  }
  try {
    if (isWindows) {
      const selected = await windowsPicker(kind,prompts[kind],signal)
      const paths = selected.map(path=>windowsPath(path,homedir()))
      if (kind === 'folder' && paths.length) checkWindowsFolder(paths[0],homedir())
      return paths
    }
    const prompt = JSON.stringify(prompts[kind])
    const selection = kind === 'files'
      ? '[].concat(a.chooseFile({withPrompt:' + prompt + ',multipleSelectionsAllowed:true})).map(p=>p.toString())'
      : '[a.chooseFolder({withPrompt:' + prompt + '}).toString()]'
    const script = 'const a=Application.currentApplication();a.includeStandardAdditions=true;a.activate();JSON.stringify(' + selection + ')'
    const value = await run('/usr/bin/osascript',['-l','JavaScript','-e',script],{signal})
    return JSON.parse(value)
  } catch (e) {
    signal?.throwIfAborted()
    if (e instanceof UserError) throw e
    if (isWindows && kind === 'output') throw new UserError('无法打开目录选择窗口，请检查 Windows PowerShell 是否可用。')
    if (/(-128|user canceled|用户取消)/i.test(e.message)) return []
    throw new UserError('本机选择窗口未能打开。可在“选择文件”右侧菜单中粘贴本机路径。')
  } finally { choosing = false }
}

// Accept explicit local paths only. Never execute, glob or interpolate the pasted text.
export async function* localPaths(raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw new UserError('请粘贴本机文件或文件夹的完整路径。')
  const roots = new Set()
  for (let line of raw.split(/\r?\n/)) {
    line = line.trim()
    if (!line) continue
    if ((line.startsWith('"') && line.endsWith('"')) || (line.startsWith("'") && line.endsWith("'"))) line = line.slice(1,-1)
    if (isWindows) line = windowsPath(line,homedir())
    else {
      if (line.startsWith('~/')) line = join(homedir(),line.slice(2))
      if (line.startsWith('file://')) {
        try { line = fileURLToPath(line) } catch { throw new UserError('只能使用本机文件路径。') }
      }
      if (!isAbsolute(line) || line.includes('\0')) throw new UserError('请使用以 / 或 ~/ 开头的路径，不支持网页链接。')
    }
    let path
    try {
      path = isWindows ? windowsPath(await fs.realpath(line),homedir()) :
        await fs.realpath(line).catch(()=>fs.realpath(line.replace(/\\ /g,' ')))
      const meta = await fs.stat(path)
      if (!meta.isFile() && !meta.isDirectory()) throw new Error()
      if (meta.isDirectory() && isWindows) checkWindowsFolder(path,homedir())
      else if (meta.isDirectory() && (path === resolve('/') || path === homedir() || /^\/(dev|proc|sys|System|private|Library)(\/|$)/.test(path) && !path.startsWith('/private/tmp/') && !path.startsWith('/private/var/folders/'))) {
        throw new UserError('请选择具体的媒体文件夹，避免扫描整个系统或用户目录。')
      }
      roots.add(path)
    } catch (error) {
      if (error instanceof UserError) throw error
      throw new UserError('找不到“' + basename(line).slice(0,90) + '”，请检查路径及访问权限。')
    }
  }
  for (const path of roots) {
    const meta = await fs.stat(path)
    if (meta.isDirectory()) yield* filesIn(path)
    else yield path
  }
}

export async function* filesIn(folder) {
  const dir = await fs.opendir(folder)
  for await (const file of dir) {
    if (file.name.startsWith('.')) continue
    const path = join(folder,file.name)
    if (file.isDirectory()) yield* filesIn(path)
    else if (file.isFile() && groupOf(extOf(file.name),input)) yield path
  }
}

export async function reveal(path, folder = false) {
  try {
    await fs.access(path)
    if (isMac) return await run('/usr/bin/open',folder ? [path] : ['-R',path])
    if (isWindows) return await openExplorer(path,!folder)
    return await run('xdg-open',[folder ? path : dirname(path)])
  } catch {
    throw new UserError('无法打开位置，请确认文件仍在原位且有访问权限。',404)
  }
}
