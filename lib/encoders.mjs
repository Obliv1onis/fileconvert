// Probe a real encode. An encoder listed by FFmpeg may lack a GPU or driver.
const targets = {high:19, balanced:23, compact:28}
export function hardwareArgs(codec,driver,quality,tenBit=false) {
  const args = ['-c:v',codec+'_'+driver]
  const target = targets[quality] + (codec==='hevc' ? 2 : 0)
  switch (driver) {
    case 'videotoolbox':
      args.push('-q:v',String({high:72,balanced:57,compact:40}[quality]),'-allow_sw','0')
      if (tenBit) args.push('-profile:v','main10')
      break
    case 'nvenc':
      args.push('-preset','p4','-rc','vbr','-cq',String(target),'-b:v','0')
      break
    case 'qsv':
      args.push('-global_quality',String(target))
      break
    case 'amf':
      args.push('-rc','cqp','-qp_i',String(target),'-qp_p',String(target+2))
      break
    default: throw new Error('Unsupported video encoder')
  }
  const pixels = tenBit ? 'p010le' : driver==='videotoolbox' ? 'yuv420p' : 'nv12'
  return [...args,'-pix_fmt',pixels]
}

export async function detectEncoder(codec,drivers,probe) {
  for (const driver of drivers) {
    try {
      await probe(['-hide_banner','-nostdin','-v','error','-f','lavfi','-i','color=s=1280x720:r=24',
        '-frames:v','2',...hardwareArgs(codec,driver,'balanced'),'-f','null','-'])
      return driver
    } catch { /* Try the next GPU, then use software. */ }
  }
  return null
}
