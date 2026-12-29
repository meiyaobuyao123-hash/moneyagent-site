import {mailPage} from '../src/render.ts'
import {chromium} from 'playwright'
import {PNG} from 'pngjs'
import pixelmatch from 'pixelmatch'
import {readFileSync as read,writeFileSync as save,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const admin=process.argv.includes('--admin')
const out='docs/reports/comparison/'+(admin?'admin':'site')
mkdirSync(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true})
const rows=[]
let failed=false
try{
for(const {key,f,width} of JSON.parse(read('tests/views.json','utf8'))){
 if(process.argv.includes("--mail")&&key!=="mail")continue
 if(f.startsWith('后台')!==admin)continue
 const area=admin?'admin/':''
 for(const w of [width,...(key==='mail'?[]:[390]),768,1920]){
 const pics:PNG[]=[]
 let privateReference:PNG|undefined
 const checks=[]
 for(const target of [true,false]){
  const page=await browser.newPage({viewport:{width:w,height:980},reducedMotion:'reduce',timezoneId:'Asia/Shanghai',locale:'zh-CN'})
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.name))
  await page.clock.setFixedTime(new Date('2027-03-20T12:00:00+08:00'))
  await page.route('**/*',async r=>{
   const u=new URL(r.request().url())
   if(target&&u.protocol==='file:')return r.continue()
   if(u.origin!=='https://review.invalid'){errors.push('external');return r.abort()}
   if(u.pathname.includes('/api/')){
    const key=u.pathname.split('/').pop()!
    const sample={mail:'n***'+'@example.com',code:'MA-••••-••••-••••-C5R8',until:'2028-01-08',id:'下单后生成',state:'issued',model:'MacBook Pro',start:'2027-01-08',status:'active',order:'2027-01-08，价格待定',left:3,seen:'今天 09:12，正常',version:'1.1.0',suffix:'C5R8'}
    const six=['C5R8','8TWK','3HQX','P9ZD','R4JV','6NDE'].map((suffix,i)=>({...sample,suffix,mail:'nlwchz'[i]+'***@example.com',model:['MacBook Pro',null,'MacBook Air','Mac mini','iMac','Mac Studio'][i],status:i===4?'refunded':'active',seen:['2027-03-20T09:12:00+08:00',null,'2027-03-19T22:40:00+08:00','2027-02-22',null,'2027-03-20T07:55:00+08:00'][i],until:i===4?null:new Date(Date.UTC(2027,2,19+[294,366,328,305,0,317][i])).toISOString().slice(0,10)}))
    const daily=[1,2,1,3,2,0,1,2,3,2,1,4,2,3,1,2,2,0,1,3,4,2,1,2,3,3,2,1,4,6].map((n,i)=>({day:i?'':'02-19',n}))
    const data:any={receipt:sample,licenses:{items:[sample],mail:sample.mail},init:{mock:true},dashboard:{total:137,items:six,stats:[6,128,9,97],versions:[{version:'1.1.0',n:86},{version:'1.0.0',n:42}],history:[],attention:[{why:'1 笔付款未匹配到订单',info:'到账金额 价格待定，今天 08:31',label:'处理'},{why:'1 个授权码解绑过于频繁',info:'…3HQX，过去一年已解绑 3 次，又提交了 1 次申请'},{why:'数据库备份正常',info:'今天 03:00 完成。每周会在测试库自动恢复一次，检查备份是否可用'}],orders:[],audit:['核对正常','激活，MacBook Pro','付款成功，自动发码'].map((action,i)=>({ref:sample.id,action,at:['今天 09:12','01-08 10:09','01-08 10:02'][i],who:i===1?'用户':'系统'})),releases:['1.2.0','1.1.0','1.0.1','1.0.0'].map((version,i)=>({version,approved:true,scope:['draft','all','withdrawn','all'][i],issued:[null,'2027-03-02','2027-02-03','2027-01-08'][i],installs:[0,86,0,42][i]+' 台',feedback:i===2?'启动失败，已撤回':'正常'})),delivery:[],daily}}
    return r.fulfill({json:data[key]||{}})
   }
   if(!/^\/(admin\/)?[a-z0-9-]+\.(html|css|js)$/.test(u.pathname))return r.fulfill({status:404,body:''})
   if(u.pathname==='/mail.html')return r.fulfill({contentType:'text/html; charset=utf-8',body:mailPage('https://review.invalid',{code:'MA-••••-••••-••••-C5R8',until:'2028-01-08',start:'2027-01-08',order:'下单后生成',price:'价格待定'})})
   return r.fulfill({path:'dist'+u.pathname})
  })
  await page.goto(target?pathToFileURL(resolve('design/页面/'+f)).href:'https://review.invalid/'+area+key+'.html'+(key==='detail'?'?id='+encodeURIComponent('下单后生成') :''))
  await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(110)
  if(errors.length){console.log('browser errors',key,errors.slice(0,3));failed=true}
  const m=await page.evaluate(()=>({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,over:[...document.querySelectorAll('p,h1,h2,h3,h4,button,dd,dt')].filter(x=>x.clientWidth>0&&x.scrollWidth-x.clientWidth>2).length}))
  checks.push(m)
  if(!target&&(m.width>w||m.over))failed=true
  if(w===width||w===390)pics.push(PNG.sync.read(await page.screenshot({fullPage:true,animations:'disabled'})))
  if(target&&w===390&&key==='success'){
   // 保持原始分母与截图，另存一份设计端也使用同一个遮罩的复核图，不导出示例码。
   await page.locator('.lc .l2').first().evaluate(n=>{n.textContent='MA-••••-••••-••••-C5R8'})
   privateReference=PNG.sync.read(await page.screenshot({fullPage:true,animations:'disabled'}))
  }
  if(target&&w===390&&key==='overview'){
   const item=page.getByText('今年已解绑',{exact:false})
   await item.evaluate(n=>{n.textContent=n.textContent!.replace('今年已解绑','过去一年已解绑')})
   privateReference=PNG.sync.read(await page.screenshot({fullPage:true,animations:'disabled'}))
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
  for(let j=0;j<left.data.length;j++)overlay.data[j]=Math.round((left.data[j]+right.data[j])/2)
  if(w===390&&['success','overview'].includes(key)){
   const ref=privateReference||left // secondary comparison only
   if(ref.width!==width||ref.height!==height)throw Error('设计图与实际图画布不等')
   save(out+'/'+key+'-390-design.png',PNG.sync.write(key==='overview'?left:ref))
   // 所有导出的付款成功叠图保持样本码遮挡，原始像素差仍由上面的独立 diff 计量。
   if(privateReference){
    const m=frame(),mix=frame()
    pixelmatch(ref.data,right.data,m.data,width,height,{threshold:.1})
    for(let j=0;j<mix.data.length;j++)mix.data[j]=Math.round((ref.data[j]+right.data[j])/2)
    let n=0
    const start=key==='overview'?960:480
    for(let y=start;y<start+240;y++)for(let x=0;x<width;x++){
     const i=(y*width+x)*4
     if(m.data[i]===255&&!m.data[i+1]&&!m.data[i+2])n++
    }
    row[key==='overview'?'periodMatched960':'maskMatched480']=100*n/(width*240)
    if(key==='success')mix.data.copy(overlay.data)
    save(out+'/'+key+'-390-matched-overlay.png',PNG.sync.write(mix))
   }
  }
  row.pct=Number((100*count/(width*height)).toFixed(4))
  for(const [name,p] of Object.entries({overlay,diff,actual:right}))save(out+'/'+key+'-'+w+'-'+name+'.png',PNG.sync.write(p))
 }
 console.log(key,w,row.pct,checks[1].width,checks[1].over)
 rows.push(row)
 }
}
}finally{await browser.close();const result=process.argv.includes('--mail')?JSON.parse(read(out+'/checks.json','utf8')).filter((x:any)=>x.key!=='mail').concat(rows):rows;save(out+'/checks.json',JSON.stringify(result,null,2)+'\n')}
if(failed)process.exitCode=1
