import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const b=await chromium.launch({channel:'chrome',chromiumSandbox:true})
try{
 const p=await b.newPage({viewport:{width:390,height:840},reducedMotion:'reduce'})
 const errors=[]
 const plain='核对〈备注〉 <em>示例</em> & "引号"'
 const actions=['grant','issue','disable','restore','features','email','reset','resend','refund','publish','withdraw']
 const audit=actions.map((action,i)=>({action,at:'2026-12-30T12:00:00Z',reason:plain+'-'+i}))
 p.on('pageerror',e=>errors.push(e.name))
 p.setDefaultTimeout(4000)
 await p.route('**/*',async r=>{
  const url=new URL(r.request().url())
  if(url.origin!=='https://review.invalid'){errors.push('external');return r.abort()}
  const path=url.pathname
  if(path==='/admin/api/dashboard')return r.fulfill({json:{items:[],releases:[],orders:[],audit}})
  if(path==='/api/licenses')return r.fulfill({json:{mail:'合成',items:[{until:'2030-01-01'}, {until:null}].map((x,i)=>({...x,history:[],status:'active',suffix:'TEST',id:'unit'+i,model:'Mac',left:3}))}})
  if(!/^\/(admin\/)?[a-z0-9]+\.(js|html|css)$/.test(path))return r.fulfill({status:404})
  await r.fulfill({path:'dist'+path})
 })
 await p.goto('https://review.invalid/admin/release.html')
 for(const [i,k] of [0,10,20,40].entries()){
  await p.locator('.stp button').nth(i).click()
  const track=p.locator('.ro .rk')
  assert.equal(await track.getAttribute('aria-hidden'),'true')
  assert.equal(await track.locator('.n').count(),1)
  assert.equal(await track.evaluate(n=>Array.from(n.children).indexOf(n.querySelector('.n'))),k)
  assert.equal(await p.locator('.stp button').nth(i).getAttribute('aria-pressed'),'true')
 }
 await p.goto('https://review.invalid/licenses.html')
 await p.waitForSelector('.license-item')
 assert.equal(await p.locator('.license-item').count(),2)
 assert.equal(await p.locator('.license-item .lc').count(),2)
 assert.equal(await p.locator('.license-item .rk').count(),2)
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 assert.equal(await p.getByText('显示授权码').count(),2)
 await p.goto('https://review.invalid/login.html')
 await p.locator('#em').fill('user'+'@'+'gmial.com')
 await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('域名'))
 for(const key of ['404','500','maintenance','terms','privacy','refund','risk','admin/adminlogin','admin/orders','admin/audit','admin/settings']){
  await p.goto('https://review.invalid/'+key+'.html')
  await p.locator('main').first().waitFor({state:'visible'})
  assert.ok((await p.locator('main').first().innerText()).trim().length>1,key)
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390),key)
 }
 await p.goto('https://review.invalid/admin/audit.html')
 for(const x of audit)await p.locator('#extras').getByText(x.reason,{exact:true}).waitFor({state:'visible'})
 assert.equal(await p.locator('#extras em').count(),0)
 console.log('G16 audit reasons remain text',audit.length)
 await p.goto('https://review.invalid/index.html')
 const menu=p.locator('details.menu').first()
 await menu.locator('summary').focus()
 await p.keyboard.press('Enter')
 assert.ok(await menu.evaluate(n=>n.open))
 await p.keyboard.press('Escape')
 assert.ok(!await menu.evaluate(n=>n.open))
 console.log('7 public pages, 4 admin pages and mobile menu OK')
 assert.deepEqual(errors,[])
 console.log('4 scopes, two cards, email hint OK')
}finally{await b.close()}
