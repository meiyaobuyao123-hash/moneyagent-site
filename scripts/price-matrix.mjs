import {chromium} from 'playwright'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {setup} from '../tests/db.ts'
import {siteApp} from '../src/site.ts'
const {s,pool,done,channel}=await setup()
s.cfg.price=20000
const app=siteApp(s)
const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true})
try{
 const p=await browser.newPage({serviceWorkers:'block'})
 p.setDefaultTimeout(8000)
 const origin='https://localhost'
 let current=0,quote,client
 await p.route('**/*',async r=>{
  const u=new URL(r.request().url())
  if(u.origin!==origin)return r.abort()
  const headers={...r.request().headers(),host:'localhost'}
  delete headers.cookie
  const ip='192.0.2.'+(Math.floor(current/20)+1)
  const res=await app.inject({remoteAddress:ip,method:r.request().method(),url:u.pathname,headers,payload:r.request().postData()??undefined,cookies:client})
  for(const c of res.cookies)client[c.name]=c.value
  if(u.pathname==='/api/quote')quote=res.json()
  return r.fulfill({status:res.statusCode,contentType:res.headers['content-type'],body:res.rawPayload})
 })
 client={}
 await p.goto(origin+'/purchase')
 await p.waitForFunction(()=>document.querySelector('[data-option=plans].on'))
 for(const n of [3,7,...Array.from({length:352},(_,i)=>i+8),365]){
  const i=n===3?0:n===7?1:n===365?3:2
  await p.evaluate(({i,n})=>{
   const quick=document.querySelector('[data-days="'+n+'"]')
   if(quick)quick.click()
   else {const box=document.querySelector('#dn');box.value=String(n);box.dispatchEvent(new Event('input'))}
  },{i,n})
  const display=await p.locator('[data-field=sum]').first().textContent()
  const expected=100*Math.round(200*Math.sqrt(n/365))
  assert.equal(Number(display)*100,expected,'page '+n)
  const ip='192.0.2.'+(Math.floor(current/20)+1)
  const init=await app.inject({url:'/api/init',headers:{host:'localhost'},remoteAddress:ip,cookies:client})
  for(const cookie of init.cookies)client[cookie.name]=cookie.value
  const post=(name,payload)=>app.inject({method:'POST',url:'/api/'+name,remoteAddress:ip,cookies:client,headers:{host:'localhost',origin,'x-csrf':init.json().csrf},payload})
  const kind=i===3?'year':i===2?'custom':'short'
  const res=await post('quote',{days:n,kind})
  assert.equal(res.statusCode,200,'quote '+n)
  assert.equal(res.json().amount,expected)
  const order=await post('orders',{days:n,kind,mode:'buy',consent:true,chip:'apple',amount:1,quote:res.json().quote})
  assert.equal(order.statusCode,200,'order '+n)
  assert.equal(order.json().amount,expected)
  const pay={order:order.json().number,merchant:'demo',channel:'mock',currency:'CNY',amount:expected,transaction:randomUUID()}
  assert.equal(await s.accept(pay,channel.signature(pay)),'issued')
  const {rows:[row]}=await pool.query("select days,amount from orders where id=$1 and state='issued'",[pay.order])
  assert.equal(row.days,n);assert.equal(row.amount,expected)
  current++
 }
 for(const n of [4,5,6]){
  assert.throws(()=>s.terms({kind:'short',days:n}))
  assert.throws(()=>s.terms({kind:'custom',days:n}))
 }
 console.log('PASS',current,'plans / browser, quote API, persisted order, simulated payment; 4/5/6 rejected')
}finally{await browser.close();await app.close();await done()}
