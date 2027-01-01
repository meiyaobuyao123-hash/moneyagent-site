import {createDecipheriv,randomUUID} from 'node:crypto'
import {body,compact,ok,orderId,signer,type Merchant,type Pay} from './common.ts'
export function wechat(c:Merchant,send=fetch):Pay{
 const name='wechat',merchant=c.mchid,k=signer(c),origin='https://api.mch.weixin.qq.com'
 ok(/^\d{6,20}$/.test(merchant)&&/^wx[a-zA-Z\d]{10,32}$/.test(c.appid)&&/^[A-F0-9]{8,64}$/.test(c.serial)&&/^PUB_KEY_ID_\d+$/.test(c.keyid)&&Buffer.byteLength(c.v3)===32)
 const verify=(raw:string,h:Headers)=>{
  const ts=h.get('wechatpay-timestamp'),nonce=h.get('wechatpay-nonce')
  ok(h.get('wechatpay-serial')===c.keyid&&nonce&&ts&&/^\d{10}$/.test(ts)&&Math.abs(Date.now()/1000-Number(ts))<=300)
  k.check(ts+'\n'+nonce+'\n'+raw+'\n',h.get('wechatpay-signature')!)
 }
 const call=async(path:string,object?:object)=>{
  const method=object?'POST':'GET',data=object?JSON.stringify(object):''
  const nonce=randomUUID().replaceAll('-',''),ts=Math.floor(Date.now()/1000)
  const sig=k.sign([method,path,ts,nonce,data,''].join('\n'))
  const auth='WECHATPAY2-SHA256-RSA2048 mchid="'+merchant+'",nonce_str="'+nonce+'",signature="'+sig+'",timestamp="'+ts+'",serial_no="'+c.serial+'"'
  const res=await send(origin+path,{method,body:data||undefined,signal:AbortSignal.timeout(5500),redirect:'error',headers:{authorization:auth,'Content-Type':'application/json','Accept':'application/json','Wechatpay-Serial':c.keyid,'User-Agent':'MoneyAgent/1'}})
  const raw=await body(res);verify(raw,res.headers)
  const v=raw?JSON.parse(raw):{}
  if(res.status===404&&v.code==='ORDER_NOT_EXIST')return null
  ok(res.ok);return v
 }
 const decode=(p:any)=>{
  ok(p.trade_state==='SUCCESS'&&p.appid===c.appid&&p.mchid===merchant&&p.trade_type==='NATIVE')
  return k.seal({order:orderId(p.out_trade_no),transaction:p.transaction_id,merchant,channel:name,amount:p.amount.total,currency:p.amount.currency})
 }
 const lookup=async(id:string)=>{
  const v=await call('/v3/pay/transactions/out-trade-no/'+compact(id)+'?mchid='+merchant)
  if(v===null)return null
  ok(v.out_trade_no===compact(id)&&v.mchid===merchant&&v.appid===c.appid)
  if(v.trade_state!=='SUCCESS')return null
  return decode(v)
 }
 return {name,merchant,verify:k.verify,lookup,
  async probe(){await lookup(randomUUID())},
  async create(id,cents){
   const v=await call('/v3/pay/transactions/native',{mchid:merchant,appid:c.appid,out_trade_no:compact(id),description:'MoneyAgent 软件授权',time_expire:new Date(Date.now()+900000).toISOString().replace(/\.\d+Z$/,'+00:00'),notify_url:'https://aitrading1000.com/api/pay/wechat',amount:{total:cents,currency:'CNY'}})
   ok(typeof v?.code_url==='string'&&/^weixin:\/\/wxpay\/bizpayurl\?/.test(v.code_url));return v.code_url
  },
  async close(id){await call('/v3/pay/transactions/out-trade-no/'+compact(id)+'/close',{mchid:merchant})},
  async refund(id,txn,amount,total){
   ok(total&&total>=amount)
   const ref=compact(id)
   const v=await call('/v3/refund/domestic/refunds',{transaction_id:txn,out_refund_no:ref,amount:{refund:amount,total,currency:'CNY'}})
   return v?.out_refund_no===ref&&v.transaction_id===txn&&v.amount?.refund===amount&&v.status==='SUCCESS'
  },
  callback(raw,h){
   verify(raw,h)
   const {event_type,resource:r}=JSON.parse(raw)
   ok(event_type==='TRANSACTION.SUCCESS'&&r.algorithm==='AEAD_AES_256_GCM'&&r.original_type==='transaction')
   const b=Buffer.from(r.ciphertext,'base64'),d=createDecipheriv('aes-256-gcm',Buffer.from(c.v3),Buffer.from(r.nonce))
   d.setAAD(Buffer.from(r.associated_data??''));d.setAuthTag(b.subarray(-16))
   return decode(JSON.parse(Buffer.concat([d.update(b.subarray(0,-16)),d.final()]).toString('utf8')))
  }
 }
}
