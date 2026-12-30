import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { groupOf, input } from '../shared/formats.mjs'

const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}'
const workName = new RegExp('^work-([1-9][0-9]*)-' + uuid + '$')
const tempName = new RegExp('^' + uuid + '\\.([a-z0-9]+)(?:\\.decoded\\.png)?$')

function abandoned(pid) {
  try { process.kill(pid,0) } catch (error) { return error.code === 'ESRCH' }
  return false
}

// Accept only engine-generated files in private work directories. Do not use
// source paths, output paths, browser input or history entries as deletion targets.
export async function sweepCache(base,current,protectedPaths) {
  const result = {files:0,bytes:0,failed:0}
  const failed = error => { if (error.code !== 'ENOENT') result.failed++ }
  const dirs = await fs.readdir(base,{withFileTypes:true})
  for (const dir of dirs) {
    const match = workName.exec(dir.name)
    if (!match || !dir.isDirectory()) continue
    const folder = join(base,dir.name)
    if (folder !== current && !abandoned(Number(match[1]))) continue
    let entries
    try { entries = await fs.readdir(folder,{withFileTypes:true}) }
    catch (error) { failed(error);continue }
    // Take the live set after listing the directory so even a just-started
    // upload or conversion is protected. New files use unique random names.
    const keep = protectedPaths?.()
    for (const file of entries) {
      const m = tempName.exec(file.name)
      if (!m || !file.isFile() || !groupOf(m[1],input)) continue
      const path = join(folder,file.name)
      if (keep?.has(path)) continue
      try {
        const stat = await fs.lstat(path)
        if (!stat.isFile()) continue
        await fs.unlink(path)
        result.files++
        if (stat.nlink === 1) result.bytes += stat.size
      } catch (error) { failed(error) }
    }
    if (folder !== current) {
      try { await fs.rmdir(folder) }
      catch (error) { if (error.code !== 'ENOTEMPTY') failed(error) }
    }
  }
  return result
}
