import { spawn } from 'node:child_process'
import { win32 } from 'node:path'
import { fileURLToPath } from 'node:url'
import { run, UserError } from './process.mjs'

const system = process.env.SystemRoot || 'C:\\Windows'
export const powershell = win32.join(system,'System32','WindowsPowerShell','v1.0','powershell.exe')

// The program is fixed. Localized text travels in the environment and selected
// paths travel back as a UTF-8 JSON array, never as PowerShell source code.
export const pickerScript = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$owner = [System.Windows.Forms.Form]::new()
$owner.ShowInTaskbar = $false
$owner.TopMost = $true
$owner.Opacity = 0
$owner.StartPosition = 'CenterScreen'
$files = $env:FILECONVERT_PICKER -eq 'files'
if ($files) {
  $dialog = [System.Windows.Forms.OpenFileDialog]::new()
  $dialog.Title = $env:FILECONVERT_PROMPT
  $dialog.Multiselect = $true
  $dialog.CheckFileExists = $true
  $dialog.RestoreDirectory = $true
} else {
  $dialog = [System.Windows.Forms.FolderBrowserDialog]::new()
  $dialog.Description = $env:FILECONVERT_PROMPT
  $dialog.ShowNewFolderButton = $env:FILECONVERT_PICKER -eq 'output'
}
try {
  $owner.Show()
  $owner.Activate()
  $selection = @()
  if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
    if ($files) { $selection = @($dialog.FileNames) }
    else { $selection = @($dialog.SelectedPath) }
  }
  [Console]::Write((ConvertTo-Json -InputObject $selection -Compress))
} finally {
  $dialog.Dispose()
  $owner.Dispose()
}
`

export async function windowsPicker(kind, prompt, signal) {
  const result = await run(powershell,['-NoLogo','-NoProfile','-NonInteractive','-STA','-Command',pickerScript],{
    signal,env:{...process.env,FILECONVERT_PICKER:kind,FILECONVERT_PROMPT:prompt}
  })
  return JSON.parse(result)
}

// Explorer can exit with a nonzero status after handing off to an open window.
// Wait for the shell process to start, never for the user to close that window.
export function openExplorer(path, select = false) {
  return new Promise((resolve,reject)=>{
    const child = spawn(win32.join(system,'explorer.exe'),select ? ['/select,',path] : [path],{stdio:'ignore'})
    child.once('error',reject)
    child.once('spawn',()=>{ child.unref(); resolve() })
  })
}

const deviceName = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i
export function windowsStem(stem) {
  const name = stem.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[ .]+$/,'') || 'converted'
  return deviceName.test(name) ? '_' + name : name
}

export function windowsPath(line,home) {
  const invalid = () => new UserError('请输入带盘符的本机完整路径，例如 D:\\Videos\\movie.mkv。')
  if (/^file:\/\//i.test(line)) {
    try { line = fileURLToPath(line,{windows:true}) }
    catch { throw invalid() }
  } else if (/^(~|%USERPROFILE%)[\\/]/i.test(line)) {
    line = win32.join(home,line.replace(/^(~|%USERPROFILE%)[\\/]/i,''))
  }
  // Require a drive letter. Reject URLs, network shares, NT device paths,
  // drive-relative paths, alternate data streams and reserved device names.
  if (!/^[a-z]:[\\/]/i.test(line) || /[<>:"|?*\x00-\x1f]/.test(line.slice(2)) ||
      line.slice(3).split(/[\\/]/).some(part=>deviceName.test(part))) throw invalid()
  return win32.normalize(line)
}

export function checkWindowsFolder(path,home,env = process.env) {
  const canonical = value => win32.resolve(value).replace(/[\\]+$/,'').toLowerCase()
  const target = canonical(path)
  const protectedFolders = [win32.parse(path).root,home,win32.dirname(home),env.SystemRoot,env.ProgramFiles,env['ProgramFiles(x86)'],env.ProgramData]
  if (protectedFolders.some(p=>p && canonical(p) === target)) {
    throw new UserError('请选择具体的媒体文件夹，避免扫描整个系统或用户目录。')
  }
}
