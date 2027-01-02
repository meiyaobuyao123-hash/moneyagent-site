// In-process exercise of the real sales pages and service. No external network or production account.
import assert from 'node:assert/strict'
import {randomUUID,generateKeyPairSync,randomBytes,sign} from 'node:crypto'
import {registerHooks} from 'node:module'
import fs from 'node:fs/promises'
import path from 'node:path'
import {chromium} from 'playwright'
const out=path.resolve(process.argv[2])
assert(out.startsWith(path.resolve('.build')+'/'))
await fs.mkdir(out,{recursive:true})
const inbox=[]
globalThis.__maMailSink=message=>{assert(message.to.endsWith('@shop.test'));inbox.push(message)}
registerHooks({resolve(spec,ctx,next){
 if(spec==='nodemailer')return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent('export function createTransport(){return {sendMail:async m=>globalThis.__maMailSink(m)}}')}
 return next(spec,ctx)
}})
const {setup}=await import('../tests/db.ts')
const {store,manual}=await import('../src/store.ts')
const {setupToken,totp}=await import('../src/users.ts')
const {api}=await import('../src/api.ts')
const {sender}=await import('../src/outbox.ts')

const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
const keys={privateKey:privateKey.export({type:'pkcs8',format:'pem'}).toString().replaceAll('\n','\\n'),publicKey:publicKey.export({type:'spki',format:'pem'}).toString().replaceAll('\n','\\n')}
const al={...keys,appid:'2026000000000011',seller:'2088000000000011'}
const wx={...keys,appid:'wx1234567890abcd',serial:'ABCDEF12',keyid:'PUB_KEY_ID_333',v3:randomBytes(16).toString('hex'),mchid:'12345678'}
const signature=s=>sign('RSA-SHA256',Buffer.from(s),privateKey).toString('base64')
const paid=new Map()
globalThis.fetch=async(u,o)=>{
 const url=new URL(u)
 if(url.hostname==='openapi.alipay.com'){
  const q=o.body,params=JSON.parse(q.get('biz_content')),op=q.get('method'),id=params.out_trade_no
  let v={code:'10000',out_trade_no:id}
  if(op.endsWith('precreate')){paid.set(id,params);v.qr_code='https://qr.alipay.com/TEST'}
  else if(op.endsWith('query'))v=paid.has(id)?{...v,...paid.get(id),trade_no:id,trade_status:'TRADE_SUCCESS'}:{sub_code:'ACQ.TRADE_NOT_EXIST'}
  else if(op.endsWith('refund'))v={...v,out_trade_no:params.trade_no,trade_no:params.trade_no,refund_fee:params.refund_amount}
  else throw Error('Unexpected action')
  const raw=JSON.stringify(v)
  return new Response(JSON.stringify({[op.replaceAll('.','_')+'_response']:v,sign:signature(raw)}))
 }
 assert.equal(url.hostname,'api.mch.weixin.qq.com')
 const id=url.pathname.split('/').at(-1)
 let data,status=200
 if(id==='native'){const b=JSON.parse(o.body);paid.set(b.out_trade_no,b);data={code_url:'weixin://wxpay/bizpayurl?test'}}
 else if(id==='refunds'){data={...JSON.parse(o.body),status:'SUCCESS'}}
 else if(paid.has(id))data={...paid.get(id),transaction_id:id,trade_state:'SUCCESS',trade_type:'NATIVE'}
 else{status=404;data={code:'ORDER_NOT_EXIST'}}
 const raw=JSON.stringify(data),ts=String(Math.floor(Date.now()/1000)),nonce=randomUUID()
 return new Response(raw,{status,headers:{'wechatpay-serial':wx.keyid,'wechatpay-timestamp':ts,'wechatpay-nonce':nonce,'wechatpay-signature':signature(ts+'\n'+nonce+'\n'+raw+'\n')}})
}
const z=await setup(),s=store({...z.s.cfg,dynamic:true,channel:manual,prod:true}),app=api(s)
const session=admin=>{
 const host=admin?'admin.localhost':'localhost',cookies={}
 return async (url,data,headers={})=>{
  const r=await app.inject({url,method:data?'POST':'GET',payload:data,headers:{host,origin:'https://'+host,...headers},cookies})
  for(const c of r.cookies)cookies[c.name]=c.value
  return r
 }
}
const admin=session(true)
let user=session(false)
const open=async b=>admin('/admin/api/setup',b,{'x-csrf':(await admin('/admin/api/init')).json().csrf})
const b=await chromium.launch({executablePath:process.env.CHROME})
try{
 const token=await setupToken(s)
 assert.equal((await open({token})).statusCode,200)
 const seed=Buffer.from(s.v.open('otp',(await z.pool.query('select seed from admins')).rows[0].seed),'base64url')
 async function pin(){
  await z.pool.query('update admins set last_step=null')
  return totp(seed,Math.floor(Date.now()/30000))
 }
 assert.equal((await open({token,password:randomBytes(16).toString('hex'),pin:await pin()})).statusCode,200)
 const page=await b.newPage({viewport:{width:1440,height:980}}),dir=path.resolve('dist-production')
 page.setDefaultTimeout(4300)
 const allowed=await fs.readdir(dir,{recursive:true})
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url()),u=url.pathname
  if(!['https://admin.localhost','https://localhost'].includes(url.origin))return route.abort()
  if(u.includes('/api/')){
   const r=await (url.host==='admin.localhost'?admin:user)(u,req.postData()?req.postDataJSON():undefined,{'x-csrf':req.headers()['x-csrf']??''})
   if(r.statusCode>=400)console.log('response',u,r.statusCode)
   return route.fulfill({status:r.statusCode,json:r.json()})
  }
  const name=u.slice(1)+(u.startsWith('/admin/')&&!u.slice(7).includes('.')?'.html':'')
  if(!allowed.includes(name))return route.abort()
  return route.fulfill({path:path.join(dir,name)})
 })
 const shot=async name=>{
  await page.evaluate(()=>document.fonts.ready)
  await page.screenshot({fullPage:true,path:path.join(out,name+'.png'),mask:[page.locator('input[type=password],input[name=pin],input[name=publicKey],[data-field=code],[data-field=order]')]})
  console.log('PASS',name)
 }
 const settings=async()=>{await page.goto('https://admin.localhost/admin/settings.html');await page.locator('[name=pin]').waitFor()}
 const action=async(label,values={},index=0)=>{
  for(const [name,value] of Object.entries(values))await page.locator('input[name="'+name+'"]').nth(label.endsWith('微信支付')&&['appid','privateKey','publicKey'].includes(name)?1:index).fill(value)
  await page.locator('input[name=pin]').fill(await pin())
  const response=page.waitForResponse(r=>r.url().endsWith('/api/sales')&&r.request().method()==='POST')
  await page.getByRole('button',{name:label,exact:true}).click()
  assert.equal((await response).status(),200,label)
  await page.waitForLoadState('networkidle')
  await settings()
 }
 const info={company:'合成演练公司',filing:'测试备案 000',contact:'service@shop.test'}
 await settings()
 await action('保存销售设置',info)
 await shot('01-settings')
 const smtp={host:'mail.shop.test',user:'demo',from:'mail@shop.test',password:randomUUID()}
 await action('发送测试邮件并保存',smtp)
 assert.equal(inbox.length,1)
 assert.equal((await user('/api/init')).json().login,true)
 await shot('02-mail')
 await action('验证并保存支付宝',al)
 await action('开始销售')
 for(const [n,method] of ['alipay','wechat'].entries()){
  if(n){await settings();await action('验证并保存微信支付',wx);}
  user=session(false)
  await page.goto('https://localhost/purchase.html')
  await page.waitForLoadState('networkidle')
  assert.equal(await page.locator('[data-option=pays]:visible').count(),n+1)
  await shot('03-purchase-'+method)
  const post=async(url,payload)=>{
   const r=await user('/api/'+url,payload,{'x-csrf':(await user('/api/init')).json().csrf})
   assert.equal(r.statusCode,200,url)
   return r.json()
  }
  const deal=await post('orders',{chip:'apple',consent:true,mode:'buy',...await post('quote',{kind:'year',days:365}),channel:method})
  assert(deal.qr.startsWith('data:image/'))
  assert.equal((await user('/api/receipt')).json().state,'pending')
  await s.poll()
  const receipt=(await user('/api/receipt')).json()
  assert.equal(receipt.state,'issued')
  assert(receipt.code&&receipt.id===deal.number)
  await page.goto('https://localhost/success.html')
  await page.waitForLoadState('networkidle')
  assert((await page.locator('[data-field=code]').innerText()).length>10)
  await shot('03-issued-'+method)
  await post('refund',{order:deal.number,txn:deal.number.replaceAll('-','')})
  if(n&&process.argv.includes('--buttons')){
   await (await import('./qa-admin5.mjs')).exercise({page,pin,pool:z.pool,refund:deal.number})
   await page.goto('https://localhost/success.html')
  }else await s.transaction(c=>s.refund(c,deal.number))
  assert.equal((await user('/api/receipt')).json().state,'refunded')
  await page.reload()
  await page.waitForLoadState('networkidle')
  await shot('03-refund-'+method)
 }
 for(const target of ['index','terms']){
  await page.goto('https://localhost/'+target+'.html')
  await page.waitForLoadState('networkidle')
  const txt=await page.locator('body').innerText()
  assert(txt.includes(info.company)&&txt.includes(info.filing),target)
  await shot('03-'+target)
 }
 await settings();await action('暂停销售')
 assert.equal((await user('/api/init')).json().selling,false)
 await shot('04-paused')
 const send=sender('https://localhost',{...smtp,recipient:smtp.from,port:465},true,info)
 for(const type of ['授权码','登录验证码','已激活','续费成功','到期提醒','已退款']){
  await send({type,to:smtp.from,info:{time:'2027-01-01',code:'仅供演练',pin:'演练',message:'测试订单，无真实付款'}},randomUUID())
  const html=inbox.at(-1).html
  assert(html.includes(info.company)&&html.includes(info.filing))
  await page.goto('about:blank');await page.setContent(html)
  await shot('05-'+type)
 }
 if(process.argv.includes('--buttons'))await (await import('./qa-admin5.mjs')).exercise({page,pin,shot,pool:z.pool,admin,settings,action})
}finally{await b.close();await app.close();await z.done()}
