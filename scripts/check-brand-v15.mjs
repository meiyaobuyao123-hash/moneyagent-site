// 仅从本地预览产物提供网页。后台只核对静态模板，禁止向网络发请求。
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync, mkdirSync} from 'node:fs'
import {resolve, sep} from 'node:path'
const read=p=>readFileSync(p,'utf8')
const root=resolve(read('.build/v71/current').trim())
const output=resolve('.build/v71/gate12')
mkdirSync(output,{recursive:true})
const files=readdirSync(root).filter(p=>p.endsWith('.html'))
const admin=readdirSync('dist/admin').filter(p=>p.endsWith('.html'))
assert.equal(files.length,17)
const obsolete=/M16 19h10|M16 27\.400h18|50\.400 24\.400|repeating-linear-gradient\(to bottom,#fff 0 11%/
for(const dir of ['dist','dist/admin',root]){
 for(const file of readdirSync(dir).filter(n=>/\.(html|css|js)$/.test(n))){
  assert.doesNotMatch(read(dir+'/'+file),obsolete,file)
 }
}
const browser=await chromium.launch({executablePath:process.env.MA_TEST_CHROMIUM,headless:true,chromiumSandbox:true,args:['--use-mock-keychain','--no-proxy-server','--disable-sync','--disable-component-update','--disable-background-networking']})
try {
 const ctx=await browser.newContext({timezoneId:'America/New_York',serviceWorkers:'block'})
 const missing=[],errors=[],received=new Map()
 const page=await ctx.newPage()
 page.on('response',r=>received.set(new URL(r.url()).pathname,r))
 page.setDefaultTimeout(3500)
 page.on('pageerror',e=>errors.push(e.name))
 await ctx.route('**/*',async route=>{
  const url=new URL(route.request().url())
  if(url.origin==='https://preview.invalid'&&url.pathname.startsWith('/moneyagent/')){
   const file=resolve(root,url.pathname.slice(12)||'index.html')
   if(file.startsWith(root+sep)){
    try{await route.fulfill({path:file});return}catch{}
   }
  }
  missing.push(url.pathname);await route.abort()
 })
 await page.clock.setFixedTime(new Date('2026-12-31T11:15:16.436Z'))
 for(const width of [390,1440]){
  await page.setViewportSize({width,height:900})
  for(const file of files){
   received.clear()
   await page.goto('https://preview.invalid/moneyagent/'+file)
   await page.evaluate(()=>document.fonts.ready)
   const id=file.split('.')[0]
   if(['activate','500','maintenance'].includes(id)){
    const [left,right]=await page.locator('main .document h1').evaluate(el=>{const r=el.getBoundingClientRect();return [r.left,document.documentElement.clientWidth-r.right]})
    if(width===390)assert.deepEqual([left,right],[22,22],id)
    else assert(left>=40&&right>=40)
    console.log(id,width,left,right)
   }
   if(id==='licenses'){
    await page.locator('.license-main .l1').nth(1).waitFor()
    const brands=await page.locator('.license-main .l1>span:first-child').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n,'::before').backgroundImage))
    assert.equal(brands.length,2)
    for(const url of brands)assert.match(url,/\/moneyagent\/brand\/inverse\.svg/)
    const times=await page.locator('.rw').filter({hasText:'上次核对'}).locator('dd').allTextContents()
    assert.deepEqual(times,['2026-12-31 19:15','2026-12-31 19:15'])
   }
   if(id==='success'){
    const icon=page.locator('.so image[href="/moneyagent/brand/app.svg"]')
    assert.equal(await icon.count(),1)
    assert(await icon.isVisible())
   }
   if(id==='licenses'||id==='success'){
    const icon=id==='licenses'?'inverse':'app'
    // Capture the actual SVG response, even if the browser omits a CSS image from resource timing.
    const path='/moneyagent/brand/'+icon+'.svg'
    await page.screenshot({path:resolve(output,id+'-'+width+'.png'),animations:'disabled'})
    if(!received.has(path))await page.waitForResponse(r=>new URL(r.url()).pathname===path).catch(()=>{})
    const response=received.get(path)
    assert(response?.ok(),JSON.stringify({id,width,resources:[...received.keys()],missing}))
    const bytes=await response.body()
    assert(bytes.length>0)
    assert.deepEqual(bytes,readFileSync('pages/brand/'+icon+'.svg'))
    console.log(id,width,icon,bytes.length)
   }
   await page.screenshot({path:resolve(output,id+'-'+width+'.png'),animations:'disabled'})
  }
  console.log('PASS',width,files.length,'preview pages')
 }
 assert.deepEqual(missing,[])
 assert.deepEqual(errors,[])
 console.log('PASS',admin.length,'admin templates, no legacy marks, two cards, icon, UTC+8, margins, no external requests')
}finally{await browser.close()}
