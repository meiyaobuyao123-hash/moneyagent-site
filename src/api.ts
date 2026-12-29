import {releases} from './releases.ts'
import {users} from './users.ts'
import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import limit from '@fastify/rate-limit'
import {id} from './core.ts'
import {check,eq,Fault,one,uuid,type Store} from './store.ts'
export const life=86400
export function api(s:Store){
 const app=Fastify({bodyLimit:32768,logger:false,trustProxy:s.cfg.behindCaddy?(_addr:string,hop:number)=>hop===0:false})
 const {cfg,v}=s
 app.register(cookie)
 app.register(limit,{max:180,timeWindow:60000})
 const opts={path:'/',secure:true,httpOnly:true,sameSite:'lax' as const}
 app.setErrorHandler((err:any,_,rep)=>{
  const code=err instanceof Fault?err.statusCode:([400,404,413,415,429].includes(err.statusCode)?err.statusCode:500)
  rep.status(code).send({error:err instanceof Fault?err.message:code===429?'请求过多，请稍后再试。':'暂时不能处理请求，请稍后重试。'})
 })
 app.after(err=>{
 if(err)throw err
 app.get('/healthz',async(req,rep)=>{
  await cfg.pool.query('select 1')
  return {ok:true}
 })
 app.addHook('preHandler',async(req,rep)=>{
  const path=req.url.split('?')[0]
  if(path==='/healthz'){
   if(req.socket.remoteAddress!=='127.0.0.1'||req.host!=='127.0.0.1:8080')return rep.code(404).send()
   return
  }
  const admin=path.startsWith('/admin/')||path==='/admin'
  const origin=admin?cfg.adminOrigin:cfg.origin
  check(req.host===new URL(origin).host,'站点不匹配',403)
  rep.headers({'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; frame-src 'none'",'Strict-Transport-Security':'max-age=31536000','referrer-policy':'no-referrer','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Permissions-Policy':'camera=(),microphone=(),geolocation=()'})
  if(admin)rep.header('X-Robots-Tag','noindex, nofollow')
  if(path.includes('/api/'))rep.header('Cache-Control','private, no-store')
  if(!['GET','HEAD'].includes(req.method)&&!['/api/pay/notify','/api/activate','/api/check','/api/unbind','/api/updates'].includes(path)){
   const session=req.cookies['__Host-session']||''
   check(req.headers.origin===origin&&req.cookies['__Host-xs']&&eq(v.mac('csrf',req.cookies['__Host-xs']+session),String(req.headers['x-csrf'])),'请刷新页面后重试',403)
  }
 })
 for(const url of ['/api/init','/admin/api/init'])app.get(url,async(req,rep)=>{
  const token=req.cookies['__Host-xs']||id();rep.setCookie('__Host-xs',token,opts)
  return {csrf:v.mac('csrf',token+(req.cookies['__Host-session']||'')),manual:cfg.channel.name==='manual',mock:cfg.channel.name==='mock',price:cfg.price,renewal:cfg.renewal}
 })
 app.post('/api/orders',async(req,rep)=>{
  const b=req.body as any;check(b?.consent===true&&b?.chip==='apple','请检查芯片和协议。')
  const order=await s.transaction(c=>s.create(c,b.email))
  rep.setCookie('__Host-receipt',order.receipt,{...opts,maxAge:life})
  return cfg.channel.name==='manual'?{number:order.order,contact:cfg.contact,amount:order.amount}:{amount:order.amount,expires:order.expires}
 })
 const order=(cookie='')=>s.transaction(c=>s.receipt(c,cookie))
 app.get('/api/receipt',req=>order(req.cookies['__Host-receipt']))
 app.post('/api/pay/notify',async req=>{
  const {p,signature}=req.body as any
  try{check(p&&signature);await s.accept(p,signature)}catch(error){
   await cfg.pool.query("insert into attention(ref,why) values(to_char(now() at time zone 'Asia/Shanghai','YYYY-MM-DD'),'付款通知校验失败') on conflict do nothing")
   throw error
  }
  return {ok:true}
 })
 app.post('/api/receipt/resend',req=>s.transaction(async c=>{
  const item=await s.receipt(c,req.cookies['__Host-receipt']||'')
  check(item.state==='issued'&&item.code,'请先核对订单。',403)
  const row=await one(c,"select o.email,o.email_hash from orders o join licenses l on l.id=o.lic where o.id=$1 and l.status='active' and o.email_hash=l.email_hash for update",[item.id])
  check(row,'请先核对授权。',403)
  const bucket=v.mac('resend',row.email_hash)
  await c.query('select pg_advisory_xact_lock(hashtext($1))',[bucket])
  const n=await one(c,"select count(*) n,max(at)>now()-interval '60 seconds' recent from sends where owner=$1 and at>now()-interval '1 hour'",[bucket])
  check(!n.recent&&+n.n<5,'请稍后再试。',429)
  await c.query('insert into sends(owner) values($1)',[bucket])
  const current=await s.receipt(c,req.cookies['__Host-receipt']!)
  await s.mail(c,v.open('email',row.email),'授权码',{order:item.id,code:current.code!,until:current.until})
  return {ok:true}
 }))
 if(!cfg.prod&&cfg.channel.name==='mock'){
  app.post('/api/simulate',async req=>{
   const o=await order(req.cookies['__Host-receipt'])
   check(o.state==='pending'&&o.expires>Date.now(),'订单已过期')
   const p={order:o.id,transaction:'demo-'+o.id,merchant:'demo',amount:o.amount,currency:'CNY',channel:'mock'}
   await s.accept(p,(cfg.channel as any).capture(p));return {ok:true}
  })
 }
 for(const path of ['/api/activate','/api/check','/api/unbind'])app.post(path,req=>s.license(path,req.body,req.ip))
 users(app,s)
 releases(app,s,cfg.releaseDir||"releases")
 })
 return app
}
