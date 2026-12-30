import test from 'node:test'
import assert from 'node:assert/strict'
import { checkWindowsFolder, windowsPath, windowsStem, powershell, pickerScript } from '../lib/windows.mjs'
import { isWindows, run } from '../lib/process.mjs'
import { detectEncoder } from '../lib/encoders.mjs'
import { plan } from '../lib/media.mjs'
import { configFor } from '../shared/formats.mjs'
import { translate } from '../shared/messages.mjs'

const home = 'C:\\Users\\Test User'
test('Windows accepts local drive paths, home paths, spaces, CJK text and file URLs',()=>{
  const file = 'D:\\旅行 2026\\A & B (100%)!.mkv'
  assert.equal(windowsPath(file,home),file)
  assert.equal(windowsPath('D:/旅行 2026/A & B (100%)!.mkv',home),file)
  assert.equal(windowsPath('file:///D:/旅行%202026/A%20%26%20B%20(100%25)!.mkv',home),file)
  assert.equal(windowsPath('~\\Videos\\clip.mkv',home),home+'\\Videos\\clip.mkv')
  assert.equal(windowsPath('%USERPROFILE%/Videos/clip.mkv',home),home+'\\Videos\\clip.mkv')
})

test('Windows paths require a drive letter and cannot be shares, devices or alternate streams',()=>{
  for (const path of ['http://example.org/video.mp4','C:relative.mp4','\\video.mp4','/video.mp4','file://host/share/movie.mkv',
    '\\\\host\\share\\file.mp4','\\\\?\\C:\\a.mkv','\\\\.\\COM1','C:\\a.mp4:secret.mkv','D:\\LPT1.mp3',
    'D:\\dir\\aux.mp4','D:\\con\\movie.mkv','C:\\a\0b.mkv','C:\\media\\*.wav']) {
    assert.throws(()=>windowsPath(path,home),e=>translate('en',e.message).includes('drive letter'),path)
  }
  for (const dir of ['D:\\','C:\\Users','c:\\users\\TEST USER\\','C:\\WINDOWS']) {
    assert.throws(()=>checkWindowsFolder(dir,home,{SystemRoot:'C:\\Windows'}),/媒体文件夹/)
  }
  assert.doesNotThrow(()=>checkWindowsFolder('D:\\My Videos',home))
  assert.doesNotThrow(()=>checkWindowsFolder(home+'\\Videos',home))
})

test('Windows output names avoid reserved devices without changing ordinary names',()=>{
  assert.equal(windowsStem('录像 & 100% (1)'),'录像 & 100% (1)')
  assert.equal(windowsStem('con'),'_con')
  assert.equal(windowsStem('COM2.take'),'_COM2.take')
  assert.equal(windowsStem('A: B?*.'),'A_ B__')
})

test('each Windows video encoder must pass a real probe and is only used when re-encoding',async()=>{
  const media = {type:'video',video:{index:0,codec:'h264',pix:'yuv420p10le'},width:1920,height:1080,audios:[],subs:[]}
  for (const driver of ['nvenc','qsv','amf']) {
    for (const mode of ['h264','hevc']) {
      const expected = mode+'_'+driver
      const checks = []
      const result = await detectEncoder(mode,['nvenc','amf','qsv'],async args=>{
        const name=args[args.indexOf('-c:v')+1]
        checks.push(name)
        if (name!==expected) throw Error('device unavailable')
      })
      assert.equal(result,driver)
      assert.equal(checks.at(-1),expected)
      const build=(mode,enabled)=>plan('in.mkv','out.mp4',media,configFor(media,'mp4',{mode}),{[mode]:driver},enabled)
      const hw=build(mode,true)
      assert.equal(hw.hardware,true)
      assert(hw.args.includes(expected))
      assert(hw.args.includes(mode==='hevc' ? 'p010le' : 'nv12'))
      assert.equal(hw.args.filter(x=>x==='-pix_fmt').length,1)
      assert.equal(build(mode,false).hardware,false)
      assert(build('auto',true).args.includes('copy'))
    }
  }
  assert.equal(await detectEncoder('h264',['nvenc','qsv','amf'],async()=>{throw Error('no GPU')}),null)
})

if (isWindows) test('Windows Forms picker builds both controls and returns UTF-8 JSON on selection or cancel',async()=>{
  // Exercise the real Windows PowerShell host and dialog objects without
  // showing windows or requiring a human to click through the test suite.
  const path = "D:\\测试 & 100%\\Sam's folder"
  for (const kind of ['files','folder','output','cancel']) {
    const action = kind==='cancel' ? 'Cancel' : 'OK'
    const script = pickerScript
      .replace('$owner.Show()',kind==='files' ? '$dialog.FileName=$env:TEST_SELECTION' : '$dialog.SelectedPath=$env:TEST_SELECTION')
      .replace('$owner.Activate()','')
      .replace('$dialog.ShowDialog($owner)','[System.Windows.Forms.DialogResult]::'+action)
    const value = await run(powershell,['-NoLogo','-NoProfile','-NonInteractive','-STA','-Command',script],{
      env:{...process.env,FILECONVERT_PICKER:kind,FILECONVERT_PROMPT:'选择文件',TEST_SELECTION:path},timeout:20000
    })
    assert.deepEqual(JSON.parse(value),kind==='cancel'?[]:[path])
  }
})
