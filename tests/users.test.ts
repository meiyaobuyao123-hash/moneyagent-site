import {test} from 'node:test'
import a from 'node:assert/strict'
import {setup} from './db.ts'
import {manual,store} from '../src/store.ts'
import {api} from '../src/api.ts'
import {setupToken,totp,base32} from '../src/users.ts'
import {deliver} from '../src/mail.ts'
import {id} from '../src/core.ts'
import {randomBytes} from 'node:crypto'
export function visitor(app:ReturnType<typeof api>,admin=false){
 const host=admin?'admin.localhost':'localhost',prefix=admin?'/admin/api/':'/api/'
 const cookies:Record<string,string>={}
 async function req(path:string,data?:any){
  const headers:Record<string,string>={host,origin:'https://'+host}
  if(data)headers['x-csrf']=(await req('init')).body.csrf
  const r=await app.inject({method:data?'POST':'GET',url:prefix+path,headers,cookies,payload:data})
  for(const k of r.cookies)cookies[k.name]=k.value
  return {code:r.statusCode,body:r.json() as any}
 }
 return req
}
test('G11 有无授权的请求状态、内容和计时对照',async t=>{
 const {s,to,done}=await setup(),app=api(s);t.after(async()=>{await app.close();await done()})
 await s.transaction(c=>s.provision(c,to))
 const req=visitor(app)
 const groups:[number[],number[]]=[[],[]]
 const addresses=[to,'unlisted'+'@'+'example.invalid']
 for(let i=0;i<12;i++)for(const k of i%2?[1,0]:[0,1]){
  const begin=performance.now()
  const reply=await req('pin',{email:addresses[k]})
  const elapsed=performance.now()-begin
  a.deepEqual(reply,{code:200,body:{ok:true}})
  a.ok(elapsed>=148)
  groups[k].push(elapsed)
 }
 const medians=groups.map(g=>g.sort((x,y)=>x-y)[6])
 t.diagnostic('G11 ms ordered and absent '+medians.map(x=>x.toFixed(1)).join(' / '))
 a.ok(Math.abs(medians[0]-medians[1])<10)
})
test('邮箱一次性登录、重复与过期、跨账号拒绝、十分钟停用',async t=>{
 const {s,pool,to,done,count}=await setup(),app=api(s);t.after(async()=>{await app.close();await done()})
 const r=visitor(app),other=visitor(app)
 const me=await s.transaction(c=>s.provision(c,to)),theirs=await s.transaction(c=>s.provision(c,'other'+'@'+'example.invalid'))
 a.deepEqual((await r('pin',{email:to})).body,(await other('pin',{email:'unused'+'@'+'example.invalid'})).body)
 await r('pin',{email:to});a.equal(await count('sends'),2)
 let pin=''
 while(await deliver(s,async msg=>{if(msg.to===to&&msg.info.pin)pin=msg.info.pin})){}
 a.equal(pin.length,6)
 a.equal((await r('login',{pin,email:to})).code,200)
 a.equal((await other('login',{pin,email:to})).code,403)
 a.equal((await other('licenses')).code,401)
 a.equal((await r('licenses')).body.items.length,1)
 a.equal((await r('reveal',{lic:theirs.lic})).code,404)
 a.equal((await r('reveal',{lic:me.lic})).code,200)
 const code=(await r('reveal',{lic:me.lic})).body.code
 a.equal((await r('orders',{mode:'renew',code,chip:'apple',consent:true,...s.terms({kind:'year',days:365})})).code,200)
 a.equal((await r('save',{code})).code,200)
 await r('logout',{});a.equal((await r('licenses')).code,401)
 await pool.query("update sends set at=now()-interval '70 seconds'")
 await r('pin',{email:to})
 let pin2=''
 await deliver(s,async msg=>{pin2=msg.info.pin})
 for(let i=0;i<5;i++)a.equal((await r('login',{email:to,pin:'wrong'})).code,403)
 a.equal((await r('login',{email:to,pin:pin2})).code,403)
})
test('后台首次设置、动态码和会话独立、审计禁止修改',async t=>{
 const {s,pool,to,done,count}=await setup(),app=api(s);t.after(async()=>{await app.close();await done()})
 const admin=visitor(app,true),token=await setupToken(s),password=id()
 a.equal((await admin('dashboard')).code,401)
 const init=await admin('setup',{token})
 a.equal(init.code,200)
 const seed=Buffer.from(s.v.open('otp',(await pool.query('select seed from admins')).rows[0].seed),'base64url')
 a.ok(base32(seed)===init.body.secret)
 const pin=totp(seed,Math.floor(Date.now()/30000))
 a.equal((await admin('setup',{token,password,pin})).code,200)
 await a.rejects(setupToken(s))
 a.equal((await admin('dashboard')).code,200)
 const b={action:'issue',email:to,reason:'测试补发'}
 a.equal((await admin('action',{...b,reason:'<b>伪造</b>'})).code,400)
 a.equal((await admin('action',b)).code,403)
 await pool.query('update admins set last_step=null')
 a.equal((await admin('action',{...b,pin:totp(seed,Math.floor(Date.now()/30000))})).code,200)
 a.equal(await count('audit'),1);a.equal(await count('licenses'),1)
 const prior=(await pool.query("update licenses set status='disabled',activated=now()-interval '1 day',expires_at=now()+interval '7 days' returning id")).rows[0].id
 const grant=async()=>{await pool.query('update admins set last_step=null');return admin('action',{...b,replaces:prior,pin:totp(seed,Math.floor(Date.now()/30000))})}
 a.equal((await grant()).code,200)
 a.equal((await grant()).code,409)
 const delta=(await pool.query("select remaining_ms from orders where replaced=$1",[prior])).rows[0].remaining_ms
 a.ok(+delta<=7*86400000&&+delta>7*86400000-10000)
 for(const q of ['delete from audit','truncate audit',"update audit set reason='a'"])await a.rejects(pool.query(q))
 await pool.query("update sessions set expires=now()-interval '1 second'")
 a.equal((await admin('dashboard')).code,401)
})
test('激活失败五次限流，设备信息限制，非法签名不生成通行证',async t=>{
 const {s,client,done,count}=await setup();t.after(done)
 const c=client()
 for(let i=0;i<5;i++)await a.rejects(c.act('bad'),/验证失败/)
 await a.rejects(c.act('bad'),/15 分钟/);a.equal(await count('devices'),0)
 await a.rejects(s.license('/api/activate',c.request('/api/activate','bad'),'different-source'),/15 分钟/)
})

