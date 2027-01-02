import {chromium} from 'playwright'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
import path from 'node:path'
const root=path.resolve('dist-production'),out=process.argv[2]
await fs.mkdir(out,{recursive:true})
const all=await fs.readdir(root,{recursive:true})
const b=await chromium.launch({executablePath:process.env.CHROME})
try {
 for(const width of [1440,390]) {
  const p=await b.newPage({viewport:{width,height:920},deviceScaleFactor:1})
  let version='0.17.1'
  p.setDefaultTimeout(4000)
  p.on('pageerror',err=>console.log('pageerror',err.message.slice(0,160)))
  p.on('console',m=>{if(m.type()==='error')console.log('browser error',m.text().slice(0,140))})
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url())
   if(u.hostname!=='local.test')return r.abort()
   if(u.pathname.includes('/api/')){
    if(u.pathname==='/api/licenses'){
     if(r.request().frame().url().endsWith('login.html'))return r.fulfill({status:401,json:{error:'未登录'}})
     return r.fulfill({json:{items:[],mail:'qa@example.invalid'}})
    }
    if(u.pathname==='/api/receipt')return r.fulfill({json:{code:'',state:'pending'}})
    const data=u.pathname.endsWith('public-release')?{version,hash:'a'.repeat(64),size:523568333}: {selling:false,trial:false}
    return r.fulfill({json:{...data,ok:true,data}})
   }
   let name=decodeURIComponent(u.pathname.slice(1))
   if(!all.includes(name))return r.fulfill({status:404})
   return r.fulfill({path:path.join(root,name)})
  })
  for(const name of all.filter(n=>n.endsWith('.html')).sort()){
   await p.goto('https://local.test/'+name)
   await p.evaluate(()=>document.fonts.ready)
   assert.equal(await p.locator('.ph').count(),0,name)
   if(name==='index.html'){
    const x=p.locator('[data-release-note]')
    const r=await x.boundingBox()
    console.log("note metrics",r,await x.evaluate(e=>getComputedStyle(e).paddingLeft))
    assert(r&&r.x+await x.evaluate(e=>parseFloat(getComputedStyle(e).paddingLeft))>=20)
   }
   if(name==='download.html'){
    assert.match(await p.locator('body').textContent(),/macOS\s*13\.5/)
    assert(await p.locator('[data-signing]').first().evaluate(e=>parseFloat(getComputedStyle(e).marginTop)>=14))
   }
   if(name==='login.html')assert(await p.locator('.login-hint').first().evaluate(e=>parseFloat(getComputedStyle(e).marginTop)>=14))
   await p.screenshot({path:path.join(out,width+'-'+name.replace('/','-')+'.png'),fullPage:true,animations:'disabled'})
   console.log(width,name)
  }
  version='0.17.2'
  await p.goto('https://local.test/index.html')
  await p.waitForSelector('[data-release-note]',{state:'detached',timeout:5000})
  await p.close()
 }
} finally {await b.close()}
