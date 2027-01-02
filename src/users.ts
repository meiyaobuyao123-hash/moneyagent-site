import {guest,config,updateSales} from './sales.ts'
import {bj,rules} from './terms.ts'
import {randomInt,randomBytes,randomUUID,createHmac,argon2} from 'node:crypto'
import type {FastifyInstance,FastifyRequest,FastifyReply} from 'fastify'
import {setTimeout as wait} from 'node:timers/promises'
import {cnDay,display,id,issue,nextYear,visible} from './core.ts'
import {one,check,eq,email,uuid,type Store,type Tx} from './store.ts'
const mask=(x:string)=>x.replace(/^(.).*@/,'$1***@')
const sessionKey='__Host-session'
function password(value:string,salt:string){
 return new Promise<string>((resolve,reject)=>argon2('argon2id',{message:value,nonce:Buffer.from(salt,'base64url'),parallelism:1,memory:65536,passes:3,tagLength:32},(err,b)=>err?reject(err):resolve(b.toString('base64url'))))
}
export function totp(seed:Buffer,step:number){
 const time=Buffer.alloc(8);time.writeBigUInt64BE(BigInt(step))
 const h=createHmac('sha1',seed).update(time).digest()
 return ((h.readUInt32BE(h[19]&15)&0x7fffffff)%1000000).toString().padStart(6,'0')
}
export function base32(buf:Buffer){
 const bits=Array.from(buf,x=>x.toString(2).padStart(8,'0')).join('')
 return bits.match(/.{1,5}/g)!.map(x=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(x.padEnd(5,'0'),2)]).join('')
}
export async function setupToken(s:Store,minutes=15){
 const token=id()
 const result=await s.cfg.pool.query("insert into admins(id,setup,expires) values(1,$1,now()+$2*interval '1 minute') on conflict(id) do update set setup=excluded.setup,seed=null,expires=excluded.expires where admins.pass is null returning id",[s.v.mac('setup',token),minutes])
 check(result.rowCount===1,'已经初始化')
 return token
}
const safeReason=(s:string)=>typeof s==='string'&&s.trim().length>=2&&s.length<=180&&!/[<>\x00-\x1f@]|MA-|[A-Za-z0-9]{16}/i.test(s)
export function safeQuestion(value:unknown){
 if(typeof value!=='string'||value.trim().length<4||value.length>1000)return false
 const normalized=value.normalize('NFKC')
 return !/(?:private[ _-]?key|api[ _-]?key|secret|助记词|私钥|sk-|seed phrase|MA-(?:\w{4}-){3}|[a-z0-9_+/=-]{24,}|(?:\b[a-z]{2,10}\s+){11}[a-z]{2,10}|(?:\p{Script=Han}\s+){11}\p{Script=Han}|[\x00-\x08\x0b\x0c\x0e-\x1f])/iu.test(normalized)
}
export function users(app:FastifyInstance,s:Store){
 const {v,cfg}=s
 const token=(r:FastifyRequest)=>v.mac('session',r.cookies[sessionKey]||'')
 const signIn=async(c:Tx,rep:FastifyReply,owner:string,admin=false,trial:string|null=null)=>{
  const key=id(),duration=admin?1800:86400
  await c.query("insert into sessions(id,owner,admin,expires,trial_id) values($1,$2,$3,now()+$4*interval '1 second',$5)",[v.mac('session',key),owner,admin,duration,trial])
  rep.setCookie(sessionKey,key,{path:'/',httpOnly:true,secure:true,sameSite:'lax',maxAge:admin?undefined:duration})
  return {ok:true}
 }
 const session=async(c:Tx,r:FastifyRequest,admin=false)=>{
  const x=await one(c,"select *,now()-verified<interval '10 minutes' as fresh from sessions where id=$1 and admin=$2 and expires>now() for update",[token(r),admin])
  check(x&&x.trial_id===guest(r),'请登录后再试。',401)

  if(admin)await c.query("update sessions set expires=now()+interval '30 minutes' where id=$1",[x.id])
  return x.owner
 }
 for(const route of ['/api/logout','/admin/api/logout'])app.post(route,async(r,rep)=>{
  await cfg.pool.query('delete from sessions where id=$1',[token(r)])
  rep.clearCookie(sessionKey,{path:'/',secure:true,httpOnly:true,sameSite:'lax'});return {ok:true}
 })
 app.post('/api/pin',{config:{rateLimit:{max:cfg.dynamic?12:180,timeWindow:60000}}},async r=>{
  const trial=guest(r)
  check(!cfg.dynamic||trial||(await config(s)).login,'登录暂未开放，可凭授权码激活。',403)
  let shown:string|undefined
  const begin=Date.now(),address=email((r.body as any)?.email),owner=s.emailId(address,trial)
  const waitSeconds=await s.transaction(async c=>{
   await c.query('select pg_advisory_xact_lock(hashtext($1))',[owner])
   const n=await one(c,"select ceil(extract(epoch from greatest(max(at)+interval '60 seconds',case when count(*)>=5 then min(at)+interval '1 hour' end)-now())) as remaining from sends where owner=$1 and at>now()-interval '1 hour'",[owner])
   if(+n.remaining>0)return Number(n.remaining)
   const pin=randomInt(1000000).toString().padStart(6,'0')
   await c.query('insert into sends(owner) values($1)',[owner])
   await c.query("insert into pins(owner,digest,expires) values($1,$2,now()+interval '10 minutes') on conflict(owner) do update set tries=0,expires=excluded.expires,digest=excluded.digest",[owner,v.mac('pin/'+owner,pin)])
   if(trial)shown=pin;else await s.mail(c,address,'登录验证码',{pin})
   return 0
  })
  await wait(Math.max(0,150-Date.now()+begin))
  return waitSeconds?{ok:false,waitSeconds}:{ok:true,trialPin:shown}
 })
 app.post('/api/login',async(r,rep)=>{
  const b=r.body as any,owner=s.emailId(b.email,guest(r))
  const ok=await s.transaction(async c=>{
   const p=await one(c,'select * from pins where owner=$1 and expires>now() and tries<5 for update',[owner])
   if(!p)return null
   if(!/^\d{6}$/.test(b.pin)||!eq(p.digest,v.mac('pin/'+owner,String(b.pin)))){
    await c.query('update pins set tries=tries+1 where owner=$1',[owner]);return null
   }
   await c.query('delete from pins where owner=$1',[owner])
   await c.query('insert into accounts values($1,$2) on conflict do nothing',[owner,v.seal('email',email(b.email))])
   return signIn(c,rep,owner,false,guest(r))
  })
  check(ok,'验证码无效或已过期，请重新发送。',403);return ok
 })
 async function rows(c:Tx,owner?:string){
  const result=await c.query(`select l.*,d.model,d.seen,d.version,
  (select json_agg(json_build_object('id',id,'days',days,'amount',amount,'paid',paid,'state',state) order by paid)
   from orders where lic=l.id) history from licenses l left join devices d on d.lic=l.id
   where (($1::text is null and l.trial_id is null) or l.email_hash=$1) order by l.created desc`,[owner||null])
  return result.rows.map(x=>({id:x.id,mail:x.email?mask(v.open('email',x.email)):'—',suffix:x.suffix,status:x.status,until:bj(x.expires_at),model:x.model,seen:bj(x.seen),version:x.version,features:x.features,start:bj(x.activated),history:x.history||[],orderId:x.history?.[0]?.id,order:(x.history||[]).map((a:any)=>a.days+' 天，¥'+a.amount/100).join(' / ')}))
 }
 app.get('/api/licenses',r=>s.transaction(async c=>{
  const items=await rows(c,await session(c,r))
  return {items,mail:items[0]?.mail||''}
 }))
 app.post('/api/save',r=>s.transaction(async c=>{
  const owner=await session(c,r)
  const l=await s.lookup(c,(r.body as any).code,guest(r))
  check(!l.email_hash||l.email_hash===owner,'授权码已存入另一个账户，请联系客服。',409)
  if(!l.email_hash){
   const {address}=await one(c,'select address from accounts where owner=$1',[owner])
   await c.query('update licenses set email_hash=$2,email=$3 where id=$1',[l.id,owner,address])
   if(!guest(r))await s.mail(c,v.open('email',address),'授权码',{code:display(v.open('license/'+l.id,l.sealed)),until:bj(l.expires_at)})
  }
  return {ok:true}
 }))
 app.post('/api/reveal',r=>s.transaction(async c=>{
  const owner=await session(c,r),b=r.body as any
  check(uuid(b.lic));const l=await one(c,'select * from licenses where id=$1 and email_hash=$2',[b.lic,owner])
  check(l,'未找到授权',404)
  return {code:display(v.open('license/'+l.id,l.sealed))}
 }))
 async function second(c:Tx,x:any,pin:string){
  const now=Math.floor(Date.now()/30000)
  check(x?.seed&&now>Number(x.last_step||0)&&eq(totp(Buffer.from(v.open('otp',x.seed),'base64url'),now),pin),'请使用新的动态验证码。',403)
  await c.query('update admins set last_step=$1 where id=1',[now])
 }
 app.post('/api/support',{config:{rateLimit:{max:3,timeWindow:600000}}},async r=>{
  const contact=cfg.dynamic?(await config(s)).contact:cfg.contact,b=r.body as any
  check(b&&Number.isInteger(b.topic)&&b.topic>=0&&b.topic<4)
  const address=email(b.mail)
  check(typeof b.order==='string'&&(uuid(b.order)||/^(?:[0-9][0-9-]{0,31})?$/.test(b.order)),'请填写官网订单号或付款交易单号，也可以留空。')
  check(safeQuestion(b.message)&&!/[a-z0-9_-]{24,}/i.test(address),'请描述问题，移除疑似密钥、私钥或助记词的内容后再提交。')
  const topic=['付款与授权','安装与更新','策略与交易','其他'][b.topic]
  await s.transaction(async c=>{
   const message=[topic,address,b.order,b.message].join('\n'),ref=randomUUID()
   await c.query('insert into support_inbox(id,payload) values($1,$2)',[ref,v.seal('support/'+ref,message)])
   if(contact&&!guest(r))await s.mail(c,email(contact),'客服问题',{message})
  })
  return {ok:true}
 })
 const tight={config:{rateLimit:{max:8,timeWindow:60000}}}
 app.post('/admin/api/setup',tight,async(r,rep)=>s.transaction(async c=>{
  const b=r.body as any,x=await one(c,'select * from admins where id=1 and pass is null and expires>now() for update')
  check(x&&typeof b.token==='string'&&eq(x.setup,v.mac('setup',b.token)),'链接无效或已过期',403)
  if(!x.seed){
   const seed=randomBytes(20)
   await c.query('update admins set seed=$1 where id=1',[v.seal('otp',seed.toString('base64url'))])
   return {secret:base32(seed)}
  }
  check(typeof b.password==='string'&&b.password.length>=15&&b.password.length<=128,'密码需 15 至 128 位。')
  await second(c,x,b.pin)
  const salt=id()
  await c.query('update admins set pass=$1,setup=null,expires=null where id=1',[salt+'.'+await password(b.password,salt)])
  return signIn(c,rep,'owner',true)
 }))
 if(cfg.dynamic){
  app.get('/admin/api/sales',r=>s.transaction(async c=>{
   await session(c,r,true)
   const items=(await c.query('select * from support_inbox order by received desc limit 100')).rows
   const state=await one(c,'select company,contact,filing,manual,selling,smtp is not null as login,modified,array(select name from pay_channels order by name) as channels from sales_config where id=1')
   return {...state,messages:items.map(i=>({at:bj(i.received),body:v.open('support/'+i.id,i.payload)}))}
  }))
  app.post('/admin/api/sales',tight,r=>s.transaction(async c=>{
   await session(c,r,true)
   const b=r.body as any
   await second(c,await one(c,'select * from admins where id=1 for update'),b.pin)
   return updateSales(s,c,b)
  }))
 }
 app.post('/admin/api/login',tight,async(r,rep)=>s.transaction(async c=>{
  const bucket=v.mac('admin-ip',r.ip)
  await c.query('select pg_advisory_xact_lock(hashtext($1))',[bucket])
  check(!await one(c,'select 1 from security_failures where bucket=$1 and attempts>=5 and until_ts>now()',[bucket]),'登录已锁定，请在 15 分钟后重试。',429)
  const x=await one(c,'select * from admins where id=1 and pass is not null for update'),b=r.body as any
  try{
   check(x&&typeof b?.password==='string'&&b.password.length<=128,'登录失败。',403)
   const [salt,hash]=x.pass.split('.')
   check(eq(await password(b.password,salt),hash),'登录失败。',403)
   await second(c,x,b.pin)
  }catch{
   const failed=await one(c,"insert into security_failures values($1,1,now()+interval '15 minutes') on conflict(bucket) do update set attempts=case when security_failures.until_ts<=now() then 1 else security_failures.attempts+1 end,until_ts=excluded.until_ts returning attempts",[bucket])
   if(failed.attempts>=5)await c.query("insert into attention(ref,why) values($1,'后台连续登录失败，来源已锁定 15 分钟') on conflict do nothing",[randomUUID()])
   rep.code(403);return {error:'登录失败。'}
  }
  await c.query('delete from security_failures where bucket=$1',[bucket])
  return signIn(c,rep,'owner',true)
 }))
 if(s.cfg.experience&&!s.cfg.prod){
  app.post('/admin/api/trial',r=>s.transaction(async c=>{
   await session(c,r,true)
   const cmd=(r.body as any)?.action
   check(['expire','restore','mail'].includes(cmd))
   if(cmd==='mail')return {messages:(await c.query("select id,payload from mail where sent is null order by send_at desc limit 10")).rows.map(m=>{
    const x=JSON.parse(v.open('mail/'+m.id,m.payload))
    return {type:x.type,to:mask(x.to),fields:x.info}
   })}
   const t=await one(c,"select * from trial_codes where slot='annual' for update")
   const l=await one(c,'select * from licenses where id=$1 for update',[t.lic])
   check(l?.activated,'请先激活体验年卡。')
   if(cmd==='expire'){
    await c.query('update trial_codes set original=coalesce(original,$1) where lic=$2',[l.expires_at,t.lic])
    await c.query("update licenses set expires_at=now()+interval '5 minutes' where id=$1",[t.lic])
   }else{
    await s.recalc(c,t.lic)
    await c.query('update trial_codes set original=null where lic=$1',[t.lic])
   }
   return {ok:true}
  }))
 }
 app.get('/admin/api/dashboard' ,r=>s.transaction(async c=>{
  await session(c,r,true)
  const get=async(sql:string)=>(await c.query(sql)).rows
  const items=await rows(c)
  const stats=await one(c,"select count(*) filter(where l.created>=date_trunc('day',now(),'Asia/Shanghai')) sold, count(*) filter(where model is not null) bound,count(*) filter(where model is null) idle,count(*) filter(where seen>=date_trunc('day',now(),'Asia/Shanghai')) checked from licenses l left join devices d on d.lic=l.id where l.trial_id is null")
  return {dynamic:cfg.dynamic,experience:s.cfg.experience&&!s.cfg.prod,items,terms:await get("select case days when 365 then '一年' when 7 then '7 天' when 3 then '3 天' else '自定义' end as label,count(*) n from orders where trial_id is null and paid>=date_trunc('day',now(),'Asia/Shanghai')-interval '29 days' group by 1"),versions:await get("select version,count(*) n from devices where lic in (select id from licenses where trial_id is null) group by version order by n desc"),stats:Object.values(stats),total:items.length,
   daily:await get("select to_char(day at time zone 'Asia/Shanghai','MM-DD') as day, (select count(*) from orders where trial_id is null and paid>=day and paid<day+interval '1 day') n from generate_series(date_trunc('day',now(),'Asia/Shanghai')-interval '29 days',date_trunc('day',now(),'Asia/Shanghai'),interval '1 day') day"),
   attention:await get("select why,at,ref from attention order by at desc limit 40"),
   orders:await get(`select id,state,amount,created,lic,channel,renew,txn,refund_request,days from orders
    where state in ('pending','review','paid') or (refund_request is not null and state='issued')
    or id in (select id from orders order by created desc,id limit 200)
    order by created desc,id`),
   audit:await get('select action,ref,reason,at from audit order by id desc limit 200'),
   releases:await get("select version,scope,issued,security,approved,notes,(select count(*) from devices d where d.version=r.version)||' 台' installs from releases r order by issued desc,string_to_array(version,'.')::int[] desc")}
 }))
 app.post('/admin/api/action',tight,async r=>s.transaction(async c=>{
  await session(c,r,true)
  const b=r.body as any
  check(safeReason(b.reason),'请填写不含敏感内容的原因。')
  await second(c,await one(c,'select * from admins where id=1 for update'),b.pin)
  let ref=b.id,ok=true
  if(b.action==='grant'){
   ok=(await s.grant(c,ref,b))==='issued'
  }else if(b.action==='issue'){
   const to=email(b.email)
   check(b.amount==null||Number.isSafeInteger(b.amount)&&b.amount>=0&&b.amount<2147483647)
   let remaining:number|null=null
   if(b.replaces){
    check(uuid(b.replaces),'请填写停用的原授权编号')
    const old=await one(c,"select expires_at from licenses where id=$1 and status='disabled' and not perpetual and expires_at>now() for update",[b.replaces])
    check(old&&!await one(c,'select 1 from orders where replaced=$1',[b.replaces]),'原授权不能补发或已经补发。',409)
    remaining=+old.expires_at-Date.now()
    check(remaining>0&&!b.amount,'补发不能重复收费。')
   }
   const order=randomUUID()
   ref=(await s.provision(c,to,{order,price:b.amount==null?'—':'¥'+(b.amount/100).toFixed(2)})).lic
   await c.query("insert into orders(id,receipt,amount,channel,state,lic,paid,annual,days,agreement) values($1,$2,$3,'manual','issued',$4,now(),$5,365,$6)",[order,id(),b.amount||0,ref,cfg.price,rules.agreement])
   if(remaining!==null)await c.query('update orders set replaced=$1,remaining_ms=$2,days=$3 where id=$4',[b.replaces,remaining,Math.max(1,Math.ceil(remaining/86400000)),order])
  }else if(['publish','withdraw','draft'].includes(b.action)){
   check(typeof b.version==='string'&&/^\d+\.\d+\.\d+$/.test(b.version))
   ref=b.version
   const scope=b.action==='withdraw'?'withdrawn':b.action==='draft'?'draft':b.scope
   check(['draft','self','10','50','all','withdrawn'].includes(scope))
   if(scope==='draft')await c.query("insert into releases(version,notes,scope,security) values($1,$2,'draft',$3) on conflict(version) do update set notes=excluded.notes,security=excluded.security where releases.scope='draft' and not releases.approved",[ref,String(b.notes||'').slice(0,4000),b.security===true])
   else check(await one(c,"update releases set scope=$2,changed=now() where version=$1 and (approved and signature is not null or $2='withdrawn') returning version",[ref,scope]),'版本不存在或未核验签名，无法发布。')
  }else{
   check(uuid(ref))
   if(b.action==='refund')ok=await s.refund(c,ref,b)
   else{
    const l=await one(c,'select * from licenses where id=$1 for update',[ref]);check(l,'没有此授权')
    const to=l.email?v.open('email',l.email):''
    switch(b.action){
     case 'disable':case 'restore':
      if(b.action==='restore')check(!await one(c,'select 1 from orders where replaced=$1',[ref]),'已经补发，不能重复恢复。',409)
      check(l.status!=='refunded','退款后不能恢复。')
      await c.query('update licenses set status=$2,seq=seq+1 where id=$1',[ref,b.action==='disable'?'disabled':'active']);break
     case 'extend':{
      check(l.status==='active'&&!l.perpetual&&l.activated&&l.expires_at&&!l.trial_id,'仅可延长已激活的定期授权。',409)
      check(Number.isSafeInteger(b.days)&&b.days>=1&&b.days<=3650,'请填写 1 至 3650 个整天。')
      // Immutable duration event. Replaying paid periods after a renewal must retain this grant.
      await c.query("insert into events(ref,kind) values($1,$2)",[ref,'license-days/'+b.days])
      await c.query("update licenses set expires_at=greatest(expires_at,now())+$2::int*interval '24 hours',seq=seq+1 where id=$1",[ref,b.days])
      b.reason='延长 '+b.days+' 天 · '+b.reason.trim()
      break
     }
     case 'features':check(Array.isArray(b.features)&&b.features.every((k:string)=>['binance','cn_stock','futu'].includes(k)));await c.query('update licenses set features=$2 where id=$1',[ref,b.features]);break
     case 'email':{
      const target=email(b.email)
      await c.query('update licenses set email=$2,email_hash=$3 where id=$1',[ref,v.seal('email',target),s.emailId(target)])
      await s.mail(c,target,'授权码',{code:display(v.open('license/'+ref,l.sealed))});break
     }
     case 'rotate':{
      check(to,'请先核对收件邮箱。')
      const x=issue()
      await c.query('update licenses set code_hash=$2,sealed=$3,suffix=$4 where id=$1',[ref,v.mac('code',x),v.seal('license/'+ref,x),x.slice(-4)])
      await s.mail(c,to,'授权码',{code:display(x),until:bj(l.expires_at)});break
     }
     case 'resend':check(to);await s.mail(c,to,'授权码',{code:display(v.open('license/'+ref,l.sealed)),until:bj(l.expires_at)});break
     default:check(false,'不支持此操作。')
    }
   }
  }
  await c.query("insert into audit(action,ref,reason) values($1,$2,$3)",[b.action+(ok?'':'-failed'),ref,b.reason])
  return {ok}
 }))
}
