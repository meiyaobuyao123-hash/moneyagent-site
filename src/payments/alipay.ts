import {randomUUID} from 'node:crypto'
import {body,compact,ok,orderId,form,signer,type Merchant,type Pay} from './common.ts'
function amount(v:string){
 ok(typeof v==='string'&&/^\d{1,10}(?:\.\d{1,2})?$/.test(v))
 const [n,f='']=v.split('.')
 return Number(n)*100+Number(f.padEnd(2,'0'))
}
const total=(cents:number)=>(cents/100).toFixed(2)
export function alipay(c:Merchant,send=fetch):Pay{
 const name='alipay',merchant=c.seller,k=signer(c)
 ok(/^\d{12,24}$/.test(merchant)&&/^\d{12,24}$/.test(c.appid))
 async function call(action:string,params:object){
  const method='alipay.trade.'+action
  const q:Merchant={app_id:c.appid,method,format:'JSON',charset:'utf-8',sign_type:'RSA2',version:'1.0',timestamp:new Date(Date.now()+28800000).toISOString().slice(0,19).replace('T',' '),biz_content:JSON.stringify(params)}
  if(action==='precreate')q.notify_url='https://aitrading1000.com/api/pay/alipay'
  q.sign=k.sign(form(q))
  const res=await send('https://openapi.alipay.com/gateway.do',{method:'POST',body:new URLSearchParams(q),signal:AbortSignal.timeout(5500),redirect:'error'})
  ok(res.ok)
  const raw=await body(res),field=method.replaceAll('.','_')+'_response',v=JSON.parse(raw)
  // Verify the exact signed JSON fragment. Never parse a different object after verification.
  const match=raw.match(new RegExp('^\\s*\\{\\s*"'+field+'"\\s*:\\s*(\\{[\\s\\S]*\\})\\s*,\\s*"sign"\\s*:\\s*"[^"]+"\\s*\\}\\s*$'))
  ok(match)
  k.check(match[1],v.sign)
  const data=JSON.parse(match[1])
  if(action==='query'&&data.sub_code==='ACQ.TRADE_NOT_EXIST')return null
  ok(data.code==='10000');return data
 }
 function result(p:any){
  ok(p.trade_status==='TRADE_SUCCESS'&&p.seller_id===merchant&&p.app_id===c.appid)
  return k.seal({order:orderId(p.out_trade_no),transaction:p.trade_no,amount:amount(p.total_amount),merchant,channel:name,currency:p.currency??'CNY'})
 }
 async function lookup(id:string){
  const v=await call('query',{out_trade_no:compact(id)})
  if(!v)return null
  ok(v.out_trade_no===compact(id))
  if(v.trade_status!=='TRADE_SUCCESS')return null
  return result({app_id:c.appid,seller_id:merchant,...v})
 }
 return {name,merchant,verify:k.verify,lookup,
  async probe(){await lookup(randomUUID())},
  async create(id,cents){
   const r=await call('precreate',{out_trade_no:compact(id),total_amount:total(cents),seller_id:merchant,subject:'MoneyAgent 软件授权',timeout_express:'15m'})
   ok(r.out_trade_no===compact(id)&&typeof r.qr_code==='string'&&/^https:\/\/qr\.alipay\.com\//.test(r.qr_code));return r.qr_code
  },
  async close(id){await call('close',{out_trade_no:compact(id)})},
  async refund(id,txn,cents){
   const v=await call('refund',{trade_no:txn,out_request_no:compact(id),refund_amount:total(cents)})
   return v.trade_no===txn&&v.out_trade_no===compact(id)&&amount(v.refund_fee)===cents
  },
  callback(raw){
   const r=new URLSearchParams(raw),v=Object.fromEntries(r)
   ok(Object.keys(v).length===r.size&&v.sign_type==='RSA2')
   const {sign,sign_type,...fields}=v;k.check(form(fields),sign)
   return result(fields)
  }
 }
}
