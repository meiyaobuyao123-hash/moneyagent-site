import {test} from 'node:test'
import a from 'node:assert/strict'
import {Grid,path,remaining,timeLeft} from '../src/web/grid.ts'
import {execFileSync} from 'node:child_process'
import {readFileSync,readdirSync} from 'node:fs'
test('静态输出没有预览代码或内联脚本，正式构建拦截占位',()=>{
 execFileSync(process.execPath,['scripts/build.ts'])
 for(const f of readdirSync('dist').filter(f=>f.endsWith('.html')||f.endsWith('.js'))){
  const text=readFileSync('dist/'+f,'utf8')
  if(f.endsWith('html'))a.doesNotMatch(text,/<script(?![^>]*src=)|data-ph|on(?:click|input)=|https?:\/\//)
  a.doesNotMatch(text,/support\.js|x-dc|sc-if|sc-for|\{\{|查看过期状态/)
 }
 a.throws(()=>execFileSync(process.execPath,['scripts/build.ts','--production'],{stdio:'pipe'}),/禁止正式构建/)
})
test('每次拖动独立盯市与止损，合计恒等',()=>{
 for(const end of [40000,52000]){
  const g=new Grid();let fee=0,qty=0,cash=0
  a.equal(g.slots[10],'');a.equal(g.slots.length,21)
  for(let i=0;i<=6000;i++){
   const to=i===6000?end:i%13===0?42000+(i*731)%8000:path(i/10),p=g.p
   const side=to<p?1:-1
   for(const j of g.move(to)){const price=42000+j*400;cash-=price*side/460;qty+=side/460;fee+=price/460*.00015}
   if(g.dead){cash+=qty*g.p;fee+=Math.abs(qty)*g.p*.00045;qty=0}
   const x=g.snapshot()
   a.equal(x.total,x.profit+x.floating-x.fee)
   a.ok(Math.abs(x.total-(cash+qty*g.p-fee))<1e-7)
  }
  a.ok(g.dead);a.equal(g.slots.join(''),'');a.deepEqual(g.move(45000),[])
 }
})
test('一年更新刻度和每半分钟倒计时',()=>{
 a.equal(remaining('',0,30),null)
 a.equal(remaining('2028-02-29',Date.parse('2028-02-28T16:00:00Z'),40)?.days,1)
 for(let s=0;s<=900;s++){
  const {marks}=timeLeft(900000,s*1000)
  a.equal(marks.filter(k=>k==='b').length,30-Math.floor(s/30));a.equal(marks.filter(k=>k==='n').length,1)
 }
})
