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
 refund(order:string,txn:string,amount:number):Promise<boolean>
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
export type Config={contact?:string,behindCaddy?:boolean,releaseDir?:string,pool:pg.Pool,master:Buffer,key:KeyObject,kid:string,channel:Channel,price:number,renewal:number,prod:boolean,minimum:string,origin:string,adminOrigin:string}
export function store(cfg:Config){
 const v=vault(cfg.master),provider=cfg.channel
 if(cfg.prod&&provider.name==='mock')throw Error('正式环境禁止模拟支付')
 async function transaction<T>(fn:(c:Tx)=>Promise<T>){
  const c=await cfg.pool.connect()
  try{await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result}
  catch(err){await c.query('ROLLBACK');throw err}finally{c.release()}
 }
 async function migrate(){const sql=await readFile(new URL('../migrations/001.sql',import.meta.url),'utf8');await transaction(async c=>{await c.query('SELECT pg_advisory_xact_lock(719151)');await c.query(sql)})}
 const emailId=(s:string)=>v.mac('email',email(s))
 async function mail(c:Tx,to:string,type:string,info:Record<string,string>={}){
  const mid=randomUUID()
  await c.query('insert into mail(id,payload) values($1,$2)',[mid,v.seal('mail/'+mid,JSON.stringify({to,type,info}))])
 }
 async function provision(c:Tx,to:string,details:Record<string,string>={}){
  const lic=randomUUID(),x=issue(),until=nextYear(cnDay(Date.now()),'')
  await c.query("insert into licenses(id,email_hash,email,code_hash,sealed,suffix,status,until_day) values($1,$2,$3,$4,$5,$6,'active',$7)",[lic,emailId(to),v.seal('email',to),v.mac('code',x),v.seal('license/'+lic,x),x.slice(-4),until])
  await mail(c,to,'授权码',{...details,start:cnDay(Date.now()),code:display(x),until})
  return {lic,until}
 }
 async function create(c:Tx,to:string,renew?:string){
  const order=randomUUID(),receipt=id(),amount=renew?cfg.renewal:cfg.price
  if(renew)check(uuid(renew)&&await one(c,"select id from licenses where id=$1 and email_hash=$2 and status='active' and until_day is not null",[renew,emailId(to)]),'不能续费')
  const row=await one(c,"insert into orders(id,receipt,email_hash,email,amount,channel,state,renew) values($1,$2,$3,$4,$5,$6,'pending',$7) returning created",[order,v.mac('receipt',receipt),emailId(to),v.seal('email',email(to)),amount,provider.name,renew||null])
  return {order,receipt,amount,expires:row.created.getTime()+900000}
 }
 async function accept(p:Payment,sig:string){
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
   return fulfill(c,o,p.transaction)
  })
 }
 async function grant(c:Tx,order:string){
  check(provider.name==='manual'&&uuid(order),'不能手动发放。',403)
  const o=await one(c,"select * from orders where id=$1 and channel='manual' and state='pending' and txn is null for update",[order])
  check(o,'订单已处理或不存在。',409)
  return fulfill(c,o,'operator-'+order)
 }
 async function fulfill(c:Tx,o:pg.QueryResultRow,txn:string){
   await c.query("update orders set state='paid',txn=$1,paid=now() where id=$2",[txn,o.id])
   const to=v.open('email',o.email)
   let lic,until,prev=null
   if(o.renew){
    const l=await one(c,'select * from licenses where id=$1 for update',[o.renew])
    check(l.status==='active'&&l.email_hash===o.email_hash&&l.until_day,'请人工核对续费')
    lic=l.id;prev=l.until_day;until=nextYear(cnDay(Date.now()),prev)
    await c.query('update licenses set until_day=$2 where id=$1',[lic,until]);await mail(c,to,'续费成功',{until})
   }else ({lic,until}=await provision(c,to,{order:o.id,price:'¥'+(o.amount/100).toFixed(2)}))
   await c.query("update orders set state='issued',lic=$2,prev_day=$3,new_day=$4 where id=$1",[o.id,lic,prev,until])
   return 'issued'
 }
 async function receipt(c:Tx,cookie:string){
  const o=await one(c,"select o.*,l.sealed,l.until_day,l.email_hash as owner from orders o left join licenses l on o.lic=l.id where receipt=$1 and coalesce(paid,o.created)>now()-interval '24 hours'",[v.mac('receipt',cookie)])
  check(o,'请用邮箱登录',401)
  return {id:o.id,mail:v.open('email',o.email).replace(/^(.).*@/,'$1***@'),state:o.state,expires:o.created.getTime()+900000,amount:o.amount,until:o.until_day,code:o.state==='issued'&&o.owner===o.email_hash?display(v.open('license/'+o.lic,o.sealed)):null}
 }
 async function poll(){
  await cfg.pool.query("update orders set state='expired' where channel<>'manual' and state='pending' and created<=now()-interval '15 minutes'")
  for(const {id} of (await cfg.pool.query("select id from orders where channel<>'manual' and state in ('pending','expired') and created>now()-interval '24 hours'")).rows){
   try{const r=await provider.lookup(id);if(r)await accept(r.p,r.signature)}
   catch{await cfg.pool.query("insert into attention(ref,why) values($1,'主动查询失败') on conflict do nothing",[id])}
  }
  await cfg.pool.query("delete from downloads where expires<=now();delete from nonce where at<now()-interval '1 day'; delete from security_failures where until_ts<now();delete from sessions where expires<now();delete from sends where at<now()-interval '1 hour';delete from pins where expires<now()")
 }
 async function refund(c:Tx,order:string){
  const o=await one(c,"select * from orders where id=$1 and state='issued' for update",[order])
  check(o&&o.channel===provider.name,'订单不可退款')
  const l=await one(c,'select * from licenses where id=$1 for update',[o.lic])
  check(!o.renew||l.until_day===o.new_day,'请先核对更新有效期')
  let ok=false
  try{ok=await provider.refund(order,o.txn,o.amount)}catch{}
  if(!ok){await c.query("insert into attention values($1,'退款失败',now()) on conflict do nothing",[order]);return false}
  if(o.renew)await c.query('update licenses set until_day=$2 where id=$1',[o.lic,o.prev_day])
  else await c.query("update licenses set status='refunded',seq=seq+1 where id=$1",[o.lic])
  await c.query("update orders set state='refunded' where id=$1",[order]);await mail(c,v.open('email',l.email),'已退款')
  return true
 }
 async function unbind(c:Tx,l:any,self:boolean){
  if(self){
   const row=await one(c,"select count(*) as n from changes where lic=$1 and action='self' and at>now()-interval '365 days'",[l.id])
   check(Number(row.n)<3,'365 天内最多自助解绑 3 次，请联系客服。')
  }
  const dev=await one(c,"update devices set unbound=now() where lic=$1 and unbound is null returning model",[l.id])
  check(dev,'没有已绑定的设备')
  await c.query('insert into changes(lic,action) values($1,$2)',[l.id,self?'self':'operator'])
  await c.query('update licenses set seq=seq+1 where id=$1',[l.id])
  await mail(c,v.open('email',l.email),'已解绑',{model:dev.model,time:new Date().toISOString()})
 }
 async function license(path:string,req:any,ip:string){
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
   if(!valid||!l||(first&&l.status!=='active')){
    if(first)for(const bucket of buckets)await c.query("insert into security_failures values($1,1,now()+interval '15 minutes') on conflict(bucket) do update set attempts=case when security_failures.until_ts<=now() then 1 else security_failures.attempts+1 end,until_ts=excluded.until_ts",[bucket])
    return null
   }
   const unique=await one(c,'insert into nonce(lic,value) values($1,$2) on conflict do nothing returning value',[l.id,nonce])
   check(unique,'请重新发起请求',409)
   if(first){
    check(['MacBook Pro','MacBook Air','MacBook','Mac mini','Mac Pro','iMac','Mac Studio','Mac'].includes(b.model)&&[b.os,b.version].every(x=>typeof x==='string'&&/^\d+(\.\d+){1,3}$/.test(x))&&Object.keys(b).every(k=>['dev','pub','model','os','version','code'].includes(k)))
    check(!await one(c,'select 1 from devices where lic=$1 and dev<>$2 and unbound is null',[l.id,b.dev]),'授权码已在另一台 Mac 上使用',409)
    if(d&&d.pub!==pub){
     const n=await one(c,"select count(*) n from changes where lic=$1 and action='rotate' and at>now()-interval '30 days'",[l.id])
     if(+n.n>=3){await c.query("insert into attention(ref,why) values($1,'重复换钥匙') on conflict do nothing",[l.id]);return null}
     await c.query("insert into changes(lic,action) values($1,'rotate')",[l.id])
    }
    await c.query('insert into devices(lic,dev,pub,model,version,os) values($1,$2,$3,$4,$5,$6) on conflict(lic,dev) do update set unbound=null,pub=excluded.pub,model=excluded.model,version=excluded.version,os=excluded.os,seen=now()',[l.id,b.dev,pub,b.model,b.version,b.os])
    await c.query('delete from security_failures where bucket=any($1::text[])',[buckets])
    if(!d||d.unbound||d.pub!==pub)await mail(c,v.open('email',l.email),'已激活',{model:b.model,time:new Date().toISOString()})
   }else{
    check(Object.keys(b).every(k=>['lic','dev'].includes(k)))
    await c.query('update devices set seen=now() where lic=$1 and dev=$2',[l.id,b.dev])
    if(path==='/api/unbind'){check(!d.unbound);await unbind(c,l,true)}
   }
   const row=await one(c,'update licenses set seq=seq+1 where id=$1 returning seq',[l.id])
   return ticket({lic:l.id,dev:b.dev,pk:sha(Buffer.from(pub,'base64url')),seq:row.seq,status:!first&&(d.unbound||path==='/api/unbind')?'unbound':l.status,upgrade_until:l.until_day,features:l.features,min_safe_version:cfg.minimum,kid:cfg.kid,nonce},cfg.key,Date.now())
  })
  check(result,'授权码或设备验证失败',403)
  return result
 }
 return {cfg,v,migrate,transaction,provision,create,grant,accept,poll,refund,receipt,mail,emailId,unbind,license}
}
export type Store=ReturnType<typeof store>