test('未配置商户，按原订单发放、二次验证、重复处理和续费',async t=>{
 const z=await setup(),s=store({...z.s.cfg,contact:'值班客服',prod:true,channel:manual}),app=api(s)
 t.after(async()=>{await app.close();await z.done()})
 const user=visitor(app),admin=visitor(app,true)
 const order=await user('orders',{mode:'buy',...s.terms({kind:'year',days:365}),chip:'apple',consent:true})
 a.equal(order.code,200);a.equal(order.body.contact,'值班客服');a.equal((await user('receipt')).body.id,order.body.number)
 a.equal((await user('simulate',{})).code,404)
 a.equal((await user('pay/notify',{p:{order:order.body.number},signature:id()})).code,403)
 const token=await setupToken(s)
 await admin('setup',{token})
 const seed=Buffer.from(s.v.open('otp',(await z.pool.query('select seed from admins')).rows[0].seed),'base64url')
 const pin=()=>totp(seed,Math.floor(Date.now()/30000))
 a.equal((await admin('setup',{token,password:id(),pin:pin()})).code,200)
 await z.pool.query("update orders set created=now()-interval '1 hour'")
 await s.poll()
 const o=(await admin('dashboard')).body.orders[0]
 a.equal(o.id,order.body.number);a.equal(o.state,'pending');a.equal(o.channel,'manual')
 const action={action:'grant',id:o.id,reason:'核对原单',txn:id(),method:'wechat',amount:o.amount}
 a.equal((await admin('action',action)).code,403)
 await z.pool.query('update admins set last_step=null')
 a.equal((await admin('action',{...action,pin:pin()})).code,200)
 await z.pool.query('update admins set last_step=null')
 a.equal((await admin('action',{...action,pin:pin()})).code,409)
 a.equal(await z.count('orders'),1);a.equal(await z.count('audit'),1)
 a.equal(await z.count('licenses'),1);a.equal(await z.count('mail'),0)
 a.equal((await user('receipt')).body.state,'issued')
 const lic=(await z.pool.query('select lic from orders')).rows[0].lic
 const renew=await s.transaction(c=>s.create(c,{kind:'year',days:365},lic))
 const pair=await Promise.allSettled([1,2].map(()=>s.transaction(c=>s.grant(c,renew.order,{...action,txn:id()}))))
 a.equal(pair.filter(x=>x.status==='fulfilled').length,1)
 const txn=(await z.pool.query('select txn from orders where id=$1',[renew.order])).rows[0].txn
 const {amount}=await s.transaction(c=>s.requestRefund(c,{txn,order:renew.order}))
 const confirm=async(n:number)=>{await z.pool.query('update admins set last_step=null');return admin('action',{action:'refund',id:renew.order,reason:'渠道退款核对',refundRef:id(),amount:n,pin:pin()})}
 a.equal((await confirm(amount-1)).code,400)
 a.equal((await confirm(amount)).body.ok,true)
 a.equal((await z.pool.query('select state from orders where id=$1',[renew.order])).rows[0].state,'refunded')
 a.equal(await z.count('licenses'),1);a.equal(await z.count('mail'),0)
})
