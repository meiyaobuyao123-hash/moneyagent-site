import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {readFileSync} from 'node:fs'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const path=process.argv[2]
const proc=spawn('/usr/bin/python3',['-I','-B',path+'/preview-local.py','--test'],{stdio:['ignore','pipe','inherit']})
const banner=Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('preview exit')})])
try{
 const url=(await banner)[0].toString().trim()
 assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/moneyagent\/$/)
 const b=await chromium.launch({channel:'chrome',chromiumSandbox:true})
 try{
  for(const width of [1440,390]){
   const p=await b.newPage({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'})
   const outside=[],errors=[]
   p.setDefaultTimeout(3500)
   p.on('pageerror',e=>errors.push(e.name))
   await p.route('**/*',r=>{
    const u=r.request().url()
    if((u.startsWith(url)||u.startsWith(pathToFileURL(path+'/').href))&&r.request().method()==='GET')return r.continue()
    outside.push(r.request().method());return r.abort()
   })
   await p.goto(pathToFileURL(path+'/浏览客户端.html').href)
   for (const w of [1440,1180,900,390]){
    await p.selectOption('#width',String(w))
    for (let n=1;n<=24;n++){
     await p.selectOption('#scene',String(n))
     assert.equal(await p.evaluate(async()=>{const m=document.querySelector('img');await m.decode();return m.naturalWidth}),w)
    }
   }
   console.log('captured UI checked',width,96)
   const routes=['','purchase','success','login','recover','licenses','download','terms','privacy','refund','risk','contact','404','mail','activate','500','maintenance']
   for (const name of routes){
    const reply=await p.goto(url+name)
    assert.equal(reply.status(),name==='404'?404:200)
    await p.evaluate(()=>document.fonts.ready)
    assert.equal(await p.locator('#preview').count(),1)
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
    if(name==='purchase'){
     await p.locator('.day-ruler input').press('End')
     assert.equal(await p.inputValue('#dn'),'365')
    }
   }
   for(const name of ['admin/overview','admin/orders','api/check','not-found']){
    const reply=await p.goto(url+name)
    assert.equal(reply.status(),404)
    assert.equal(await p.locator('#preview').count(),1)
   }
   assert.deepEqual(errors,[])
   assert.deepEqual(outside,[])
   console.log('PASS',width,routes.length,'routes, 4 refusals, no external requests')
   await p.close()
  }
 }finally{await b.close()}
}finally{if(proc.exitCode==null)proc.kill('SIGTERM')}
