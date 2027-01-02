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
 const {s,to,done,count:countRows}=await setup(),app=api(s);t.after(async()=>{await app.close();await done()})
 await s.transaction(c=>s.provision(c,to))
 const req=visitor(app)
 const groups:[number[],number[]]=[[],[]]
 const addresses=[to,'unlisted'+'@'+'example.invalid']
 for(let i=0;i<12;i++)for(const k of i%2?[1,0]:[0,1]){
  const begin=performance.now()
  const reply=await req('pin',{email:addresses[k]})
  const elapsed=performance.now()-begin
  if(!i)a.deepEqual(reply,{code:200,body:{ok:true}})
  else{
   const remaining=reply.body.waitSeconds
   a.ok(Number.isInteger(remaining)&&remaining>0&&remaining<=60)
   a.deepEqual(reply,{code:200,body:{ok:false,waitSeconds:remaining}})
  }
  a.ok(elapsed>=148)
  groups[k].push(elapsed)
 }
 a.equal(await countRows('sends'),2)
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
 await z.pool.query("insert into orders (id,days,amount,channel,state,receipt,annual,agreement) select gen_random_uuid(),365,20000,'manual','expired',gen_random_uuid()::text,20000,'QA' from generate_series(1,201)")
 a.ok((await admin('dashboard')).body.orders.some((r:any)=>r.id===o.id),'最近 200 条以外的待处理订单也必须可见')
 await z.pool.query("delete from orders where agreement='QA' and state='expired'")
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
 const late=await s.transaction(c=>s.create(c,{kind:'year',days:365},lic))
 await z.pool.query("update licenses set status='disabled' where id=$1",[lic])
 await z.pool.query('update admins set last_step=null')
 const held=await admin('action',{...action,id:late.order,txn:id(),pin:pin()})
 a.equal(held.body.ok,false)
 a.equal((await z.pool.query('select state from orders where id=$1',[late.order])).rows[0].state,'review')
 a.equal((await z.pool.query("select action from audit where ref=$1",[late.order])).rows[0].action,'grant-failed')
})

async function localAdmin(t:import('node:test').TestContext,trial=false){
 const z=await setup()
 z.s.cfg.experience=trial
 const app=api(z.s)
 t.after(async()=>{await app.close();await z.done()})
 const token=await setupToken(z.s),admin=visitor(app,true),password=id()
 a.equal((await admin('setup',{token})).code,200)
 const synthetic=Buffer.from(z.s.v.open('otp',(await z.pool.query('select seed from admins')).rows[0].seed),'base64url')
 async function nextPin(){
  // 各请求在独立测试库内模拟下一段动态码周期，不改变产品限额。
  await z.pool.query('update admins set last_step=null')
  return totp(synthetic,Math.floor(Date.now()/30000))
 }
 a.equal((await admin('setup',{token,password,pin:await nextPin()})).code,200)
 const action=async(action:string,extra:Record<string,unknown>)=>admin('action',{action,reason:'本地验收',pin:await nextPin(),...extra})
 return {...z,app,admin,password,nextPin,action}
}
test('独立后台会话重新登录、停用恢复和模块修改留下审计',async t=>{
 const {app,s,pool,to,count,action,nextPin,password}=await localAdmin(t)
 const admin=visitor(app,true)
 a.equal((await admin('login',{password:'unrelated',pin:await nextPin()})).code,403)
 a.equal((await admin('login',{password,pin:await nextPin()})).code,200)
 a.equal((await admin('dashboard')).code,200)
 a.equal((await admin('logout',{})).code,200)
 a.equal((await admin('dashboard')).code,401)
 const {lic}=await s.transaction(c=>s.provision(c,to))
 const row=async()=>(await pool.query('select status,features,seq from licenses where id=$1',[lic])).rows[0]
 const start=Number((await row()).seq)
 a.equal((await action('disable',{id:lic})).code,200)
 a.equal((await row()).status,'disabled')
 a.equal((await action('restore',{id:lic})).code,200)
 a.equal((await row()).status,'active')
 a.equal((await action('features',{id:lic,features:['unexpected']})).code,400)
 a.equal((await action('features',{id:lic,features:['cn_stock']})).code,200)
 a.deepEqual((await row()).features,['cn_stock'])
 a.ok(Number((await row()).seq)>start)
 a.equal(await count('audit'),3)
})
test('邮件更换和补寄不换码，重置后旧码作废，审计不存码',async t=>{
 const {s,pool,to,count,action}=await localAdmin(t)
 const {lic}=await s.transaction(c=>s.provision(c,to))
 const current=async()=>(await pool.query('select code_hash,email_hash from licenses where id=$1',[lic])).rows[0]
 const old=await current(),email='new'+'@'+'example.invalid'
 a.equal((await action('email',{email,id:lic})).code,200)
 a.equal((await current()).email_hash,s.emailId(email))
 a.equal((await action('resend',{id:lic})).code,200)
 a.ok((await current()).code_hash===old.code_hash)
 a.equal((await action('rotate',{id:lic})).code,200)
 a.ok((await current()).code_hash!==old.code_hash)
 a.equal(await count('mail'),4)
 a.equal(await count('audit'),3)
 const audit=JSON.stringify((await pool.query('select * from audit')).rows)
 a.ok(!audit.includes(email)&&!audit.includes(old.code_hash))
})
test('后台草稿不能发布未核验的版本，撤回后保持不可下载',async t=>{
 const {action,pool}=await localAdmin(t)
 const version='3.0.2'
 a.equal((await action('draft',{version,notes:'模拟版本',security:true})).code,200)
 a.equal((await action('publish',{version,scope:'all'})).code,400)
 a.equal((await action('withdraw',{version})).code,200)
 a.equal((await pool.query('select scope from releases where version=$1',[version])).rows[0].scope,'withdrawn')
})
test('体验服务只允许后台操作，五分钟演示可恢复原始年卡日期',async t=>{
 const {admin,app,s,pool,checkout}=await localAdmin(t,true)
 const stranger=visitor(app,true)
 for(const path of ['action','trial'])a.equal((await stranger(path,{action:'mail'})).code,401)
 const {o,p,sig}=await checkout()
 await s.accept(p,sig)
 const lic=(await pool.query('select lic from orders where id=$1',[o.order])).rows[0].lic
 await pool.query('create table if not exists trial_codes(slot text primary key,lic uuid unique references licenses,original timestamptz)')
 await pool.query("insert into trial_codes(slot,lic) values('annual',$1)",[lic])
 a.equal((await admin('trial',{action:'expire'})).code,400)
 await pool.query('update licenses set activated=now() where id=$1',[lic])
 await s.transaction(c=>s.recalc(c,lic))
 const deadline=async()=>+(await pool.query('select expires_at from licenses where id=$1',[lic])).rows[0].expires_at
 const before=await deadline()
 a.equal((await admin('trial',{action:'expire'})).code,200)
 a.ok(Math.abs(await deadline()-Date.now()-300000)<5000)
 a.equal((await admin('trial',{action:'restore'})).code,200)
 a.equal(await deadline(),before)
 a.ok(Array.isArray((await admin('trial',{action:'mail'})).body.messages))
})

