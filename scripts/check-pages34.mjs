// Intercept only this browser context. Never contact a live API or open a real app.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
 const p=await browser.newPage({serviceWorkers:'block'})
 const base='https://fixture.invalid/'
 let renew=false
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.setDefaultTimeout(2700)
 await p.route('**/*',async r=>{
  const u=new URL(r.request().url()),path=u.pathname.slice(1)
  if(u.origin+'/'===base&&path==='api/quote'&&r.request().method()==='POST'){
   const form=r.request().postDataJSON()
   if(form.kind!=='year'||form.days!==365)errors.push('disabled plan')
   return r.fulfill({json:{kind:'year',days:365,price:20000,amount:20000,quote:'fixture'}})
  }
  if(u.origin+'/'!==base||r.request().method()!=='GET'){errors.push('unexpected');return r.abort()}
  const lookup={
   'api/init':{plans:['year'],price:20000,csrf:'fixture'},
   'api/receipt':{state:'issued',code:'MA-0000-0000-0000-0000',days:365,id:'123',amount:20000,until:'2028-02-03',renew},
   'api/licenses':{items:[],mail:'example.invalid'},
   'api/public-release':{version:'1.2.3',size:'500 MiB',notes:'发行说明',hash:'f'.repeat(64),date:'2027-02-03'}
  }
  if(path in lookup)return r.fulfill({json:lookup[path]})
  const file='dist/'+path+(path.includes('.')?'':'.html')
  if(!existsSync(file))return r.abort()
  await r.fulfill({path:file})
 })
 const go=key=>p.goto(base+key)
 await go('login')
 await p.waitForURL(base+'licenses')
 console.log('PASS signed-in visitor')
 await go('success')
 await p.locator('a[href^="/activate#MA-"]').waitFor()
 await go('activate#MA-0000-0000-0000-0000')
 assert.equal(p.url(),base+'activate')
 assert.equal(await p.locator('#open').evaluate(n=>typeof n.onclick),'function')
 console.log('PASS activation fragment')
 renew=true
 await go('success')
 await p.locator('h1',{hasText:'续费成功'}).waitFor()
 assert.match(await p.locator('main .lead').innerText(),/0000.*2028-02-03/)
 assert.equal(await p.locator('main .cb').isVisible(),false)
 console.log('PASS renewal receipt')
 await go('download')
 await p.locator('.up li',{hasText:'发行说明'}).waitFor()
 assert.equal(await p.locator('.sp4 dd').first().innerText(),'1.2.3')
 assert.equal(await p.locator('[data-cfg="size"]').first().innerText(),'500 MiB')
 assert.equal(await p.locator('[data-cfg="hash"]').first().innerText(),'f'.repeat(64))
 console.log('PASS release details')
 await go('purchase?days=3')
 await p.locator('[data-days="365"][aria-pressed="true"]').waitFor()
 assert.equal(await p.locator('.day-ruler:visible,.ruler-labels:visible').count(),0)
 console.log('PASS year only')
 assert.deepEqual(errors,[])
}finally{await browser.close()}
