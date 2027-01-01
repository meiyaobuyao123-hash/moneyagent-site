import {guest,config,experiences} from './sales.ts'
import {releases} from './releases.ts'
import {users} from './users.ts'
import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import limit from '@fastify/rate-limit'
import {rules,bj} from './terms.ts'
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
 if(cfg.dynamic){
  experiences(app,s)
  app.register(async instance=>{
   instance.removeAllContentTypeParsers()
   instance.addContentTypeParser(['application/x-www-form-urlencoded','application/json'],{parseAs:'string',bodyLimit:32768},(_r,b,done)=>done(null,b))
   for(const method of ['alipay','wechat'])instance.post('/api/pay/'+method,async(r,rep)=>{
    check(r.host===new URL(cfg.origin).host,'站点不匹配',404)
    const headers=new Headers()
    for(const [name,v] of Object.entries(r.headers))if(name.startsWith('wechatpay-')&&typeof v==='string')headers.set(name,v)
    await s.callback(method,String(r.body),headers)
    return method==='wechat'?rep.code(204).send():rep.type('text/plain').send('success')
   })
  })
 }
 app.addHook('preHandler',async(req,rep)=>{
  const path=req.url.split('?')[0]
  if(path==='/healthz'){
   if(req.socket.remoteAddress!=='127.0.0.1'||!['127.0.0.1:8080','127.0.0.1:18080'].includes(req.host))return rep.code(404).send()
   return
  }
  const admin=path.startsWith('/admin/')||path==='/admin'||(!!cfg.dynamic&&/^\/(fonts|brand)\//.test(path)&&req.host===new URL(cfg.adminOrigin).host)
  const origin=admin?cfg.adminOrigin:cfg.origin
  check(req.host===new URL(origin).host,'站点不匹配',cfg.dynamic?404:403)
  if(cfg.dynamic&&path==='/api/simulate'&&!guest(req))return rep.code(404).send({error:'未找到页面'})
  rep.headers({'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; frame-src 'none'",'Strict-Transport-Security':'max-age=31536000','referrer-policy':'no-referrer','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Permissions-Policy':'camera=(),microphone=(),geolocation=()'})
  if(admin||['/success','/licenses','/login'].includes(path))rep.header('X-Robots-Tag','noindex, nofollow')
  if(path.includes('/api/'))rep.header('Cache-Control','private, no-store')
  if(!['GET','HEAD'].includes(req.method)&&!['/api/pay/wechat','/api/pay/alipay','/api/pay/notify','/api/activate','/api/check','/api/updates'].includes(path)){
   const session=req.cookies['__Host-session']||''
   check(req.headers.origin===origin&&req.cookies['__Host-xs']&&eq(v.mac('csrf',req.cookies['__Host-xs']+session),String(req.headers['x-csrf'])),'请刷新页面后重试',403)
  }
 })
 for(const url of ['/api/init','/admin/api/init'])app.get(url,async(req,rep)=>{
  const token=req.cookies['__Host-xs']||id();rep.setCookie('__Host-xs',token,opts)
  const trial=!!guest(req)
  const state=cfg.dynamic?await config(s):null
  return {...(state?{company:state.company,contact:state.contact,filing:state.filing,login:trial||state.login,selling:trial||state.selling,channels:!trial&&state.selling?state.channels:[],trial}:{}),csrf:v.mac('csrf',token+(req.cookies['__Host-session']||'')),manual:!trial&&cfg.channel.name==='manual'&&(!state||state.manual&&!state.channels.length),mock:cfg.channel.name==='mock',price:cfg.price,plans:cfg.prod?rules.production:['short','custom','year']}
 })
 app.post('/api/quote',async req=>s.terms(req.body))
 app.post('/api/recover',{config:{rateLimit:{max:20,timeWindow:60000}}},req=>s.recover(req.body,req.ip,guest(req)))
 app.post('/api/renew-info',req=>s.transaction(async c=>{
  const l=await s.lookup(c,(req.body as any).code,guest(req))
  return {suffix:l.suffix,until:bj(l.expires_at)}
 }))
 app.post('/api/refund',req=>s.transaction(c=>s.requestRefund(c,req.body,guest(req))))
 app.post('/api/orders',{config:{rateLimit:{max:30,timeWindow:60000}}},async(req,rep)=>{
  const b=req.body as any;check(b?.consent===true&&b?.chip==='apple','请检查芯片和协议。')
  const q=s.terms(b)
  if(!eq(q.quote,b.quote))return rep.code(409).send({...q,error:'价格或时长已变，请再次确认。'})
  check(['buy','renew'].includes(b.mode))
  const order=await s.transaction(async c=>s.create(c,q,b.mode==='renew'?(await s.lookup(c,b.code,guest(req))).id:undefined,guest(req),req.ip,b.channel))
  rep.setCookie('__Host-receipt',order.receipt,{...opts,maxAge:life})
  // Access still expires exactly 24 hours after payment in receipt(). Allow a pending payment window.
  rep.setCookie('__Host-receipt-'+order.order,order.receipt,{...opts,maxAge:life+900})
  const qr=['alipay','wechat'].includes(order.selected)?await s.startPayment(order.order,order.selected,order.amount):undefined
  return {qr,number:order.order,contact:cfg.dynamic?(await config(s)).contact:cfg.contact,amount:order.amount,expires:order.expires,manual:order.selected==='manual'}
 })
 const order=(req:import('fastify').FastifyRequest)=>{
  const n=req.headers['x-order-id']
  check(n===undefined||typeof n==='string'&&uuid(n),'无效订单',401)
  const cookie=req.cookies[n?'__Host-receipt-'+n:'__Host-receipt']||''
  return s.transaction(async c=>{const r=await s.receipt(c,cookie,guest(req));check(!n||r.id===n,'无效订单',401);return !guest(req)&&cfg.channel.name==='manual'?{...r,contact:cfg.dynamic?(await one(c,'select contact from sales_config where id=1')).contact:cfg.contact}:r})
 }
 app.get('/api/receipt',req=>order(req))
 app.post('/api/pay/notify',async req=>{
  const {p,signature}=req.body as any
  try{check(p&&signature);await s.accept(p,signature)}catch(error){
   await cfg.pool.query("insert into attention(ref,why) values(to_char(now() at time zone 'Asia/Shanghai','YYYY-MM-DD'),'付款通知校验失败') on conflict do nothing")
   throw error
  }
  return {ok:true}
 })
 if(!cfg.prod&&cfg.channel.name==='mock'){
  app.post('/api/simulate',async req=>{
   const o=await order(req)
   check(o.state==='pending'&&o.expires>Date.now(),'订单已过期')
   const p={order:o.id,transaction:'demo-'+o.id,merchant:'demo',amount:o.amount,currency:'CNY',channel:'mock'}
   await s.accept(p,(cfg.channel as any).capture(p));return {ok:true}
  })
 }
 for(const path of ['/api/activate','/api/check'])app.post(path,{config:{rateLimit:{max:path==='/api/activate'?20:120,timeWindow:60000}}},req=>s.license(path,req.body,req.ip))
 users(app,s)
 releases(app,s,cfg.releaseDir||"releases")
 })
 return app
}