test('G16–18 后台先查会话，原因只收普通文本，过期不允许读取或修改',async t=>{
 const {app,pool,admin,count,action,s,to}=await localAdmin(t,true)
 const {lic}=await s.transaction(c=>s.provision(c,to))
 for(const reason of ['<em>格式</em>','无效\n原因','A'.repeat(181)]){
  a.equal((await action('disable',{id:lic,reason})).code,400)
 }
 a.equal(await count('audit'),0)
 await pool.query("update sessions set expires=now()-interval '2 seconds' where admin")
 for(const client of [admin,visitor(app,true)]){
  a.equal((await client('dashboard')).code,401)
  a.equal((await client('trial',{action:'mail'})).code,401)
  a.equal((await client('action',{action:'disable',id:lic,reason:'未授权请求'})).code,401)
 }
 a.equal(await count('audit'),0)
 a.equal(await count("licenses where status='active'"),1)
})

import {siteApp} from '../src/site.ts'
test('后台七页要求有效会话，退出后和伪造的会话均不得进入',async t=>{
 const z=await setup(),app=siteApp(z.s)
 t.after(async()=>{await app.close();await z.done()})
 for(const name of ['overview','orders','list','detail','release','settings','audit'])for(const suffix of ['','.html']){
  const r=await app.inject({url:'/admin/'+name+suffix,headers:{host:'admin.localhost'},cookies:{'__Host-session':'not-a-session'}})
  a.equal(r.statusCode,302)
  a.equal(r.headers.location,'/admin/adminlogin')
 }
 const r=await app.inject({url:'/does-not-exist',headers:{host:'localhost'}})
 a.equal(r.statusCode,404);a.match(r.body,/404/)
})

test('3-8 客服接受官网生成的订单号与数字交易单号，拒绝标签',async t=>{
 const z=await setup(),s=store({...z.s.cfg,contact:'help@example.invalid',channel:manual}),app=api(s)
 t.after(async()=>{await app.close();await z.done()})
 const user=visitor(app)
 const order=await user('orders',{mode:'buy',...s.terms({kind:'year',days:365}),chip:'apple',consent:true})
 a.equal(order.code,200)
 const ask=(number:string)=>user('support',{topic:0,mail:'buyer@example.invalid',order:number,message:'请核对这笔订单的状态。'})
 a.equal((await ask(order.body.number)).code,200)
 a.equal((await ask('2027010111223344556677889900')).code,200)
 a.equal((await ask('<b>123</b>')).code,400)
})

test('延长授权要求有效动态码和原因，保留设备，不给永久和未激活授权加时',async t=>{
 const {admin,action,s,pool,to}=await localAdmin(t)
 const {lic}=await s.transaction(c=>s.provision(c,to))
 const add=(days:number)=>action('extend',{id:lic,days})
 a.equal((await add(7)).code,409)
 await pool.query("update licenses set activated=now(),expires_at=now()+interval '7 days' where id=$1",[lic])
 await pool.query("insert into devices(lic,dev,pub,model,version,os) values($1,'fake-device','test-only','测试机','0.17.1','Mac')",[lic])
 const snapshot=async()=>(await pool.query('select expires_at,seq,dev from licenses l join devices d on l.id=d.lic where id=$1',[lic])).rows[0]
 const before=await snapshot()
 a.notEqual((await admin('action',{id:lic,action:'extend',reason:'补足天数',days:1,pin:'bad'})).code,200)
 a.equal((await action('extend',{id:lic,days:7,reason:''})).code,400)
 for(const days of [0,0.5,-1,3651])a.equal((await add(days)).code,400)
 a.deepEqual(await snapshot(),before)
 a.equal((await add(7)).code,200)
 const after=await snapshot()
 a.equal(+after.expires_at-+before.expires_at,7*86400000)
 a.equal(after.dev,before.dev)
 a.equal(+after.seq,+before.seq+1)
 a.match((await pool.query("select reason from audit where action='extend' and ref=$1",[lic])).rows[0].reason,/7 天.*本地验收/)
})
test('永久授权禁止延长',async t=>{
 const {action,s,pool,to}=await localAdmin(t)
 const {lic}=await s.transaction(c=>s.provision(c,to))
 await pool.query("update licenses set perpetual=true,activated=now(),expires_at=null where id=$1",[lic])
 a.equal((await action('extend',{id:lic,days:7})).code,409)
})
