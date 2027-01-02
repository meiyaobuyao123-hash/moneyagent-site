import {channel,isMethod,encode} from './payments/index.ts'
import type {Proof} from './payments/common.ts'
import {plan,rules,priceFor,anniversary,periods,refundable,due,bj,type Plan} from './terms.ts'
import {setTimeout as wait} from 'node:timers/promises'
import pg,{type PoolClient} from 'pg'
import {readFile} from 'node:fs/promises'
import {randomUUID,verify,timingSafeEqual,type KeyObject} from 'node:crypto'
import {cnDay,display,id,issue,nextYear,normalize,publicKey,requestBytes,sha,ticket,vault} from './core.ts'
export type Tx=PoolClient
export class Fault extends Error{statusCode:number
 constructor(message:string,code=400){super(message);this.statusCode=code}
}
export function check(ok:unknown,msg='请求参数不正确',status=400):asserts ok{if(!ok)throw new Fault(msg,status)}
export const eq=(a:string,b:string)=>typeof a==='string'&&typeof b==='string'&&a.length>0&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
export const uuid=(s:string)=>typeof s==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s)
export function email(v:string){
 check(typeof v==='string'&&v.length<=254&&/^[^<>"'\s@]+@[\w.-]+\.[A-Za-z]{2,}$/.test(v.trim()),'邮箱格式不正确。')
 return v.trim().toLowerCase()
}
export type Payment={order:string,transaction:string,merchant:string,amount:number,currency:string,channel:string}
export interface Channel {
 name:string;merchant:string
 verify(p:Payment,signature:string):boolean
 lookup(order:string):Promise<{p:Payment,signature:string}|null>
 refund(order:string,txn:string,amount:number,total?:number):Promise<boolean>
}
export function mock(v:ReturnType<typeof vault>,production:boolean){
 if(production)throw Error('正式环境禁止模拟支付')
 const captures=new Map<string,Payment>()
 const signature=(p:Payment)=>v.mac('mock',JSON.stringify(p))
 return {name:'mock',merchant:'demo',verify:(p:Payment,s:string)=>eq(s,signature(p)),signature,
  capture(p:Payment){captures.set(p.order,p);return signature(p)},
  async lookup(order:string){const p=captures.get(order);return p?{p,signature:signature(p)}:null},
  async refund(_order:string,_txn:string,_amount:number){return true}}
}
export const one=async(c:Tx,s:string,params:unknown[]=[])=>(await c.query(s,params)).rows[0]
export const manual:Channel={name:'manual',merchant:'',verify:()=>false,async lookup(){return null},async refund(){return false}}
export type Config={dynamic?:boolean,experience?:boolean,contact?:string,behindCaddy?:boolean,releaseDir?:string,pool:pg.Pool,master:Buffer,key:KeyObject,kid:string,channel:Channel,price:number,renewal:number,prod:boolean,minimum:string,origin:string,adminOrigin:string}
export function store(cfg:Config){
 const v=vault(cfg.master),provider=cfg.channel
 if(cfg.prod&&provider.name==='mock')throw Error('正式环境禁止模拟支付')
 async function transaction<T>(fn:(c:Tx)=>Promise<T>){
  const c=await cfg.pool.connect()
  try{await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result}
  catch(err){await c.query('ROLLBACK');throw err}finally{c.release()}
 }
 async function migrate(){const sql=await readFile(new URL('../migrations/001.sql',import.meta.url),'utf8');await transaction(async c=>{await c.query('SELECT pg_advisory_xact_lock(719151)');await c.query(sql)})}
 const emailId=(s:string,trial?:string|null)=>v.mac(trial?'trial-email/'+trial:'email',email(s))
 async function mail(c:Tx,to:string,type:string,info:Record<string,string>={}){
  const mid=randomUUID()
  await c.query('insert into mail(id,payload) values($1,$2)',[mid,v.seal('mail/'+mid,JSON.stringify({to,type,info}))])
 }

 function terms(input:any){
  let selected:Plan
  try{selected=plan(input?.kind,input?.days)}catch{throw new Fault('时长无效，请重新选择。')}
  check(!cfg.prod||rules.production.includes(selected.kind),'该时长暂未开售。')
  const amount=priceFor(selected.days,cfg.price)
  const quote=v.mac('price',[selected.kind,selected.days,cfg.price,rules.agreement].join('/'))
  return {...selected,amount,quote}
 }
 async function provision(c:Tx,to:string|null,details:Record<string,string>={}){
  const lic=randomUUID(),x=issue()
  await c.query("insert into licenses(id,email_hash,email,code_hash,sealed,suffix,status,activation_limit,features,tester) values($1,$2,$3,$4,$5,$6,'active',$7,$8,$9)",[lic,to?emailId(to):null,to?v.seal('email',to):null,v.mac('code',x),v.seal('license/'+lic,x),x.slice(-4),new Date(anniversary(Date.now())),cfg.experience?['binance','cn_stock','futu']:rules.features,!!cfg.experience])
  if(to)await mail(c,to,'授权码',{...details,code:display(x)})
  return {lic}
 }
 async function lookup(c:Tx,code:string,trial:string|null=null){
  let hash=''
  try{hash=v.mac('code',normalize(code))}catch{}
  const row=await one(c,"select * from licenses where code_hash=$1 and status='active' and (activated is not null or activation_limit>now()) for update",[hash])
  check(row&&row.trial_id===trial,'授权码无效或已停用。')
  return row
 }
 async function payment(name:string,c:Pick<Tx,'query'>=cfg.pool){
  check(isMethod(name)&&cfg.dynamic,'该渠道未开通',403)
  const row=(await c.query('select sealed from pay_channels where name=$1',[name])).rows[0]
  check(row,'该渠道未开通',403)
  return channel(name,JSON.parse(v.open('payment/'+name,row.sealed)))
 }
 async function callback(name:string,raw:string,h:Headers){
  const target=await payment(name)
  let proof:Proof
  try{proof=target.callback(raw,h)}catch{
   await cfg.pool.query("insert into attention(ref,why) values($1,'付款通知校验失败') on conflict do nothing",[name+'-'+new Date().toISOString().slice(0,10)])
   throw new Fault('支付通知校验失败',403)
  }
  return receive(proof.p,proof.signature,target)
 }
 async function startPayment(order:string,name:string,amount:number){
  let code:string
  try{code=encode(await (await payment(name)).create(order,amount))}catch{throw new Fault('未取得付款码，请查看订单状态后再试。',503)}
  await cfg.pool.query("update orders set pay_qr=$1 where id=$2 and channel=$3 and state='pending'",[v.seal('qr/'+order,code),order,name])
  return code
 }
 async function create(c:Tx,input:Plan,renew?:string,trial:string|null=null,ip?:string,requested?:string){
  let selected=trial?'trial':provider.name
  const source=ip?v.mac('order-ip',ip):null
  if(cfg.dynamic){
   if(trial)check(await one(c,"select id from trial_links where id=$1 and expires>now() and not disabled for share",[trial]),'体验已结束',403)
   else {
    const sales=await one(c,'select manual from sales_config where id=1 and selling for share')
    check(sales,'暂未开售',403)
    const names=(await c.query('select name from pay_channels')).rows.map(x=>x.name)
    if(names.length){check(isMethod(requested)&&names.includes(requested),'请选择可用支付渠道');selected=requested}
    else check(sales.manual,'暂未开售',403)
   }
   check(source)
   await c.query('select pg_advisory_xact_lock(hashtext($1))',[source])
   const pending=await one(c,"select count(*) n from orders where source_hash=$1 and state='pending' and created>now()-interval '1 hour'",[source])
   check(+pending.n<10,'未付款订单过多，请稍后重试。',429)
  }
  const order=randomUUID(),receipt=id(),{days,amount}=terms(input)
  const original=renew&&uuid(renew)?await one(c,"select code_hash from licenses where id=$1 and trial_id is not distinct from $2 and status='active' and not perpetual and (activated is not null or activation_limit>now()) for update",[renew,trial]):null
  if(renew)check(original,'不能续费')
  const row=await one(c,"insert into orders(id,receipt,amount,channel,state,renew,days,annual,agreement,renewal_hash,trial_id,source_hash) values($1,$2,$3,$4,'pending',$5,$6,$7,$8,$9,$10,$11) returning created",[order,v.mac('receipt',receipt),amount,selected,renew||null,days,cfg.price,rules.agreement,original?.code_hash??null,trial,source])
  return {order,receipt,amount,selected,expires:row.created.getTime()+900000}
 }
 async function recalc(c:Tx,lic:string){
  const l=await one(c,'select * from licenses where id=$1 for update',[lic])
  const rows=(await c.query("select id,days,paid,remaining_ms from orders where lic=$1 and state='issued' order by paid,created,id",[lic])).rows
  if(!rows.length||l.perpetual)return
  const bonus=(await c.query("select 'extension/'||id as id,at as paid,split_part(kind,'/',2)::int*86400000::bigint as remaining_ms from events where ref=$1 and kind ~ '^license-days/[1-9][0-9]{0,3}$' order by at,id",[lic])).rows
  const chronology=[...rows,...bonus].sort((a,b)=>+a.paid-+b.paid)
  const spans=l.activated?periods(+l.activated,chronology as any):[]
  for(const item of spans)if(!item.id.startsWith('extension/'))await c.query('update orders set starts=$2,ends=$3 where id=$1',[item.id,new Date(item.from),new Date(item.end)])
  await c.query('update licenses set activation_limit=$2,expires_at=$3 where id=$1',[lic,new Date(anniversary(+rows.at(-1)!.paid)),spans.length?new Date(spans.at(-1)!.end):null])
 }
 async function accept(p:Payment,sig:string){return receive(p,sig,provider)}
 async function receive(p:Payment,sig:string,provider:Channel){
  check(provider.verify(p,sig)&&p.channel===provider.name&&p.merchant===provider.merchant&&typeof p.transaction==='string'&&p.transaction.length<=128&&p.transaction.length>0,'支付通知未通过校验',403)
  return transaction(async c=>{
   await c.query('select pg_advisory_xact_lock(hashtext($1))',[p.transaction])
   const o=uuid(p.order)&&await one(c,'select * from orders where id=$1 for update',[p.order])
   const review=async(why:string)=>{
    await c.query('insert into attention(ref,why) values($1,$2) on conflict do nothing',[o?.id??sha(String(p.order)),why])
    if(o&&['pending','expired'].includes(o.state))await c.query("update orders set state='review' where id=$1",[o.id])
    return 'review'
   }
   if(!o)return review('找不到订单')
   if(p.currency!=='CNY'||p.amount!==o.amount||o.channel!==p.channel)return review('金额、币种或渠道不符')
   if(o.txn===p.transaction)return 'duplicate'
   if(o.txn||o.state==='review'||await one(c,'select id from orders where txn=$1',[p.transaction]))return review('重复付款或待人工处理')
   return fulfill(c,o,p.transaction,provider.name)
  })
 }

 async function grant(c:Tx,order:string,b:any){
  check(provider.name==='manual'&&uuid(order),'不能手动发放。',403)
  const o=await one(c,"select * from orders where id=$1 and channel='manual' and state='pending' and created>now()-interval '7 days' and txn is null for update",[order])
  check(o,'订单已处理或不存在。',409)
  check(['alipay','wechat'].includes(b.method)&&typeof b.txn==='string'&&/^[A-Za-z0-9_-]{6,100}$/.test(b.txn)&&o.amount===b.amount,'请核对渠道、交易单号和金额。')
  return fulfill(c,o,b.txn,b.method)
 }
 async function fulfillTrial(c:Tx,o:pg.QueryResultRow){
  check(o.trial_id&&o.channel==='trial'&&o.state==='pending')
  return fulfill(c,o,'trial-'+randomUUID(),'trial')
 }
 async function fulfill(c:Tx,o:pg.QueryResultRow,txn:string,method=provider.name){
  const lic=o.renew||(await provision(c,null)).lic
  if(o.trial_id&&!o.renew)await c.query('update licenses set trial_id=$1,tester=true where id=$2',[o.trial_id,lic])
  const l=await one(c,'select * from licenses where id=$1 for update',[lic])
  // Lock and compare the originally presented code even for delayed or manual receipts.
  if(o.renew&&(!l||l.trial_id!==(o.trial_id??null)||l.status!=='active'||l.perpetual||!o.renewal_hash||o.renewal_hash!==l.code_hash||(!l.activated&&!(+l.activation_limit>Date.now())))){
   await c.query("update orders set state='review',txn=$2,payment_method=$3 where id=$1",[o.id,txn,method])
   await c.query("insert into attention(ref,why) values($1,'续费期间授权发生变化，请核对付款') on conflict do nothing",[o.id])
   return 'review'
  }
  check(l.status==='active','请人工核对续费')
  await c.query("update orders set state='paid',txn=$1,paid=clock_timestamp(),payment_method=$3 where id=$2",[txn,o.id,method])
  await c.query("update orders set state='issued',lic=$2,issued_hash=$3 where id=$1",[o.id,lic,l.code_hash])
  await recalc(c,lic)
  if(o.renew&&l.email&&!l.trial_id)await mail(c,v.open('email',l.email),'续费成功',{until:bj((await one(c,'select expires_at from licenses where id=$1',[lic])).expires_at)})
  return 'issued'
 }
 async function receipt(c:Tx,cookie:string,trial:string|null=null){
  const o=await one(c,"select o.*,l.sealed,l.code_hash,l.expires_at,l.activation_limit,l.status from orders o left join licenses l on o.lic=l.id where receipt=$1 and coalesce(paid,o.created)>now()-interval '24 hours'",[v.mac('receipt',cookie)])
  check(o&&o.trial_id===trial,'凭付款记录找回授权码。',401)
  return {...(o.state==='pending'&&o.pay_qr?{qr:v.open('qr/'+o.id,o.pay_qr)}:{}),trialTxn:o.trial_id?o.txn:undefined,id:o.id,renew:!!o.renew,state:o.state,expires:o.created.getTime()+900000,amount:o.amount,days:o.days,deadline:bj(o.activation_limit),until:bj(o.expires_at),code:o.state==='issued'&&o.status==='active'&&o.issued_hash===o.code_hash?display(v.open('license/'+o.lic,o.sealed)):null}
 }
 async function recover(b:any,ip:string,trial:string|null=null){
  const begin=Date.now()
  const tx=typeof b?.txn==='string'?b.txn.trim().slice(0,128):''
  const ids=[v.mac('recover-ip',ip),v.mac('recover-order',tx)].sort()
  try{
   const result=await transaction(async c=>{
    for(const bucket of ids){
     await c.query('select pg_advisory_xact_lock(hashtext($1))',[bucket])
     check(!await one(c,'select 1 from security_failures where bucket=$1 and attempts>=5 and until_ts>now()',[bucket]),'输错次数过多，请在 15 分钟后再试。',429)
    }
    const l=await one(c,"select l.id,l.sealed from licenses l join orders o on o.lic=l.id where o.txn=$1 and o.trial_id is not distinct from $4 and o.payment_method=$2 and o.amount=$3 and o.state='issued' and o.issued_hash=l.code_hash and l.status='active'",[tx,typeof b?.method==='string'?b.method:'',Number.isSafeInteger(b?.amount)&&b.amount>0&&b.amount<2147483647?b.amount:-1,trial])
    if(!l){for(const id of ids)await fail(c,id);return null}
    await c.query('delete from security_failures where bucket=any($1::text[])',[ids])
    return {code:display(v.open('license/'+l.id,l.sealed))}
   })
   check(result,'未找到匹配的付款记录，请核对三项信息。')
   return result
  }finally{await wait(Math.max(0,250+begin-Date.now()))}
 }
 async function fail(c:Tx,id:string){
  await c.query("insert into security_failures values($1,1,now()+interval '15 minutes') on conflict(bucket) do update set attempts=case when security_failures.until_ts<=now() then 1 else security_failures.attempts+1 end,until_ts=excluded.until_ts",[id])
 }
 async function poll(){
  await transaction(async c=>{
   for(const l of (await c.query("select * from licenses where trial_id is null and status='active' and email is not null and expires_at>now() and expires_at<=now()+interval '30 days'")).rows){
    for(const n of due(+l.activated,+l.expires_at,Date.now())){
     const added=await one(c,'insert into reminders values ($1,$2,$3) on conflict do nothing returning tier',[l.id,l.expires_at,n])
     if(added)await mail(c,v.open('email',l.email),'到期提醒',{until:bj(l.expires_at),message:n===1?'到期时软件没有打开，交易所里的加仓挂单不会自动撤掉。':'请及时续费。'})
    }
   }
  })

  await cfg.pool.query("update orders set state='expired' where channel='manual' and state='pending' and created<=now()-interval '7 days'")
  await cfg.pool.query("update orders set state='expired' where channel<>'manual' and state='pending' and created<=now()-interval '15 minutes'")
  for(const {id,channel:paymentName,state,closed_at} of (await cfg.pool.query("select id,channel,state,closed_at from orders where channel not in ('manual','trial') and state in ('pending','expired') and created>now()-interval '24 hours'")).rows){
   try{
    const paid=isMethod(paymentName)?await payment(paymentName):null
    const selected=paid??provider
    const r=await selected.lookup(id)
    if(r){check(r.p.order===id);await receive(r.p,r.signature,selected)}
    else if(paid&&state==='expired'&&!closed_at){
     await paid.close(id)
     await cfg.pool.query("update orders set closed_at=now() where id=$1 and state='expired'",[id])
    }
   }
   catch{await cfg.pool.query("insert into attention(ref,why) values($1,'主动查询失败') on conflict do nothing",[id])}
  }
  await cfg.pool.query("delete from downloads where expires<=now();delete from nonce where at<now()-interval '1 day'; delete from security_failures where until_ts<now();delete from sessions where expires<now();delete from sends where at<now()-interval '1 hour';delete from pins where expires<now()")
 }

 async function requestRefund(c:Tx,b:any,trial:string|null=null){
  check(uuid(b.order)&&typeof b.txn==='string'&&b.txn.length>=6,'请填写付款时的交易单号。')
  const o=await one(c,"select * from orders where id=$1 and txn=$2 and state='issued' for update",[b.order,b.txn])
  check(o&&o.trial_id===trial,'无法核对付款记录。')
  const amount=refundable(o,o.starts?+o.starts:null,Date.now())
  check(amount>0,'该订单当前不可退款。')
  await c.query('update orders set refund_request=coalesce(refund_request,now()) where id=$1',[o.id])
  await c.query("insert into attention(ref,why) values($1,'申请退款') on conflict do nothing",[o.id])
  return {amount}
 }
 async function refund(c:Tx,order:string,confirmation?:{amount:number;refundRef:string}){
  const o=await one(c,"select * from orders where id=$1 and state='issued' and refund_request is not null for update",[order])
  const refundProvider=o&&isMethod(o.channel)?await payment(o.channel,c):provider
  check(o&&(o.channel===refundProvider.name||o.channel==='trial'&&o.trial_id),'订单不可退款')
  const l=await one(c,'select * from licenses where id=$1 for update',[o.lic])
  if(!o.renew){
   // 所有退款都先锁定同一份授权。发码与续费也持有该锁。
   const renewals=await c.query("select id from orders where renew=$1 and state='issued' order by created,id",[l.id])
   check(!renewals.rows.length,'请先退续费单 '+renewals.rows.map(row=>row.id).join('、'),409)
  }
  const amount=refundable(o,o.starts?+o.starts:null,+o.refund_request)
  check(amount>0,'已超出退款范围。')
  let ok=false
  if(o.channel==='trial')ok=true
  else if(refundProvider.name==='manual'){
   check(confirmation?.amount===amount&&typeof confirmation.refundRef==='string'&&/^[a-zA-Z0-9_-]{6,100}$/.test(confirmation.refundRef),'核对渠道退款流水号和退款金额，未完成退款不得核销。')
   const proof=v.mac('refund-reference',confirmation.refundRef)
   check(!await one(c,'select 1 from orders where refund_proof=$1',[proof]),'该笔退款已核销。',409)
   await c.query('update orders set refund_proof=$1 where id=$2',[proof,order])
   ok=true
  }else try{ok=await refundProvider.refund(order,o.txn,amount,o.amount)}catch{}
  if(!ok){await c.query("insert into attention values($1,'退款失败',now()) on conflict do nothing",[order]);return false}
  await c.query("update orders set state='refunded',refunded_amount=$2 where id=$1",[order,amount])
  if(o.renew)await recalc(c,l.id)
  else await c.query("update licenses set status='refunded',seq=seq+1 where id=$1",[o.lic])
  if(l.email&&!l.trial_id)await mail(c,v.open('email',l.email),'已退款')
  return true
 }
 async function license(path:string,req:any,ip:string){
  check(path==='/api/activate'||path==='/api/check')
  const {body:b,time,nonce,sig}=req
  check(b&&typeof b.dev==='string'&&/^[a-f0-9]{32}$/.test(b.dev)&&typeof nonce==='string'&&/^[\w-]{20,80}$/.test(nonce)&&Number.isSafeInteger(time)&&Math.abs(time-Date.now())<300000,'请求过期或格式错误')
  const first=path==='/api/activate',buckets=[v.mac('device-attempt',b.dev),v.mac('attempt',ip+'/'+b.dev)]
  const result=await transaction(async c=>{
   if(first)for(const bucket of buckets){
    await c.query('select pg_advisory_xact_lock(hashtext($1))',[bucket])
    const fail=await one(c,'select * from security_failures where bucket=$1 and until_ts>now()',[bucket])
    check(!fail||fail.attempts<5,'输错次数过多，请在 15 分钟后再试。',429)
   }
   let hash=''
   if(first)try{hash=v.mac('code',normalize(b.code))}catch{}
   const l=first?await one(c,'select * from licenses where code_hash=$1 for update',[hash]):uuid(b.lic)&&await one(c,'select * from licenses where id=$1 for update',[b.lic])
   const d=l&&await one(c,'select * from devices where lic=$1 and dev=$2',[l.id,b.dev])
   const pub=first?b.pub:d?.pub
   let valid=false
   try{valid=verify(null,requestBytes(path,time,nonce,b),publicKey(pub),Buffer.from(sig,'base64url'))}catch{}
   if(!valid||!l||(first&&(l.status!=='active'||!l.activated&&+l.activation_limit<=Date.now()))){
    if(first)for(const bucket of buckets)await c.query("insert into security_failures values($1,1,now()+interval '15 minutes') on conflict(bucket) do update set attempts=case when security_failures.until_ts<=now() then 1 else security_failures.attempts+1 end,until_ts=excluded.until_ts",[bucket])
    return null
   }
   const unique=await one(c,'insert into nonce(lic,value) values($1,$2) on conflict do nothing returning value',[l.id,nonce])
   check(unique,'请重新发起请求',409)
   if(first){
    check(['MacBook Pro','MacBook Air','MacBook','Mac mini','Mac Pro','iMac','Mac Studio','Mac'].includes(b.model)&&[b.os,b.version].every(x=>typeof x==='string'&&/^\d+(\.\d+){1,3}$/.test(x))&&Object.keys(b).every(k=>['dev','pub','model','os','version','code'].includes(k)))
    const bound=await one(c,'select model,bound from devices where lic=$1 and dev<>$2',[l.id,b.dev])
    if(bound)throw new Fault('授权码已绑定其他设备，'+bound.model+'，'+bj(bound.bound)+'。请在原设备使用。',409)
    if(!l.activated){
     await c.query("update licenses set activated=clock_timestamp() where id=$1",[l.id])
     await recalc(c,l.id)
     check(l.perpetual||(await one(c,"select expires_at from licenses where id=$1",[l.id])).expires_at,'缺少时长记录。')
    }
    if(d&&d.pub!==pub){
     const n=await one(c,"select count(*) n from changes where lic=$1 and action='rotate' and at>now()-interval '30 days'",[l.id])
     if(+n.n>=3){await c.query("insert into attention(ref,why) values($1,'重复换钥匙') on conflict do nothing",[l.id])}
     await c.query("insert into changes(lic,action) values($1,'rotate')",[l.id])
    }
    await c.query('insert into devices(lic,dev,pub,model,version,os) values($1,$2,$3,$4,$5,$6) on conflict(lic,dev) do update set pub=excluded.pub,model=excluded.model,version=excluded.version,os=excluded.os,seen=now()',[l.id,b.dev,pub,b.model,b.version,b.os])
    await c.query('delete from security_failures where bucket=any($1::text[])',[buckets])
    if(l.email&&!l.trial_id&&(!d||d.pub!==pub))await mail(c,v.open('email',l.email),'已激活',{model:b.model,time:new Date().toISOString()})
   }else{
    check(Object.keys(b).every(k=>['lic','dev','os','version'].includes(k))&&[b.os,b.version].every(t=>t===undefined||typeof t==='string'&&/^\d{1,5}(\.\d{1,5}){1,3}$/.test(t)))
    await c.query('update devices set seen=now(),version=coalesce($3,version),os=coalesce($4,os) where lic=$1 and dev=$2',[l.id,b.dev,b.version,b.os])

   }
   const row=await one(c,'update licenses set seq=seq+1 where id=$1 returning seq,expires_at,activated',[l.id])
   const mandatory=await one(c,"select version from releases where security and approved and scope='all' order by string_to_array(version,'.')::int[] desc limit 1")
   return ticket({activated_at:row.activated?Math.floor(+row.activated/1000):undefined,lic:l.id,dev:b.dev,pk:sha(Buffer.from(pub,'base64url')),seq:row.seq,status:l.status,expires_at:row.expires_at?Math.floor(+row.expires_at/1000):null,features:l.features,min_safe_version:mandatory?.version||cfg.minimum,kid:cfg.kid,nonce},cfg.key,Date.now(),l.perpetual===true)
  })
  check(result,'授权码或设备验证失败',403)
  return result
 }
 return {cfg,v,callback,startPayment,migrate,transaction,provision,create,grant,fulfillTrial,accept,poll,refund,receipt,mail,emailId,terms,recover,lookup,requestRefund,license,recalc}
}
export type Store=ReturnType<typeof store>
