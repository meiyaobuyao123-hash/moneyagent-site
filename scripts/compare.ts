import {mailPage} from '../src/render.ts'
import {chromium} from 'playwright'
import {PNG} from 'pngjs'
import pixelmatch from 'pixelmatch'
import {readFileSync as read,writeFileSync as save,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readdirSync} from 'node:fs'
import {priceFor} from '../src/terms.ts'
const design=resolve('docs/specs/MoneyAgent购买授权与升级_开工包_V1.1_20261230/设计稿/MoneyAgent官网和购买流程设计稿_V6.0_20261230/页面')
const out=resolve('.build/comparison-v6')
mkdirSync(out,{recursive:true})
const {build}=await import('esbuild')
const gate=(await build({entryPoints:[process.env.D+'/frontend/entitlement.ts'],bundle:true,write:false,format:'iife',globalName:'gate',platform:'browser'})).outputFiles[0].text
const browser=await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true})
const rows=[]
let failed=false
try{
const keys=['overview','list','detail','release','index','purchase','success','login','recover','licenses','download','mail','gate']
const files=readdirSync(design).filter(x=>x.endsWith('.html')).sort()
for(const f of files){
 if(process.argv.includes('--activation-only')&&!f.startsWith('客户端'))continue
 const admin=f.startsWith('后台'),client=f.startsWith('客户端')
 const n=Number(f.split('_')[1])-1
 if(client&&n>0)continue
 const key=keys[(admin?0:client?12:4)+n],width=key==='mail'||client?960:1440
 const area=admin?'admin/':''
 for(const w of (client?[width,1440,768,1920]:key==='mail'?[960,768,1920]:[width,390,768,1920])){
 const pics:PNG[]=[]

 const checks=[]
 for(const target of [true,false]){
  const page=await browser.newPage({viewport:{width:w,height:client&&w===960?680:980},reducedMotion:'reduce',timezoneId:'Asia/Shanghai',locale:'zh-CN'})
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.name))
  await page.clock.setFixedTime(new Date('2027-03-20T12:00:00+08:00'))
  await page.route('**/*',async r=>{
   const u=new URL(r.request().url())
   if(target&&u.protocol==='file:'&&decodeURIComponent(u.pathname).startsWith(resolve(design,'..')+'/'))return r.continue()
   if(client&&u.origin==='https://review.invalid'){
    const d=process.env.D
    if(u.pathname==='/gate.html')return r.fulfill({path:d+'/frontend/index.html'})
    if(/^\/typography\/(latin|hans)\.woff2$/.test(u.pathname))return r.fulfill({path:d+'/frontend'+u.pathname})
    if(u.pathname==='/license.css')return r.fulfill({path:d+'/frontend/license.css'})
    if(u.pathname==='/app.js')return r.fulfill({contentType:'application/javascript',body:gate+';window.__TAURI_INTERNALS__={invoke:async()=>({state:"UNACTIVATED"})};gate.showLicenseGate()'})
    return r.fulfill({body:''})
   }
   if(u.origin==='https://review.invalid'&&/^\/fonts\/[a-z0-9.-]+\.woff2$/.test(u.pathname))return r.fulfill({path:'dist'+u.pathname})

   if(u.origin!=='https://review.invalid'){errors.push('external');return r.abort()}
   if(u.pathname.includes('/api/')){
    const key=u.pathname.split('/').pop()!
    const sample={amount:20000,days:365,deadline:'2028-01-08',history:[],features:[],mail:'n***'+'@example.com',code:'MA-••••-••••-••••-C5R8',until:'2028-01-08',id:'下单后生成',state:'issued',model:'MacBook Pro',start:'2027-01-08',status:'active',order:'2027-01-08，价格待定',left:3,seen:'今天 09:12，正常',version:'1.1.0',suffix:'C5R8'}
    const six=['C5R8','8TWK','3HQX','P9ZD','R4JV','6NDE'].map((suffix,i)=>({...sample,suffix,mail:[1,3,5].includes(i)?'—':'nlwchz'[i]+'***@example.com',history:[{days:[365,3,365,30,365,7][i]}],model:['MacBook Pro',null,'MacBook Air','Mac mini','iMac','Mac Studio'][i],status:i===4?'refunded':'active',seen:['2027-03-20T09:12:00+08:00',null,'2027-03-19T22:40:00+08:00','2027-02-22',null,'2027-03-20T07:55:00+08:00'][i],until:i===4?null:new Date(Date.UTC(2027,2,19+[294,366,328,305,0,317][i])).toISOString().slice(0,10)}))
    const daily=[1,2,1,3,2,0,1,2,3,2,1,4,2,3,1,2,2,0,1,3,4,2,1,2,3,3,2,1,4,6].map((n,i)=>({day:i?'':'02-19',n}))
    const data:any={receipt:sample,licenses:{items:[{...sample,suffix:'C5R8',start:'2027-01-08 10:09',until:'2028-01-08 10:09',history:[{days:365,amount:20000,state:'issued',paid:'2027-01-08T00:01:00Z'}]},{...sample,suffix:'8TWK',model:'Mac mini',start:'2027-02-08 14:20',until:'2027-02-11 14:20',history:[{days:3,amount:1800,state:'issued'}]}],mail:sample.mail},init:{mock:true,plans:['short','year','custom'],price:20000},dashboard:{total:137,items:six,stats:[6,128,9,97],terms:[{label:"一年",n:38},{label:"自定义",n:9},{label:"7 天",n:6},{label:"3 天",n:11}],versions:[{version:'1.1.0',n:86},{version:'1.0.0',n:42}],history:[],attention:[{why:'1 笔付款未匹配到订单',info:'到账金额 200 元，今天 08:31',label:'处理'},{why:'1 个授权码在多台设备尝试激活',info:'尾号 3HQX，近 7 天有 4 台设备尝试激活，均已拒绝'},{why:'数据库备份正常',info:'今天 03:00 完成。每周会在测试库自动恢复一次，检查备份是否可用'}],orders:[],audit:['核对正常','激活，MacBook Pro','付款成功，自动发码'].map((action,i)=>({ref:sample.id,action,at:['今天 09:12','01-08 10:09','01-08 10:02'][i],who:i===1?'用户':'系统'})),releases:['1.2.0','1.1.0','1.0.1','1.0.0'].map((version,i)=>({version,approved:true,scope:['draft','all','withdrawn','all'][i],issued:[null,'2027-03-02','2027-02-03','2027-01-08'][i],installs:[0,86,0,42][i]+' 台',feedback:i===2?'启动失败，已撤回':'正常'})),delivery:[],daily}}
    if(key==='quote')return r.fulfill({json:{amount:priceFor(r.request().postDataJSON().days)}});return r.fulfill({json:data[key]||{}})
   }
   if(!/^\/(admin\/)?[a-z0-9-]+\.(html|css|js)$/.test(u.pathname))return r.fulfill({status:404,body:''})
   if(u.pathname==='/mail.html')return r.fulfill({contentType:'text/html; charset=utf-8',body:mailPage('https://review.invalid',{code:'MA-••••-••••-••••-C5R8',until:'2028-01-08',start:'2027-01-08',order:'下单后生成',price:'价格待定'})})
   return r.fulfill({path:'dist'+u.pathname})
  })
  await page.goto(target?pathToFileURL(resolve(design,f)).href:'https://review.invalid/'+area+key+'.html'+(key==='detail'?'?id='+encodeURIComponent('下单后生成') :''))
  if(client&&!target){await page.locator('#code').fill('7K4Q9XWD2M');await page.locator('#code').blur()}
  await page.waitForTimeout(110);await page.evaluate(()=>document.fonts.ready)
  if(errors.length){console.log('browser errors',key,errors.slice(0,3));failed=true}
  const m=await page.evaluate(()=>({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,over:[...document.querySelectorAll('p,h1,h2,h3,h4,button,dd,dt')].filter(x=>x.clientWidth>0&&x.scrollWidth-x.clientWidth>2).length}))
  checks.push(m)
  if(!target&&(m.width>w||m.over))failed=true
  if(w===width||w===390||(client&&w===1440))pics.push(PNG.sync.read(await page.screenshot({fullPage:true,animations:'disabled'})))
  if(target&&(w===width||w===390||(client&&w===1440))){
   // Export a masked design capture even when the reference contains full illustrative codes.
   await page.evaluate(()=>{const tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while(n=tw.nextNode())if(!['SCRIPT','STYLE'].includes(n.parentElement?.tagName??''))n.nodeValue=n.nodeValue!.replace(/MA-(?:[A-Z0-9]{4}-){3}[A-Z0-9]{4}/g,'MA-••••-••••-••••-TEST').replace(/[a-z0-9._+-]+@[a-z0-9.-]+/ig,'***')})
   save(out+'/'+key+'-'+w+'-design.png',await page.screenshot({fullPage:true,animations:'disabled'}))
  }
  await page.close()
 }
 const row:any={key,w,reference:checks[0],actual:checks[1]}
 if(pics.length){
  const width=Math.max(...pics.map(p=>p.width)),height=Math.max(...pics.map(p=>p.height))
  const frame=()=>{const x=new PNG({width,height});x.data.fill(255);return x}
  const [left,right]=pics.map(p=>{const x=frame();PNG.bitblt(p,x,0,0,p.width,p.height,0,0);return x})
  const diff=frame(),overlay=frame()
  const count=pixelmatch(left.data,right.data,diff.data,width,height,{threshold:.1})
  const base=out+'/'+key+'-'+w
  const ref=PNG.sync.read(read(base+'-design.png'))
  const masked=frame();PNG.bitblt(ref,masked,0,0,Math.min(width,ref.width),Math.min(height,ref.height),0,0)
  for(let j=0;j<masked.data.length;j++)overlay.data[j]=Math.round((masked.data[j]+right.data[j])/2)
  save(base+'-overlay.png',PNG.sync.write(overlay))
  save(base+'-actual.png',PNG.sync.write(right))
  row.pct=count/width/height*100
  if(row.pct>2)failed=true
 }
 rows.push(row)
 console.log(key,w,row.pct?.toFixed(3),checks[1].width,checks[1].over)
 save(out+(process.argv.includes('--activation-only')?'/activation.json':'/measure.json'),JSON.stringify(rows,null,2))
 }
}
}finally{await browser.close()}
if(failed)process.exitCode=1
