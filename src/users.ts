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
export async function setupToken(s:Store){
 const token=id()
 const result=await s.cfg.pool.query("insert into admins(id,setup,expires) values(1,$1,now()+interval '15 minutes') on conflict(id) do update set setup=excluded.setup,seed=null,expires=excluded.expires where admins.pass is null returning id",[s.v.mac('setup',token)])
 check(result.rowCount===1,'已经初始化')
 return token
}
const safeReason=(s:string)=>typeof s==='string'&&s.trim().length>=2&&s.length<=180&&!/[<>\x00-\x1f@]|MA-|[A-Za-z0-9]{16}/i.test(s)
export function users(app:FastifyInstance,s:Store){
 const {v,cfg}=s
 const token=(r:FastifyRequest)=>v.mac('session',r.cookies[sessionKey]||'')
 const signIn=async(c:Tx,rep:FastifyReply,owner:string,admin=false)=>{
  const key=id(),duration=admin?1800:86400
  await c.query("insert into sessions(id,owner,admin,expires) values($1,$2,$3,now()+$4*interval '1 second')",[v.mac('session',key),owner,admin,duration])
  rep.setCookie(sessionKey,key,{path:'/',httpOnly:true,secure:true,sameSite:'lax',maxAge:admin?undefined:duration})
  return {ok:true}
 }
 const session=async(c:Tx,r:FastifyRequest,admin=false,recent=false)=>{
  const x=await one(c,"select *,now()-verified<interval '10 minutes' as fresh from sessions where id=$1 and admin=$2 and expires>now() for update",[token(r),admin])
  check(x,'请登录后再试。',401)
  if(recent)check(x.fresh,'请重新验证邮箱，再在 10 分钟内解绑。',401)
  if(admin)await c.query("update sessions set expires=now()+interval '30 minutes' where id=$1",[x.id])
  return x.owner
 }
 for(const route of ['/api/logout','/admin/api/logout'])app.post(route,async(r,rep)=>{
  await cfg.pool.query('delete from sessions where id=$1',[token(r)])
  rep.clearCookie(sessionKey,{path:'/',secure:true,httpOnly:true,sameSite:'lax'});return {ok:true}
 })
 app.post('/api/pin',async r=>{
  const begin=Date.now(),address=email((r.body as any)?.email),owner=s.emailId(address)
  await s.transaction(async c=>{
   await c.query('select pg_advisory_xact_lock(hashtext($1))',[owner])
   const n=await one(c,"select count(*) n,coalesce(max(at)>now()-interval '60 seconds',false) recent from sends where owner=$1 and at>now()-interval '1 hour'",[owner])
   if(n.recent||+n.n>=5)return
   const pin=randomInt(1000000).toString().padStart(6,'0')
   await c.query('insert into sends(owner) values($1)',[owner])
   await c.query("insert into pins(owner,digest,expires) values($1,$2,now()+interval '10 minutes') on conflict(owner) do update set tries=0,expires=excluded.expires,digest=excluded.digest",[owner,v.mac('pin/'+owner,pin)])
   await s.mail(c,address,'登录验证码',{pin})
  })
  await wait(Math.max(0,150-Date.now()+begin))
  return {ok:true}
 })
 app.post('/api/login',async(r,rep)=>{
  const b=r.body as any,owner=s.emailId(b.email)
  const ok=await s.transaction(async c=>{
   const p=await one(c,'select * from pins where owner=$1 and expires>now() and tries<5 for update',[owner])
   if(!p)return null
   if(!/^\d{6}$/.test(b.pin)||!eq(p.digest,v.mac('pin/'+owner,String(b.pin)))){
    await c.query('update pins set tries=tries+1 where owner=$1',[owner]);return null
   }
   await c.query('delete from pins where owner=$1',[owner])
   return signIn(c,rep,owner)
  })
  check(ok,'验证码无效或已过期，请重新发送。',403);return ok
 })
 async function rows(c:Tx,owner?:string){
  const result=await c.query("select l.id,l.status,l.suffix,l.until_day,l.email,l.created,l.features,d.model,d.seen,d.version,(select count(*) from changes where lic=l.id and action='self' and at>now()-interval '365 days') as used,(select id from orders where lic=l.id and renew is null limit 1) as order_id,(select amount from orders where lic=l.id and renew is null limit 1) amount from licenses l left join devices d on d.lic=l.id and d.unbound is null where ($1::text is null or email_hash=$1) order by l.created desc",[owner||null])
  return result.rows.map(x=>({id:x.id,mail:mask(v.open('email',x.email)),suffix:x.suffix,status:x.status,until:x.until_day,model:x.model,seen:x.seen?.toISOString(),version:x.version,features:x.features,left:Math.max(0,3-Number(x.used)),start:cnDay(+x.created),orderId:x.order_id,order:x.amount==null?'—':cnDay(+x.created)+'，¥'+(x.amount/100).toFixed(2)}))
 }
 app.get('/api/licenses',r=>s.transaction(async c=>{
  const items=await rows(c,await session(c,r))
  return {items,mail:items[0]?.mail||''}
 }))
 for(const path of ['renew','reveal','unbind-web']){
  app.post('/api/'+path,(r,rep)=>s.transaction(async c=>{
   const owner=await session(c,r,false,path==='unbind-web'),b=r.body as any
   check(uuid(b.lic));const l=await one(c,'select * from licenses where id=$1 and email_hash=$2 for update',[b.lic,owner])
   check(l,'未找到授权',404)
   if(path==='reveal')return {code:display(v.open('license/'+l.id,l.sealed))}
   if(path==='renew'){
    check(b.consent===true&&b.chip==='apple')
    const o=await s.create(c,v.open('email',l.email),l.id)
    rep.setCookie('__Host-receipt',o.receipt,{path:'/',httpOnly:true,secure:true,sameSite:'lax',maxAge:86400})
    return cfg.channel.name==='manual'?{number:o.order,contact:cfg.contact,amount:o.amount}:{amount:o.amount,expires:o.expires}
   }
   await s.unbind(c,l,true);return {ok:true}
  }))
 }
 async function second(c:Tx,x:any,pin:string){
  const now=Math.floor(Date.now()/30000)
  check(x?.seed&&now>Number(x.last_step||0)&&eq(totp(Buffer.from(v.open('otp',x.seed),'base64url'),now),pin),'请使用新的动态验证码。',403)
  await c.query('update admins set last_step=$1 where id=1',[now])
 }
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
 app.post('/admin/api/login',tight,async(r,rep)=>s.transaction(async c=>{
  const x=await one(c,'select * from admins where id=1 and pass is not null for update'),b=r.body as any
  check(x&&typeof b.password==='string'&&b.password.length<=128,'登录失败。',403)
  const [salt,hash]=x.pass.split('.')
  check(eq(await password(b.password,salt),hash),'登录失败。',403)
  await second(c,x,b.pin);return signIn(c,rep,'owner',true)
 }))
 app.get('/admin/api/dashboard',r=>s.transaction(async c=>{
  await session(c,r,true)
  const get=async(sql:string)=>(await c.query(sql)).rows
  const items=await rows(c)
  const stats=await one(c,"select count(*) filter(where created>=date_trunc('day',now(),'Asia/Shanghai')) sold, count(*) filter(where model is not null) bound,count(*) filter(where model is null) unbound,count(*) filter(where seen>=date_trunc('day',now(),'Asia/Shanghai')) checked from licenses l left join devices d on d.lic=l.id and d.unbound is null")
  return {items,versions:await get("select version,count(*) n from devices where unbound is null group by version order by n desc"),stats:Object.values(stats),total:items.length,
   daily:await get("select to_char(day at time zone 'Asia/Shanghai','MM-DD') as day, (select count(*) from orders where paid>=day and paid<day+interval '1 day') n from generate_series(date_trunc('day',now(),'Asia/Shanghai')-interval '29 days',date_trunc('day',now(),'Asia/Shanghai'),interval '1 day') day"),
   attention:await get("select why,at from attention union all select '旧电脑解绑后超过 24 小时没有核对',unbound from devices where seen<=unbound and unbound<now()-interval '24 hours' order by at desc limit 40"),
   orders:(await get('select id,state,amount,created,lic,channel,renew,email from orders order by created desc limit 200')).map(({email,...o})=>({...o,mail:mask(v.open('email',email))})),
   audit:await get('select action,ref,reason,at from audit order by id desc limit 200'),
   releases:await get("select version,scope,issued,security,approved,notes,(select count(*) from devices d where d.version=r.version and d.unbound is null)||' 台' installs from releases r order by issued desc,string_to_array(version,'.')::int[] desc")}
 }))
 app.post('/admin/api/action',tight,async r=>s.transaction(async c=>{
  await session(c,r,true)
  const b=r.body as any
  check(safeReason(b.reason),'请填写不含敏感内容的原因。')
  await second(c,await one(c,'select * from admins where id=1 for update'),b.pin)
  let ref=b.id,ok=true
  if(b.action==='grant'){
   await s.grant(c,ref)
  }else if(b.action==='issue'){
   const to=email(b.email)
   check(b.amount==null||Number.isSafeInteger(b.amount)&&b.amount>=0&&b.amount<2147483647)
   const order=randomUUID()
   ref=(await s.provision(c,to,{order,price:b.amount==null?'—':'¥'+(b.amount/100).toFixed(2)})).lic
   await c.query("insert into orders(id,receipt,email_hash,email,amount,channel,state,lic,paid) values($1,$2,$3,$4,$5,'manual','issued',$6,now())",[order,id(),s.emailId(to),v.seal('email',to),b.amount||0,ref])
  }else if(['publish','withdraw','draft'].includes(b.action)){
   check(typeof b.version==='string'&&/^\d+\.\d+\.\d+$/.test(b.version))
   ref=b.version
   const scope=b.action==='withdraw'?'withdrawn':b.action==='draft'?'draft':b.scope
   check(['draft','self','10','50','all','withdrawn'].includes(scope))
   if(scope==='draft')await c.query("insert into releases(version,notes,scope,security) values($1,$2,'draft',$3) on conflict(version) do update set notes=excluded.notes,security=excluded.security where releases.scope='draft' and not releases.approved",[ref,String(b.notes||'').slice(0,4000),b.security===true])
   else check(await one(c,"update releases set scope=$2 where version=$1 and (approved and signature is not null or $2='withdrawn') returning version",[ref,scope]),'版本不存在或未核验签名，无法发布。')
  }else{
   check(uuid(ref))
   if(b.action==='refund')ok=await s.refund(c,ref)
   else{
    const l=await one(c,'select * from licenses where id=$1 for update',[ref]);check(l,'没有此授权')
    const to=v.open('email',l.email)
    switch(b.action){
     case 'disable':case 'restore':
      check(l.status!=='refunded','退款后不能恢复。')
      await c.query('update licenses set status=$2,seq=seq+1 where id=$1',[ref,b.action==='disable'?'disabled':'active']);break
     case 'unbind':await s.unbind(c,l,false);break
     case 'extend':check(l.until_day);await c.query('update licenses set until_day=$2 where id=$1',[ref,nextYear(cnDay(Date.now()),l.until_day)]);break
     case 'features':check(Array.isArray(b.features)&&b.features.every((k:string)=>['binance','cn_stock','futu'].includes(k)));await c.query('update licenses set features=$2 where id=$1',[ref,b.features]);break
     case 'email':case 'rotate':{
      const target=b.action==='email'?email(b.email):to
      const x=issue()
      await c.query('update licenses set email=$2,email_hash=$3,code_hash=$4,sealed=$5,suffix=$6 where id=$1',[ref,v.seal('email',target),s.emailId(target),v.mac('code',x),v.seal('license/'+ref,x),x.slice(-4)])
      await s.mail(c,target,'授权码',{code:display(x),until:l.until_day});break
     }
     case 'resend':await s.mail(c,to,'授权码',{code:display(v.open('license/'+ref,l.sealed)),until:l.until_day});break
     default:check(false,'不支持此操作。')
    }
   }
  }
  await c.query("insert into audit(action,ref,reason) values($1,$2,$3)",[b.action+(ok?'':'-failed'),ref,b.reason])
  return {ok}
 }))
}
