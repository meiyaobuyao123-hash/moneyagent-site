import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const b=await chromium.launch({channel:'chrome',chromiumSandbox:true})
try{
 const p=await b.newPage({viewport:{width:390,height:840},reducedMotion:'reduce'})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.name))
 p.setDefaultTimeout(4000)
 await p.route('**/*',async r=>{
  const url=new URL(r.request().url())
  if(url.origin!=='https://review.invalid'){errors.push('external');return r.abort()}
  const path=url.pathname
  if(path==='/admin/api/dashboard')return r.fulfill({json:{items:[],releases:[],orders:[],audit:[]}})
  if(path==='/api/licenses')return r.fulfill({json:{mail:'合成',items:[{until:'2030-01-01'}, {until:null}].map((x,i)=>({...x,status:'active',suffix:'TEST',id:'unit'+i,model:'Mac',left:3}))}})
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
 await p.waitForSelector('.lg3:not([hidden])')
 assert.equal(await p.locator('.lg3').count(),2)
 assert.equal(await p.locator('.lg3 .pe:visible').count(),1)
 await p.goto('https://review.invalid/purchase.html')
 await p.locator('#mail').fill('user'+'@'+'gmial.com')
 await p.waitForFunction(()=>document.querySelector('[data-error]').textContent.includes('域名'))
 await p.getByRole('button',{name:'去付款',exact:true}).click()
 await p.waitForSelector('#copy-link')
 assert.ok((await p.locator('[data-error]').textContent()).includes('电脑'))
 for(const key of ['404','500','maintenance','terms','privacy','refund','risk','admin/adminlogin','admin/orders','admin/audit','admin/settings']){
  await p.goto('https://review.invalid/'+key+'.html')
  await p.locator('main').first().waitFor({state:'visible'})
  assert.ok((await p.locator('main').first().innerText()).trim().length>1,key)
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=390),key)
 }
 await p.goto('https://review.invalid/index.html')
 const menu=p.locator('details.menu').first()
 await menu.locator('summary').focus()
 await p.keyboard.press('Enter')
 assert.ok(await menu.evaluate(n=>n.open))
 await p.keyboard.press('Escape')
 assert.ok(!await menu.evaluate(n=>n.open))
 console.log('7 public pages, 4 admin pages and mobile menu OK')
 assert.deepEqual(errors,[])
 console.log('4 scopes, permanent license, two cards, mobile fallback, email hint OK')
}finally{await b.close()}
