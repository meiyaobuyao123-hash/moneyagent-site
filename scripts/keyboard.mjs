import {chromium} from 'playwright'
import {setup} from '../tests/db.ts'
import {deliver} from '../src/mail.ts'
import {siteApp} from '../src/site.ts'
import assert from 'node:assert/strict'
const {s,done,client,to}=await setup()
const app=siteApp(s)
const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true,headless:true})
const page=await browser.newPage({viewport:{width:1440,height:820},reducedMotion:'reduce'})
const errors=[]
page.on('pageerror',e=>errors.push(e.name))
page.setDefaultTimeout(4200)
const cookies={}
try{
 await page.route('**/*',async route=>{
  const r=route.request(),u=new URL(r.url())
  if(u.origin!=='https://localhost'){errors.push('other');return route.abort()}
  const headers={...r.headers(),host:'localhost'}
  delete headers.cookie
  const res=await app.inject({method:r.method(),url:u.pathname,headers,cookies,payload:r.postData()??undefined})
  for(const k of res.cookies)cookies[k.name]=k.value
  const h={'Content-Type':res.headers['content-type']||'text/html','Content-Security-Policy':res.headers['content-security-policy']||"default-src 'self'"}
  if(res.statusCode>=400)console.log('check',u.pathname,res.statusCode)
  await route.fulfill({body:res.rawPayload,headers:h,status:res.statusCode})
 })
 await page.goto('https://localhost/')
 await page.locator('input[type=range]').focus()
 await page.keyboard.press('End')
 assert.equal(await page.locator('.sm2').getAttribute('data-d'),'1')
 await page.getByText('重新开始',{exact:true}).press('Enter')
 assert.equal(await page.locator('.sm2').getAttribute('data-d'),'0')
 await page.goto('https://localhost/purchase')
 const tab=async selector=>{
  for(let i=0;i<64;i++){
   if(await page.evaluate(sel=>document.activeElement.matches(sel),selector))return
   await page.keyboard.press('Tab')
  }
  throw Error('tab '+selector)
 }

 await page.waitForFunction(()=>document.querySelector('[data-option=plans].on'))
 await tab('#ok');await page.keyboard.press('Space')
 await tab('[data-act=go]');await page.keyboard.press('Enter')
 await page.waitForSelector('[data-act=paid]:visible')
 await tab('[data-act=paid]');await page.keyboard.press('Enter')
 await page.waitForURL('**/success')
 await page.waitForSelector('main:not([hidden])')
 assert.equal((await page.locator('[data-field=code]').textContent()).length,22)
 await tab('#em');await page.keyboard.type(to)
 await tab('[data-act=send]');await page.keyboard.press('Enter')
 await page.waitForSelector('#otp:visible')
 let pin=''
 while(await deliver(s,async m=>{if(m.info.pin)pin=m.info.pin})){}
 assert.equal(pin.length,6)
 await page.keyboard.type(pin)
 await tab('[data-act=save]');await page.keyboard.press('Enter')
 await page.waitForSelector('[data-view=c]:not([hidden])')
 await page.goto('https://localhost/purchase');await page.waitForSelector('[data-option=plans].on');await page.waitForLoadState('networkidle');assert.equal(new URL(page.url()).pathname,'/purchase')
 assert.deepEqual(errors,[])
 console.log('PASS keyboard purchase, activation code, account')
}finally{await browser.close();await app.close();await done()}
