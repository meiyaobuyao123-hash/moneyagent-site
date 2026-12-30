import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {setup} from '../tests/db.ts'
import {store,manual} from '../src/store.ts'
import {siteApp} from '../src/site.ts'
const z=await setup()
const app=siteApp(store({...z.s.cfg,prod:true,channel:manual,contact:'合成客服'}),'dist-production')
const b=await chromium.launch({channel:'chrome',chromiumSandbox:true})
try{
 for(const width of [390,1440]){
  const p=await b.newPage({viewport:{width,height:820}})
  const cookies={},errors=[]
  p.on('pageerror',e=>errors.push(e.name))
  p.setDefaultTimeout(5000)
  await p.route('**/*',async route=>{
   const r=route.request(),url=new URL(r.url())
   if(url.origin!=='https://localhost')return route.abort()
   // A slow receipt refresh must not reveal an empty order confirmation.
   if(url.pathname==='/api/receipt'&&r.headers()['x-order-id'])await new Promise(resolve=>setTimeout(resolve,350))
   const res=await app.inject({method:r.method(),url:url.pathname,headers:{...r.headers(),host:'localhost'},cookies,payload:r.postData()??undefined})
   for(const k of res.cookies)cookies[k.name]=k.value
   await route.fulfill({status:res.statusCode,body:res.rawPayload,contentType:res.headers['content-type']})
  })
  await p.goto('https://localhost/purchase')
  assert.equal(await p.locator('[data-option=pays]').count(),0)
  assert.equal(await p.locator('#mail').count(),0);await p.waitForSelector('[data-option=plans].on');await p.locator('#ok').press('Space')
  await p.getByRole('button',{name:'提交订单'}).press('Enter')
  await p.getByText('订单已提交').waitFor()
  const order=await p.locator('[data-field=number]').innerText()
  assert.match(order,/^[a-f0-9-]{36}$/)
  assert.equal((await z.pool.query('select state from orders where id=$1',[order])).rows[0].state,'pending')
  assert.equal(await p.locator('[data-field=contact]').innerText(),'合成客服')
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width)
  await p.reload()
  await p.getByText('订单已提交').waitFor()
  assert.equal(await p.locator('[data-field=number]').innerText(),order)
  assert.equal(await p.locator('[data-field=contact]').innerText(),'合成客服')
  assert.deepEqual(errors,[])
  await p.close()
 }
 console.log('manual order OK: 390,1440')
}finally{await b.close();await app.close();await z.done()}
