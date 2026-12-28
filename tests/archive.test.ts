import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync as read,existsSync} from 'node:fs'
test('V1.2 清单与原文',()=>{
 const lines=read('docs/specs/manifest.sha256','utf8').trim().split('\n')
 assert.equal(lines.length,46)
 assert.equal(lines.filter(x=>x.endsWith('.html')).length,16)
 assert.equal(lines.filter(x=>x.endsWith('.png')).length,26)
 for(const line of lines){
  const [hash,f]=line.split('  ')
  if(!existsSync('design') && f.startsWith('design/')) continue
  assert.equal(createHash('sha256').update(read(f)).digest('hex'),hash,f)
 }
})
test('首页风险说明及 V3.2',{skip:!existsSync('design')},()=>{
 assert.match(read('design/说明.md','utf8'),/V3.2/)
 const page=read('design/页面/官网_01_首页.html','utf8').replace(/<[^>]+>/g,'').replaceAll(/\s/g,'')
 for(const phrase of ['演示画面，数字仅为示例','不代表实际收益','对话和数字均为示例']) assert.ok(page.includes(phrase),phrase)
})
