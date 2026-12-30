// Run libvips in a separate process so a cancelled batch can release memory immediately.
import sharp from 'sharp'
import { extOf } from '../shared/formats.mjs'
import { run, isMac } from './process.mjs'
import { unlink } from 'node:fs/promises'

const [, , command, source, output, raw] = process.argv
const ext = extOf(source)
const settings = raw ? JSON.parse(raw) : {}
const intermediate = output + '.decoded.png'
const useSystem = ['heic','heif','bmp'].includes(ext) && isMac
sharp.cache(false)
sharp.concurrency(2)
async function work() {
  let input = source
  if (useSystem) {
    await run('/usr/bin/sips',['-s','format','png',source,'--out',intermediate])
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
        const options = target === 'heic' ? ['-s','formatOptions',String(quality)] : []
        await run('/usr/bin/sips',['-s','format',target,...options,png,'--out',output])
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
  if (useSystem) await unlink(intermediate).catch(() => {})
}
