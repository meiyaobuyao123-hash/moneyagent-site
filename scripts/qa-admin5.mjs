import assert from 'node:assert/strict'
export async function exercise({page,pin,shot,pool,admin,settings,action,refund}){
 const goto=async key=>{
  await page.goto('https://admin.localhost/admin/'+key)
  await page.locator('main:visible').waitFor()
  await page.waitForLoadState('networkidle')
 }
 const btn=name=>page.getByRole('button',{name,exact:true}).first()
 async function submit(input={},apply=true){
  const d=page.locator('dialog[open]').last()
  await d.waitFor()
  const title=await d.locator('h2').textContent()
  if(!apply){
   await d.getByText('取消',{exact:true}).click()
   await d.waitFor({state:'hidden'})
   console.log('PASS modal cancel',title)
   return
  }
  for(const [k,v] of Object.entries({...input,reason:'客户支持演练',pin:await pin()}))await d.locator('[name='+k+']').fill(v)
  const r=page.waitForResponse(r=>r.url().endsWith('/admin/api/action'))
  const navigated=page.waitForEvent('framenavigated',{predicate:frame=>frame===page.mainFrame()})
  await d.getByText('确认',{exact:true}).click()
  assert.equal((await r).status(),200,title)
  await navigated
  await page.waitForLoadState('networkidle')
  console.log('PASS submitted',title)
 }
 if(refund){
  await goto('orders')
  await btn('退款').click()
  await submit()
  assert.equal((await pool.query("select state from orders where id=$1",[refund])).rows[0].state,'refunded')
  return
 }
 await goto('list')
 await page.locator('.tt button').click()
 await submit({email:'case@shop.test'})
 const id=(await pool.query("select id from licenses where status='active' order by seq desc limit 1")).rows[0].id
 await pool.query("update licenses set activated=now(),expires_at=now()+interval '7 days' where id=$1",[id])
 await pool.query("insert into devices(lic,dev,pub,model,version,os) values($1,'fake-device','test-only','测试机','1.0.0','15.5')",[id])
 const binding=async()=>(await pool.query('select expires_at,seq,dev from licenses l join devices d on l.id=d.lic where l.id=$1',[id])).rows[0]
 const before=await binding()
 const detail='detail?id='+id
 await goto(detail)
 await btn('延长有效期').click()
 await submit({days:'9'})
 const after=await binding()
 assert.equal(after.dev,before.dev)
 assert.equal(+after.expires_at-+before.expires_at,9*86400000)
 assert.equal((await pool.query("select 1 from audit where action='extend' and ref=$1",[id])).rowCount,1)
 await shot('06-extend')
 for(const title of ['修改邮箱','更换授权码','重新发送授权码']){
  await goto(detail)
  await btn(title).click()
  await submit({},false)
  await btn(title).click()
  await submit(title==='修改邮箱'?{email:'x@shop.test'}:{})
  const verb={'修改邮箱':'email','更换授权码':'rotate','重新发送授权码':'resend'}[title]
  assert.equal((await pool.query("select 1 from audit where action=$1 and ref=$2",[verb,id])).rowCount,1)
  assert.equal((await binding()).dev,before.dev)
 }
 // Limit is eight submissions per minute. Preserve production throttling and
 // wait for a fresh window before a second group of privileged actions.
 console.log('Waiting for the next administrative action window')
 await new Promise(resolve=>setTimeout(resolve,61000))
 for(const title of ['开关模块','停用','恢复']){
  await goto(detail)
  await page.locator('details summary').click()
  await btn(title).click()
  await submit()
 }
 await goto(detail)
 await btn('退款并停用').click()
 await page.waitForURL('**/orders?lic=*')
 await page.locator('main:visible').waitFor()
 await goto('list')
 for(const f of await page.locator('.sg button').all()){
  await f.click()
  assert(await f.evaluate(e=>e.classList.contains('on')))
 }
 await goto('release')
 for(const el of await page.locator('.stp button').all()){
  await el.click()
  assert.equal(await el.getAttribute('aria-pressed'),'true')
 }
 await page.locator('.pn button.bt').nth(1).click()
 await submit({version:'9.0.0'})
 await pool.query("update releases set scope='self',approved=true,issued=now(),signature='synthetic',sha=repeat('a',64),bytes=10 where version='9.0.0'")
 await goto('release')
 await page.locator('.pn button.bt').first().click()
 await submit()
 await goto('release')
 await btn('查看').click();await btn('关闭').click()
 await btn('查看').click();await btn('撤回版本').click()
 await submit()
 assert.equal((await pool.query("select scope from releases where version='9.0.0'")).rows[0].scope,'withdrawn')
 await goto('audit')
 await shot('07-audit')
 await settings()
 await btn('退出登录').click()
 await page.waitForURL('**/admin/*login*')
 assert.notEqual((await admin('/admin/api/dashboard')).statusCode,200)
 console.log('PASS release, filter, logout')
}
