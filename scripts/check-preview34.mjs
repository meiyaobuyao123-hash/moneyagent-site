// Run only on the generated preview. An offline browser cannot contact production.
import { chromium } from 'playwright'
import { readFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
const apex=process.argv.includes('--apex')
const dir=readFileSync(apex?'.build/apex/current':'.build/v71/current','utf8').trim()
const prefix=apex?'/':'/moneyagent/'
const base='https://preview.invalid'+prefix
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
 const page=await browser.newPage({serviceWorkers:'block'})
 const errors=[]
 page.setDefaultTimeout(4000)
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',async r=>{
  const url=r.request().url()
  if(!url.startsWith(base)||r.request().method()!=='GET'){errors.push('external');return r.abort()}
  const path=new URL(url).pathname.slice(prefix.length)||'index'
  assert.match(path,/^[a-z0-9_./-]+$/i)
  const local=dir+'/'+path+(path.includes('.')?'':'.html')
  if(!existsSync(local)){errors.push(path);return r.abort()}
  return r.fulfill({path:local})
 })
 for(const key of ['','purchase','success','licenses','contact','download','login']){
  await page.goto(base+key)
  await page.locator('#preview').waitFor()
  assert.match(await page.locator('#preview').innerText(),/不会付款、发信或激活/)
  if(key==='success')await page.locator('main').waitFor()
  if(key==='licenses')await page.locator('#cards').locator('>*').first().waitFor()
  assert.equal(await page.locator('a[href^="/api/"],a[download]').count(),0)
  console.log('PASS preview',key||'index')
 }
 for(const days of [3,7,30,365]){
  await page.goto(base)
  const card=page.locator('.pln[href$="?days='+days+'"]')
  await card.click()
  await page.waitForURL('**/purchase?days='+days)
  await page.locator('[data-option="plans"][data-days="'+days+'"][aria-pressed="true"]').waitFor()
  console.log('PASS days',days)
 }
 assert.deepEqual(errors,[])
}finally{await browser.close()}
