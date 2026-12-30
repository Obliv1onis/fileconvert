// Run libvips in a separate process so a cancelled batch can release memory immediately.
import sharp from 'sharp'
import { extOf } from '../shared/formats.mjs'
import { run, isMac, ffmpeg } from './process.mjs'
import { unlink } from 'node:fs/promises'

const [, , command, source, output, raw] = process.argv
const ext = extOf(source)
const settings = raw ? JSON.parse(raw) : {}
const intermediate = output + '.decoded.png'
const needsDecode = ['heic','heif','bmp'].includes(ext)
const frame = (path,formats,codec,target) => run(ffmpeg,[
  '-nostdin','-v','error','-y','-protocol_whitelist','file','-format_whitelist',formats,
  '-i',path,'-map','0:v:0','-frames:v','1','-c:v',codec,'-update','1',target
])
sharp.cache(false)
sharp.concurrency(2)
async function work() {
  let input = source
  if (needsDecode) {
    if (isMac) await run('/usr/bin/sips',['-s','format','png',source,'--out',intermediate])
    else await frame(source,ext==='bmp' ? 'bmp_pipe' : 'mov,mp4,m4a,3gp,3g2,mj2','png',intermediate)
    input = intermediate
  }
  const read = (animated = false) => sharp(input,{animated,failOn:'error',limitInputPixels:false})
  if (command === 'probe') {
    const m = await read().metadata()
    if (!['jpeg','png','webp','heif','avif','tiff','gif'].includes(m.format)) throw new Error('Unsupported image')
    await read().autoOrient().resize(200,128,{fit:'inside',withoutEnlargement:true})
      .flatten({background:'#ffffff'}).jpeg({quality:78}).toFile(output)
    const rotated = m.orientation >= 5 && m.orientation <= 8
    process.stdout.write(JSON.stringify({width:rotated ? m.height : m.width, height:rotated ? m.width : m.height,
      pages:m.pages || 1, alpha:!!m.hasAlpha}))
    return
  }
  const quality = settings.imageQuality
  const target = settings.format
  const anim = ['gif','webp'].includes(ext) && ['gif','webp'].includes(target)
  let pipeline = read(anim)
  if (!anim) pipeline = pipeline.autoOrient()
  switch (target) {
    case 'jpg': pipeline = pipeline.flatten({background:'#ffffff'}).jpeg({quality,mozjpeg:true}); break
    case 'png': pipeline = pipeline.png({compressionLevel:7}); break
    case 'webp': pipeline = pipeline.webp({quality,effort:4}); break
    case 'avif': pipeline = pipeline.avif({quality,effort:4}); break
    case 'gif': pipeline = pipeline.gif(); break
    case 'tiff': pipeline = pipeline.tiff({compression:'lzw'}); break
    case 'heic':
    case 'bmp': {
      const png = output + '.flat.png'
      try {
        await pipeline.flatten({background:'#ffffff'}).png().toFile(png)
        if (isMac) {
          const options = target === 'heic' ? ['-s','formatOptions',String(quality)] : []
          await run('/usr/bin/sips',['-s','format',target,...options,png,'--out',output])
        } else if (target === 'bmp') await frame(png,'png_pipe','bmp',output)
        else throw new Error('Unsupported image format')
      } finally { await unlink(png).catch(() => {}) }
      return
    }
    default: throw new Error('Unsupported image format')
  }
  await pipeline.toFile(output)
}
try {
  await work()
} finally {
  if (needsDecode) await unlink(intermediate).catch(() => {})
}
