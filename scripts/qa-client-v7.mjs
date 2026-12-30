import {inspectText} from './layout-review-v7.mjs'
const extraWidths=process.argv.includes('--edges')
// Isolated visual fixtures for the bundled UI. The host bridge never leaves this page.
import {chromium} from 'playwright'
import {build} from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const heavy=process.argv.includes('--stress')
const dir=process.env.D
const base=dir+'/frontend',pin=process.env.QA_UI_DIR||dir+'/.build/resources/trading/pinned'
const gate=(await build({entryPoints:[base+'/entitlement.ts'],write:false,format:'iife',globalName:'gate',bundle:true,platform:'browser'})).outputFiles[0].text
const compiled=(await build({entryPoints:[pin+'/ui.js'],bundle:true,format:'esm',write:false,platform:'browser',define:{'process.env.NODE_ENV':'"production"'}})).outputFiles[0].text
assert.ok(!extraWidths || !heavy)
const dest='.build/v71/'+(extraWidths?'client-wide':process.env.VIEW_DEST||'client-final')
fs.mkdirSync(dest,{recursive:true})
const result=[],fail=[]
const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true})
function mock(mountTradingShell,gate){
 const stamp=Date.now(), ago=stamp-30*86400000
 window.mode='ACTIVE'
 window.bus=[]
 const state=()=>({state:window.mode,activatedAt:ago,deadline:stamp+(window.warning?2:290)*86400000,offlineUntil:stamp+28*86400000,online:true,version:'0.13.0'})
 window.__TAURI_INTERNALS__={invoke:async(name,p)=>{if(name==='authorization')return state();throw Error('unexpected host request')}}
 const view=async()=>({settings:{appearance:'system'},connections:[{id:'QA',alias:'演练账户',venue:'hyperliquid',kind:'perpetual',environment:'test',state:'connected',permission:{source:'address',withdraw:'not_applicable'},checkedAt:stamp}],
  snapshots:[{connectionId:'QA',fetchedAt:stamp,balances:[{asset:'USDC',total:'2400',net:'2400',free:'1730',used:'670',debt:'0'}],
    quoteTotals:[{currency:'USDC',amount:'2400'}],estimate:{valueUsdt:'2399.6',excluded:[],sources:[]},warnings:[],
    positions:[{market:'ETH',side:'long',markPrice:'3318',quantity:'1',entryPrice:'3300',liquidationPrice:'2760',marginMode:'isolated',leverage:'5',unrealizedPnl:'18'}],
    orders:[{market:'ETH',price:'3190',quantity:'0.2',remaining:'0.2',type:'LIMIT',side:'BUY',status:'OPEN',createdAt:stamp}]}]})
 const fields={symbol:'ETH',market:'perp',direction:'long',lower:3000,upper:3600,grids:15,amount:1200,leverage:2,lowerStop:2880}
 const preview={notional:2400,capital:1200,mark:'3318',worst:'211.70',netPct:[.3,.6]}
 const strategy={id:'grid-001',rev:1,kind:'grid',state:'运行中',fields,sources:Object.fromEntries(Object.keys(fields).map((k,i)=>[k,['用户原话','AI 建议','默认'][i%3]])),created:ago,preview,warnings:[],next:'等待价格穿过下一格',paper:{avg:3300,mark:3318,qty:1,stop:2880,realized:52,floating:18,net:66,funding:-1,fees:3,orderCount:2,levels:[{price:3290,side:1},{price:3340,side:-1}]}}
 const alert={id:'alert-001',rev:1,state:'运行中',kind:'alert',created:ago,fields:{symbol:'BTC',market:'perp',metric:'price',value:98000},observation:{price:93000},next:'价格超过 98,000 USDC 时提醒',warnings:[]}
 const items=[strategy,alert,{...strategy,state:'已结束',id:'finished',next:'用户已停止',paper:{...strategy.paper,qty:0,orderCount:0}}]
 const drafts=[{...strategy,id:'draft-qa',paper:null,state:'待确认',next:'确认后只在模拟盘运行。'},strategy]
 const events=[{n:1,id:strategy.id,stamp:stamp-3700000,msg:'模拟成交 · ETH',seen:true}]
 const paper={balance:{cash:10066,locked:1200,floating:18,available:8866},journal:{total:1,judged:0,items:[{id:'j1',symbol:'BTC',direction:'long',state:'待判定',basis:'价格上穿参考位',start:{price:'98800'},created:ago,due:stamp+86400000,next:'明天核对'}]},limits:{single:500,gross:4000,leverage:3,loss:200,count:8},events:[],fills:[{id:'f1',stamp,strategy:strategy.id,detail:{coin:'ETH',side:'买入',qty:1,price:3300,fee:3,reason:'网格'}}],curve:Array.from({length:5000},(_,n)=>({stamp:stamp-(4999-n)*1200000,total:String(Math.round(Math.sin(n/80)*15+n/78))}))}
 if(location.search==='?stress'){
  items.splice(0,items.length,...Array.from({length:30},(_,i)=>({...strategy,id:'grid-'+i,fields:{...fields,symbol:i===2?'LONG'.repeat(18):'ETH'},paper:{...strategy.paper,mark:i===2?0.00001234:3318}})))
  paper.fills=Array.from({length:500},(_,i)=>({...paper.fills[0],strategy:'grid-'+i%30,id:'f'+i,stamp:stamp-180000*i}))
 }
 const call=async({op})=>{
  window.bus.push(op)
  if(op==='pause'||op==='resume')items[0].state=op==='pause'?'已暂停':'运行中'
  if(op==='events')return {items:window.emptyQA?[]:structuredClone(items),events}
  if(op==='list')return {items:window.drafts?drafts:[]}
  if(op==='paper')return paper
  if(op==='catalog')return {}
  return {items:[]}
 }
 const portal={strategy:call,status:async()=>'ready',open:async()=>{},...(innerWidth<500?{handoff:async()=>{}}:{})}
 mountTradingShell(document.getElementById('trading-shell'),{view,refresh:view,cancel:async()=>{}},{portal,productName:'MoneyAgent',authorization:async()=>state()})
 window.showGate=()=>gate.showLicenseGate()
}
try{
for(const width of (extraWidths?[768,1920]:[1440,1180,900,390])){
 const p=await browser.newPage({viewport:{width,height:width===1440?900:760},reducedMotion:'reduce',locale:'zh-CN',serviceWorkers:'block'})
 const root='https://mock.invalid'
 let id=0
 p.on('pageerror',e=>{fail.push([width,id,e.name,e.message.slice(0,90)]);console.log('page',...fail.at(-1))})
 p.setDefaultTimeout(2300)
 await p.route('**/*',r=>{
  const u=new URL(r.request().url()),target=decodeURIComponent(u.pathname)
  if(u.origin!==root||r.request().method()!=='GET'){fail.push([width,'unexpected request']);return r.abort()}
  if(target==='/app.js')return r.fulfill({contentType:'application/javascript',body:"import {mountTradingShell} from './pinned.js';"+gate+'\n;('+mock.toString()+')(mountTradingShell,gate)'})
  if(target==='/pinned.js')return r.fulfill({contentType:'application/javascript',body:compiled})
  if(target==='/trading.css')return r.fulfill({path:pin+'/style.css'})
  if(/^\/(index.html|license.css|typography\/字体.css|typography\/files\/[\w-]+\.woff2)$/.test(target))return r.fulfill({path:base+target})
  return r.abort()
 })
 const err=(n,e)=>{fail.push([width,n,e.message.split('\n')[0].slice(0,100)]);console.log('FAIL',...fail.at(-1))}
 const nav=async name=>{await p.locator('.tc-rail [aria-label="'+name+'"]').click();await p.locator('.tc-heading h1').getByText(name,{exact:true}).waitFor()}
 const button=async text=>p.getByRole('button',{name:text,exact:true}).first().click()
 const snap=async (n,action)=>{
  id=n
  try{
   if(action)await action()
   await p.waitForTimeout(130)
   const m=await p.evaluate(async()=>{
    await document.fonts.ready
    const over=Array.from(document.querySelectorAll('.tc-screen,.tc-main,.tc-heading,.tc-rail,.ma-watch,.ma-paper,[role=dialog],dialog,body')).filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>n.className||n.tagName)
    return {over,w:document.documentElement.scrollWidth,bad:/NaN|Invalid Date|undefined/.test(document.body.innerText),title:document.querySelector('.tc-heading h1')?.textContent}
   })
   assert.ok(m.title)
   if(m.w>width+1||m.bad||m.over.length)fail.push([width,n,'layout',m])
   if(extraWidths)m.measured=await inspectText(p)
   result.push({n,width,...m})
   await p.screenshot({path:dest+'/客户端_'+String(n).padStart(2,'0')+'-'+width+'.png',animations:'disabled',timeout:8500})
  }catch(e){err(n,e)}
 }
 try{
  await p.goto(root+'/index.html'+(heavy?'?stress':''))
  await p.locator('.tc-rail').waitFor()

  if(heavy){
   await nav('策略')
   await button('交易策略')
   const rows=p.locator('.ma-watch .ma-list > div:first-child button[aria-pressed]')
   await rows.nth(29).waitFor({state:'attached'})
   assert.equal(await rows.count(),30)
   await p.locator('.v7-curve path').first().waitFor({state:'attached'})
   assert.equal(await p.locator('.v7-curve path').first().evaluate(x=>x.getAttribute('d').match(/[LM]/g)?.length),5000)
   const elapsed=await p.evaluate(async()=>{
    let maximum=0
    for(let i=0;i<10;i++){
     const action=[...document.querySelectorAll('.v7-detail button')].find(b=>b.textContent==='查看详情')
     const start=performance.now()
     action.click()
     await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
     if(!document.querySelector('.ma-expanded .ma-numbers'))throw Error('Missing details')
     maximum=Math.max(maximum,performance.now()-start)
     ;[...document.querySelectorAll('.v7-detail button')].find(b=>b.textContent==='返回策略').click()
     await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
    }
    return maximum
   })
   await button('暂停')
   await p.getByRole('button',{name:'恢复',exact:true}).waitFor({timeout:4600})
   await button('恢复')
   await p.getByRole('button',{name:'暂停',exact:true}).waitFor({timeout:4600})
   await button('停止并模拟平仓')
   await p.keyboard.press('Escape')
   assert.equal(await p.evaluate(()=>window.bus.includes('flatten')),false)
   await button('停止并模拟平仓')
   await p.locator('dialog .tc-danger').click()
   assert.equal(await p.evaluate(()=>window.bus.filter(o=>o==='flatten').length),1)
   await nav('记录')
   await button('模拟成交')
   assert.equal(await p.locator('table[aria-label="模拟成交明细"] tbody tr').count(),500)
   await nav('设置')
   await p.locator('.tc-preferences aside').getByText('限额',{exact:true}).click()
   const slide=p.locator('.ma-settings [type=range]').first()
   const val=Number(await slide.inputValue())
   await slide.press('ArrowRight')
   assert.equal(Number(await slide.inputValue()),val+1)
   await button('保存限额')
   await p.getByText('请核对限额变化').waitFor()
   assert.equal(await p.evaluate(()=>window.bus.includes('limits')),false)
   await button('确认')
   assert.equal(await p.evaluate(()=>window.bus.filter(o=>o==='limits').length),1)
   await p.evaluate(()=>{window.emptyQA=true})
   await nav('策略')
   await p.getByText('没有符合条件的策略').waitFor({timeout:4300})
   const m=await p.evaluate(()=>({width:document.documentElement.scrollWidth,bad:/NaN|Invalid Date|undefined/.test(document.body.innerText)}))
   result.push({width,elapsed,...m})
   console.log('30 strategies 500 fills 5000 PnL points; switches max ms',width,elapsed.toFixed(1))
   if(elapsed>300||m.bad||m.width>width+1)fail.push([width,'stress',elapsed,m])
   await p.close()
   continue
  }
  await snap(1)
  await snap(2,async()=>{await p.evaluate(()=>window.drafts=true);await p.locator('.ma-cards').waitFor({timeout:4500})})
  await snap(3,async()=>p.locator('.ma-tabs button').getByText('运行中 · 1',{exact:true}).click())
  await snap(4,async()=>{await nav('策略');await button('交易策略')})
  await snap(5,async()=>button('查看详情'))
  await snap(6,async()=>button('盯盘提醒'))
  await snap(7,async()=>button('已结束'))
  await snap(8,async()=>nav('记录'))
  await snap(9,async()=>button('模拟成交'))
  await snap(10,async()=>button('判断'))
  await snap(11,async()=>nav('资产'))
  await snap(12,async()=>nav('交易所'))
  await snap(13,async()=>button('连接交易所'))
  await p.keyboard.press('Escape')
  await nav('设置')
  for(const [i,s] of ['限额','通用','授权','关于'].entries())await snap(14+i,async()=>p.locator('.tc-preferences aside').getByText(s,{exact:true}).click())
  await snap(18,async()=>{await nav('策略');await button('停止并模拟平仓');await p.locator('dialog[open]').waitFor()})
  await p.keyboard.press('Escape')
  await snap(19,async()=>{await nav('资产');await button('实盘');await p.getByText('还没有可查看的资产').waitFor()})
  await snap(24,async()=>{await p.evaluate(()=>{window.warning=true;dispatchEvent(new Event('license-change'))});await p.locator('.tc-license-note').waitFor()})
  await snap(20,async()=>{await p.evaluate(()=>{window.mode='UNACTIVATED';window.showGate()});await p.locator('#license-gate').waitFor()})
  await snap(21,async()=>{await p.evaluate(()=>{window.mode='DAMAGED';dispatchEvent(new Event('license-change'))});await p.getByText(/校验失败/).first().waitFor()})
  await p.evaluate(()=>{window.mode='ACTIVE';dispatchEvent(new Event('license-change'))})
  await snap(22,async()=>{await nav('设置');await p.locator('.tc-preferences aside').getByText('授权',{exact:true}).click();if(width>640)await button('检查更新')})
  await snap(23,async()=>{await p.getByText(width>640?/体验版暂不支持软件内更新/:/请在客户端完成激活/).waitFor()})
 }catch(e){err('main',e)}
 console.log(width,result.length,fail.length)
 await p.close()
 fs.writeFileSync(dest+'/checks.json',JSON.stringify({result,fail},null,1))
}
}finally{await browser.close()}
if(heavy)fs.writeFileSync(dest+'/stress.json',JSON.stringify({result,fail}))
assert.equal(result.length,heavy?4:extraWidths?48:96)
assert.deepEqual(fail,[])
