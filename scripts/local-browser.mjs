// Smoke test for a freshly created local test database. Never use a user's profile.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true,headless:true})
const page=await browser.newPage({serviceWorkers:'block'})
const root='http://127.0.0.1:41871'
let phase='open'
try {
 page.setDefaultTimeout(6500)
 await page.route('**/*',r=>new URL(r.request().url()).origin===root?r.continue():r.abort())
 page.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),phase,new URL(r.url()).pathname)})
 await page.goto(root+'/purchase')
 await page.waitForFunction(()=>document.querySelector('[data-option=plans].on'))
 phase='order'
 await page.locator('#ok').press('Space')
 await page.locator('[data-act=go]:visible').click()
 await page.locator('[data-act=paid]:visible').waitFor()
 phase='payment'
 await page.locator('[data-act=paid]:visible').click()
 await page.waitForURL(root+'/success')
 phase='receipt'
 await page.waitForSelector('main:not([hidden])')
 assert.equal((await page.locator('[data-field=code]').textContent()).length,22)
 console.log('PASS local browser order / simulated payment / receipt')
} catch (err) {
 console.error('FAIL',phase,err.name);process.exitCode=1
} finally {await browser.close()}
