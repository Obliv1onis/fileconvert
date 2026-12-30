import test from 'node:test'
import assert from 'node:assert/strict'
import { english, translate, engineMessage, strategyText } from '../shared/messages.mjs'
import { output, modes, labels, qualityLabels, configFor, describe, formatsFor } from '../shared/formats.mjs'

const en = (source,values) => translate('en',source,values)
const zh = (source,values) => translate('zh',source,values)
const han = /\p{Script=Han}/u

test('English messages preserve placeholders and only drop the count in singular forms',()=>{
  const keys = text => [...text.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort()
  for (const [source,translation] of Object.entries(english)) {
    const expected = keys(source)
    for (const [i,text] of [translation].flat().entries()) {
      assert.doesNotMatch(text,han,source)
      assert.deepEqual(keys(text),Array.isArray(translation) && i===0 ? expected.filter(k=>k!=='count') : expected,source)
    }
  }
  assert.equal(en('共 {count} 个文件',{count:0}),'0 files')
  assert.equal(en('共 {count} 个文件',{count:1}),'1 file')
  assert.equal(en('共 {count} 个文件',{count:3}),'3 files')
  assert.equal(zh('共 {count} 个文件',{count:3}),'共 3 个文件')
})

test('file names stay intact in errors and prompts, including brackets and dollar signs',()=>{
  const name = '片段 {name} “$&”.mkv'
  const error = '找不到“' + name + '”，请检查路径及访问权限。'
  assert.equal(engineMessage(zh,error),error)
  assert.equal(engineMessage(en,error),'Could not find “' + name + '”. Check the path and file permissions.')
  assert.equal(en('打开 {path}',{path:name}),'Open ' + name)
  assert.equal(engineMessage(en,'Unknown external error'),'Unknown external error')
})

test('the format list, encoder settings and conversion strategies are localized',()=>{
  for (const group of [labels,modes,qualityLabels,...Object.values(output)]) {
    for (const label of Object.values(group)) assert.doesNotMatch(en(label),han)
  }
  for (const media of [
    {type:'video',sourceFormat:'mkv',video:{codec:'h264'},audios:[{index:1,channels:6,codec:'ac3'}]},
    {type:'video',sourceFormat:'mp4',video:{codec:'hevc'},audios:[]},
    {type:'audio',sourceFormat:'flac',audios:[{index:0,channels:2,codec:'flac'}]},
    {type:'image',sourceFormat:'png',audios:[]}
  ]) {
    for (const format of formatsFor(media)) {
      const source = describe(media,configFor(media,format))
      assert.doesNotMatch(strategyText(en,source),han,format)
      assert.equal(strategyText(zh,source),source)
    }
  }
})

test('queued progress and surround audio descriptions can be translated after arrival',()=>{
  assert.equal(strategyText(en,'AAC 立体声 + 5.1'),'AAC stereo + 5.1')
  assert.equal(strategyText(en,'AAC 立体声 + 4 声道'),'AAC stereo + 4 channels')
  assert.equal(strategyText(en,'H.264 · 均衡 · 硬件加速'),'H.264 · Balanced · Hardware acceleration')
  assert.equal(strategyText(en,'提取音频 · 320 kbps'),'Extract audio · 320 kbps')
  assert.equal(strategyText(en,'质量 95%'),'Quality 95%')
  assert.equal(strategyText(zh,'H.264 · 均衡 · 硬件加速'),'H.264 · 均衡 · 硬件加速')
})
