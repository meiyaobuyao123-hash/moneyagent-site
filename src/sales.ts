import {channel,isMethod} from './payments/index.ts'
import {randomUUID} from 'node:crypto'
import type {FastifyInstance,FastifyRequest} from 'fastify'
import {id} from './core.ts'
import {one,check,email,Fault,type Tx,type Store} from './store.ts'
import {sender} from './outbox.ts'

const cookie='__Host-experience'
const sessions=new WeakMap<FastifyRequest,string>()
export const guest=(r:FastifyRequest)=>sessions.get(r)??null
export async function config(s:Store){
 const x=(await s.cfg.pool.query('select company,contact,filing,manual,selling,smtp is not null as login,modified,array(select name from pay_channels order by name) as channels from sales_config where id=1')).rows[0]
 return {...x,company:x.company||'MoneyAgent'}
}
export async function invite(s:Store,c:Tx,minutes=10){
 const code=id()
 await c.query("insert into trial_links(id,digest,deadline) values($1,$2,now()+$3*interval '1 minute')",[randomUUID(),s.v.mac('invite',code),minutes])
 return s.cfg.origin+'/#experience='+code
}
export function experiences(app:FastifyInstance,s:Store){
 app.addHook('preHandler',async r=>{
  const t=r.cookies[cookie]
  if(!t||!r.url.startsWith('/api/'))return
  const x=await s.cfg.pool.query('select id from trial_links where session_hash=$1 and not disabled and expires>now()',[s.v.mac('experience',t)])
  if(x.rowCount)sessions.set(r,x.rows[0].id)
 })
 app.post('/api/experience',async(r,rep)=>{
  const value=(r.body as any)?.value
  check(typeof value==='string'&&value.length<=128)
  const t=id()
  const x=await s.cfg.pool.query("update trial_links set session_hash=$1,expires=now()+interval '12 hours',digest=null where digest=$2 and not disabled and deadline>now() and session_hash is null returning id",[s.v.mac('experience',t),s.v.mac('invite',value)])
  check(x.rowCount,'体验链接无效或已使用。',403)
  rep.setCookie(cookie,t,{secure:true,httpOnly:true,sameSite:'lax',path:'/',maxAge:43200})
  return {ok:true}
 })
 app.post('/api/simulate',async r=>{
  const tid=guest(r)
  check(tid,'未找到页面',404)
  const n=r.headers['x-order-id']
  const receipt=r.cookies[typeof n==='string'?'__Host-receipt-'+n:'__Host-receipt']||''
  return s.transaction(async c=>{
   const t=await one(c,"select issued from trial_links where id=$1 and not disabled and expires>now() for update",[tid])
   check(t,'体验已结束。',403)
   const o=await one(c,"select * from orders where trial_id=$1 and receipt=$2 and channel='trial' and created>now()-interval '15 minutes' for update",[tid,s.v.mac('receipt',receipt)])
   check(o&&(!n||o.id===n)&&o.state==='pending','订单已失效。',409)
   if(!o.renew){
    check(t.issued<20,'本次体验已达到 20 张授权上限。',409)
    await c.query('update trial_links set issued=issued+1 where id=$1',[tid])
   }
   check(await s.fulfillTrial(c,o)==='issued','无法发放体验授权。',409)
   return {ok:true}
  })
 })
}
function setting(v:unknown){
 check(typeof v==='string'&&v.length<=160&&!/[<>\r\n]|待定|占位|主体名称|发布后填|未配置|备案号|TODO|example\.(com|invalid)/i.test(v),'请填写真实设置或留空。')
 return v.trim()
}
export async function updateSales(s:Store,c:Tx,b:any){
 const x=await one(c,'select * from sales_config where id=1 for update')
 check(['details','smtp','start','pause','invite','revoke','payment'].includes(b.command))
 await c.query("insert into audit(action,ref,reason) values('sales','settings',$1)",[b.command])
 const hasChannel=!!(await one(c,'select 1 from pay_channels limit 1'))
 switch(b.command){
 case 'payment':{
  check(isMethod(b.method)&&b.config&&typeof b.config==='object'&&!Array.isArray(b.config))
  const fields=b.method==='wechat'?['mchid','appid','serial','keyid','privateKey','publicKey','v3']:['appid','seller','privateKey','publicKey']
  const opt=Object.fromEntries(fields.map(f=>{
   const val=b.config[f];check(typeof val==='string'&&val.trim().length>0&&val.length<8192,'请填写完整商户资料。')
   return [f,val.trim()]
  }))
  try{
   const pay=channel(b.method,opt)
   const tag=s.v.mac('merchant/'+b.method,JSON.stringify([pay.merchant,opt.appid]))
   const old=await one(c,'select merchant_hash from pay_channels where name=$1',[b.method])
   check(!old||old.merchant_hash===tag,'不可直接更换已绑定的收款账户。')
   await pay.probe()
   await c.query('insert into pay_channels(name,merchant_hash,sealed) values($1,$2,$3) on conflict(name) do update set sealed=excluded.sealed,modified=now()',[b.method,tag,s.v.seal('payment/'+b.method,JSON.stringify(opt))])
  }catch{throw new Fault('未通过商户只读查询或验签，原设置不变。请检查账户、密钥和证书。')}
  break
 }
 case 'invite':return {link:await invite(s,c)}
 case 'revoke':
  await c.query("update trial_links set disabled=true,digest=null,session_hash=null where not disabled")
  await c.query("update licenses set status='disabled',seq=seq+1 where trial_id is not null and status='active'")
  await c.query('delete from sessions where trial_id is not null')
  break
 case 'details':{
  const company=setting(b.company),contact=setting(b.contact),filing=setting(b.filing),manual=b.manual===true
  if(contact)email(contact)
  check(!x.selling||company&&contact&&(manual||hasChannel),'请先暂停销售。')
  await c.query('update sales_config set company=$1,contact=$2,filing=$3,manual=$4,modified=now() where id=1',[company,contact,filing,manual]);break
 }
 case 'smtp':{
  const host=setting(b.host),from=email(setting(b.from)),user=setting(b.user)
  check(/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(host)&&user&&typeof b.password==='string'&&b.password&&b.password.length<=512,'请检查发信设置。')
  const opt={host,port:465,from,user,password:b.password,recipient:from}
  try{await sender(s.cfg.origin,opt,true)({type:'发信测试',to:from,info:{}},randomUUID())}catch{throw new Fault('测试邮件未送出，原设置保留。请检查服务器和密码。')}
  await c.query('update sales_config set smtp=$1,modified=now() where id=1',[s.v.seal('smtp',JSON.stringify(opt))]);break
 }
 default:
  check(b.command==='pause'||x.company&&x.contact&&(x.manual||hasChannel),'需要主体名称、客服邮箱及有效收款方式。')
  await c.query('update sales_config set selling=$1,modified=now() where id=1',[b.command==='start'])
 }
 return {ok:true}
}
