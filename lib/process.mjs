import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { detectEncoder } from './encoders.mjs'

export const isMac = process.platform === 'darwin'
export const isWindows = process.platform === 'win32'

export class UserError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
export function executable(name) {
  const override = process.env[name.toUpperCase()]
  if (override) return override
  if (isWindows) {
    const portable = fileURLToPath(new URL('../bin/' + name + '.exe',import.meta.url))
    return existsSync(portable) ? portable : name + '.exe'
  }
  return ['/opt/homebrew/bin','/usr/local/bin','/usr/bin'].map(dir => join(dir,name)).find(existsSync) || name
}
export const ffmpeg = executable('ffmpeg')
export const ffprobe = executable('ffprobe')

export function run(bin, args, {signal, onData, timeout, env, max = 16 * 1024 * 1024} = {}) {
  signal?.throwIfAborted()
  return new Promise((resolve,reject) => {
    const child = spawn(bin, args, {stdio:['ignore','pipe','pipe'], windowsHide:true,env})
    let stdout = '', stderr = '', error, force
    const stop = () => {
      if (child.exitCode != null || child.signalCode != null || force) return
      child.kill('SIGTERM')
      force = setTimeout(() => child.kill('SIGKILL'), 1800)
      force.unref()
    }
    const timer = timeout ? setTimeout(() => {
      error = new UserError('读取时间过长，请检查文件是否完整，或确认存储设备已连接。')
      stop()
    }, timeout) : null
    signal?.addEventListener('abort', stop, {once:true})
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => {
      if (onData) return onData(chunk)
      if (stdout.length + chunk.length > max) {
        error = new UserError('媒体信息过多，请检查文件。')
        stop()
      } else stdout += chunk
    })
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-6000) })
    child.on('error', e => { error = e })
    child.on('close', code => {
      clearTimeout(timer)
      clearTimeout(force)
      signal?.removeEventListener('abort', stop)
      if (signal?.aborted) reject(signal.reason)
      else if (error) reject(error)
      else if (code !== 0) reject(Object.assign(new Error(stderr.trim() || '进程退出 ' + code), {detail:stderr, exitCode:code}))
      else resolve(stdout.trim())
    })
  })
}

export async function capabilities() {
  let version
  try {
    const [info] = await Promise.all([ffmpeg,ffprobe].map(bin => run(bin,['-version'],{timeout:5000})))
    version = info.split(/\s+/)[2]
  } catch {
    throw new UserError('未找到可用的 FFmpeg 和 ffprobe。请安装 FFmpeg 后重新启动。')
  }
  const drivers = isMac ? ['videotoolbox'] : isWindows ? ['nvenc','amf','qsv'] : []
  const available = codec => detectEncoder(codec,drivers,args=>run(ffmpeg,args,{timeout:6500}))
  const [h264, hevc] = await Promise.all([available('h264'),available('hevc')])
  return {version, mac:isMac, windows:isWindows, picker:isMac || isWindows, h264, hevc}
}

export function explainError(e, stage = 'convert') {
  if (e instanceof UserError) return e.message
  const msg = [e.code,e.detail,e.message].join(' ')
  if (/ENOSPC|No space left on device|Disk quota exceeded/i.test(msg)) return '磁盘空间不足，请清理空间或更换输出文件夹后重试。'
  if (/EACCES|EPERM|EROFS|Operation not permitted|Permission denied|Read-only file system/i.test(msg)) return '没有文件读写权限，请检查本机权限或更换输出文件夹。'
  if (/ENOENT|No such file or directory/i.test(msg)) return '找不到源文件、存储设备或转换工具，请确认文件仍在原位。'
  if (/not currently supported in container|could not find tag|codec .*not supported|incompatible with output codec/i.test(msg)) return '原始编码与输出容器不兼容，请将转换模式设为 H.264 或更换目标格式。'
  if (stage === 'probe' || /invalid data found|moov atom not found|unsupported image|file format error/i.test(msg)) return '无法读取此文件，请检查格式、文件完整性或加密保护。'
  if (/cannot allocate memory|out of memory/i.test(msg)) return '可用内存不足，请降低并发数后重试。'
  return '转换失败，请检查文件或尝试其他格式和编码。'
}
