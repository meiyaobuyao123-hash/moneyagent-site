import {inspectText} from './layout-review-v7.mjs'
const extraWidths=process.argv.includes('--edges')
import {chromium} from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const here='.build/v71',actual=fs.readFileSync(here+'/current','utf8'),old=process.env.BEFORE,live=process.argv.includes('--live')
const url='https://www.ai100trading.cn/moneyagent/'
const names=['','index','purchase','success','login','recover','licenses','download','terms','privacy','refund','risk','contact','404','mail','activate','500','maintenance']
const admins=['','overview','list','detail','release','orders','audit','settings','adminlogin']
assert.ok(!extraWidths || (!live && !old))
const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true})
const results=[],fail=[],states=[],links=new Set()
const record=(key,condition,detail='')=>{if(!condition){fail.push([key,detail]);console.log('FAIL',key,detail)}states.push([key,Boolean(condition)])}
const cases=['','','purchase','purchase','download','download','recover','recover','login','refund','contact','404','index','overview','list','detail','detail','orders','orders','release','adminlogin']
const summary=()=>fs.writeFileSync(here+'/'+(live?'online':extraWidths?'wide':'site')+'.json',JSON.stringify({results,states,fail,links:[...links]},null,1))
const fixture={id:'preview',status:'active',suffix:'TEST',mail:'qa@example.invalid',model:'MacBook Pro',version:'0.13.0',order:'DEMO-01',orderId:'DEMO-01',seen:'2026-12-29 11:00',start:'2026-12-20 12:00',until:'2027-12-27 12:00',features:[],history:[{id:'DEMO-01',days:365}]}
const data={total:2,items:[fixture,{...fixture,id:'two',start:'—',model:'',until:'—'}],attention:[],stats:[2,1,1,1],daily:[{day:'12-01',n:2}],terms:[{label:'一年',n:1},{label:'3 天',n:1}],orders:[{created:'2026-12-02T12:03:04Z',id:'test-01',lic:'preview',state:'pending',amount:20000}],audit:[],releases:[{version:'0.13.0',issued:'2026-12-29T22:00:00Z',scope:'self',approved:false,installs:1}]}
try{
for(const variant of (live?['live']:old?['before','after']:['after'])){
const before=variant==='before',src=before?old:actual
const dest=here+'/'+(extraWidths?'wide':variant)
fs.mkdirSync(dest,{recursive:true})
for(const width of (extraWidths?[768,1920]:[1440,390])){
 const p=await browser.newPage({viewport:{width,height:900},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block',timezoneId:'Asia/Shanghai'})
 p.setDefaultTimeout(live?10000:2600)
 let current
 p.on('pageerror',e=>{if(!before)record(current+' script',false,e.name+' '+e.message.substring(0,80))})
 await p.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url())
  const admin=!live&&!before&&u.origin==='https://private.invalid'
  if(admin&&u.pathname==='/admin/api/dashboard')return r.fulfill({json:data})
  if(req.method()!=='GET'||(!admin&&!req.url().startsWith(url))||u.pathname.includes('/api/')){record(current+' outside',false,u.pathname.slice(0,60));return r.abort()}
  if(live)return r.continue()
  const rel=(admin?u.pathname.slice(1):u.pathname.slice('/moneyagent/'.length))||'index'
  const file=path.join(admin?'dist':src,rel+(rel.includes('.')?'':'.html'))
  if(!fs.existsSync(file))return r.fulfill({status:404,body:''})
  return r.fulfill({path:file,status:rel==='404'?404:200})
 })
 for(const admin of (live?[false]:[false,true])){
  const list=admin?admins:names
  for(let i=1;i<list.length;i++){
   const name=list[i],key=(admin?'后台':'官网')+'_'+String(i).padStart(2,'0')+'-'+width
   current=key
   const a=admin&&!before?'https://private.invalid/admin/':url+(admin?'admin/':'')
   try{
    await p.goto(a+(name==='index'?'':name)+(name==='detail'?'?id=preview':''),{waitUntil:'load',timeout:18000})
    await p.waitForTimeout(85)
    const info=await p.evaluate(async()=>{
     await document.fonts.ready
     return {name:document.body.dataset.page,text:document.body.innerText.trim().length,hidden:Boolean(document.querySelector('main')?.hidden),overflow:document.documentElement.scrollWidth-innerWidth,preview:!!document.querySelector('#preview'),links:Array.from(document.links).map(a=>a.href)}
    })
    if(extraWidths)info.measured=await inspectText(p)
    results.push({variant,key,...info,links:info.links.length})
    if(!before){
     record(key+' 页面',info.name===name&&!info.hidden&&info.text>=10&&(admin||info.preview),info.name)
     record(key+' 宽度',info.overflow<=1,info.overflow)
     if(!admin)for(const to of info.links){
      const u=new URL(to)
      record(key+' 链接范围',to.startsWith(url)&&!u.pathname.includes('/admin/')&&!u.pathname.includes('/api/'),u.pathname)
      links.add(to)
     }
    }
    if(!live)await p.screenshot({path:dest+'/'+key+'.png',animations:'disabled',fullPage:true,timeout:9500})
    if(before)continue
    const ok=(id,b)=>record(key+' #'+id,b)
    const text=sel=>p.locator(sel).first().innerText()
    if(name==='index'){
     ok(1,await p.locator('.fl5 span:visible').count()===6&&await p.locator('.ff i:visible').count()>50)
     ok(12,(await text('footer')).includes('© MoneyAgent')&&!await p.locator('footer .ph:visible').count())
    }
    if(name==='purchase'){
     ok(2,await text('[data-field=cardCode]')==='MA-****-****-****-****')
     ok(3,await text('[data-field=cardL]')==='付款后生成')
     await p.locator('[data-act=toRenew]').click()
     ok(3,await text('[data-field=cardL]')==='续费')
     await p.locator('[data-days="30"]').click();ok('30天',await p.inputValue('#dn')==='30')
     await p.locator('.day-ruler input').press('End');ok('一年',await p.inputValue('#dn')==='365')
    }
    if(['download','contact','refund'].includes(name))ok(4,await p.locator('header a').evaluateAll(es=>es.filter(x=>x.textContent.trim()==='下载').every(x=>x.pathname==='/moneyagent/download')))
    if(!live&&!before&&name==='index'){
     const primary=p.locator('.hw .bt:not(.bd2)').first(),mac=p.locator('.hw .bt.bd2').first()
     const css=async b=>b.evaluate(n=>{const s=getComputedStyle(n);return [s.backgroundColor,s.backgroundImage,s.borderRadius,s.boxShadow,s.transform].join('|')})
     record(key+' 首页购买',await css(primary)==='rgb(26, 86, 240)|none|99px|none|none')
     record(key+' 下载 Mac',await css(mac)==='rgb(29, 38, 56)|none|99px|none|none')
    }
    if(!live&&!before&&name==='purchase'){
     const plan=p.locator('[data-days="365"]')
     await plan.click()
     record(key+' 全年差价',!(await p.locator('body').innerText()).includes('再加 0 元'))
     record(key+' 180 天',await p.locator('[data-days="180"] b').evaluate(e=>{const r=document.createRange();r.selectNodeContents(e);return r.getClientRects().length===1}))
    }
    if(name==='download')ok(5,await p.getByText('暂未开放下载',{exact:true}).first().isVisible())
    if(['login','recover'].includes(name))ok(8,await p.locator('input').evaluateAll(es=>es.every(e=>!e.value)))
    if(name==='recover'){
     for(const [id,pay,num] of [['ali','支付宝账单','订单号'],['wx','微信支付账单','交易单号']]){
      await p.locator('[data-act='+id+']').click()
      ok(6,(await text('[data-field=bill]'))===pay&&await text('[data-field=field]')===num&&(await text('figcaption')).length>10)
      ok(7,(await text('[data-field=where]')).includes(num))
     }
    }
    if(name==='refund')ok(9,await text('#estimate')==='167')
    if(i>=8&&i<=11&&!admin)ok(9,(await text('main')).includes('草稿，待律师审核')&&await p.locator('main section[id]').count()>=4)
    if(name==='contact')ok(10,!await p.locator('.contact-form,.contact-info').count()&&await p.locator('main a').count()===4)
    if(name==='overview')ok(13,await p.locator('.vl').count()===4&&(await p.locator('.vl').allTextContents()).every(s=>!/0\.12/.test(s)))
    if(name==='list')ok(14,await p.locator('table').evaluate(table=>getComputedStyle(table).display==='table'&&Array.from(table.rows[0].cells).every((th,i)=>Math.abs(th.getBoundingClientRect().left-table.rows[1].cells[i].getBoundingClientRect().left)<=1))&&await p.locator('tbody tr:first-child td').count()===7&&(await text('tbody')).includes('未开始')&&!/NaN/.test(await text('tbody'))&&(await text('tbody tr:first-child td:nth-child(5)'))===fixture.model)
    if(name==='detail'){
     const okRows=await p.locator('.dg>section .ac2').evaluateAll(rows=>rows.map(r=>[r.querySelector('b')?.innerText,r.querySelector('button')?.innerText]))
     ok(15,okRows.length===5&&okRows.every(([a,b])=>a===b))
     ok(16,await p.locator('.l2').first().evaluate(n=>getComputedStyle(n).whiteSpace==='nowrap'&&n.scrollWidth<=n.clientWidth+1))
     for(const action of ['重新发送授权码','修改邮箱','更换授权码']){
      await p.locator('.ac2 button').getByText(action,{exact:true}).count()
      await p.getByRole('button',{name:action,exact:true}).click();ok(15,await text('dialog h2')===action);await p.keyboard.press('Escape')
     }
     await p.getByRole('button',{name:'退款并停用',exact:true}).click()
     await p.waitForURL('**/orders?lic=preview');ok(15,true)
    }
    if(name==='orders'||name==='audit')ok(17,(await p.locator('.sb a.on').getAttribute('href'))==='/admin/'+name)
    if(name==='orders')ok(18,await p.locator('table th').count()===6&&!/·/.test(await text('tbody')))
    if(name==='release')ok(19,(await p.locator('.g2 .pill').evaluate(n=>getComputedStyle(n).color))==='rgb(122, 78, 0)'&&await text('tbody td:nth-child(4)')==='2026-12-30')
   }catch(e){record(key,false,e.message.slice(0,115))}
   summary()
  }
 }
 if(!before){
 for(const to of links){
  try{
   const r=await p.goto(to,{waitUntil:'domcontentloaded'})
   const hash=new URL(to).hash
   record(width+' link',(!r||r.ok())&&(!hash||hash==='#renew'||await p.evaluate(id=>!!document.getElementById(id),hash.slice(1))),to.slice(url.length))
  }catch(e){record(width+' link',false,to.slice(url.length))}
 }
 }
 await p.close()
 console.log(variant,width,results.length,'pages',links.size,'links',fail.length,'issues')
}
}
}finally{summary();await browser.close()}
assert.equal(fail.length,0)
