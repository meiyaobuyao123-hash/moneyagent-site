import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCipheriv,generateKeyPairSync,randomBytes,randomUUID,sign} from 'node:crypto'
import {channel,encode} from '../src/payments/index.ts'
import {compact,form} from '../src/payments/common.ts'
import {store,manual} from '../src/store.ts'
import {setup} from './db.ts'
import {siteApp} from '../src/site.ts'
const kp=generateKeyPairSync('rsa',{modulusLength:2048})
const keys={publicKey:kp.publicKey.export({type:'spki',format:'pem'}).toString(),privateKey:kp.privateKey.export({type:'pkcs8',format:'pem'}).toString()}
const signData=(s:string)=>sign('RSA-SHA256',Buffer.from(s),kp.privateKey).toString('base64')
const al={...keys,appid:'2026000000000011',seller:'2088000000000011'}
const wx={...keys,appid:'wx1234567890abcd',serial:'ABCDEF12',keyid:'PUB_KEY_ID_333',v3:randomBytes(16).toString('hex'),mchid:'12345678'}
function wxh(raw:string,delta=0){
 const ts=String(Math.floor(Date.now()/1000)+delta),nonce=randomUUID()
 return new Headers({'wechatpay-serial':wx.keyid,'wechatpay-timestamp':ts,'wechatpay-nonce':nonce,'wechatpay-signature':signData(ts+'\n'+nonce+'\n'+raw+'\n')})
}
const id=randomUUID()
const proof={trade_no:'t1',trade_status:'TRADE_SUCCESS',out_trade_no:compact(id),app_id:al.appid,seller_id:al.seller,total_amount:'12.09'}
const transaction={appid:wx.appid,mchid:wx.mchid,trade_state:'SUCCESS',trade_type:'NATIVE',out_trade_no:compact(id),transaction_id:'txn',amount:{total:1209,currency:'CNY'}}
test('微信原文验签、时间、密文、重复退款编号和订单映射',async()=>{
 const c=createCipheriv('aes-256-gcm',Buffer.from(wx.v3),'testnoncetest'.slice(0,12))
 c.setAAD(Buffer.from('transaction'))
 const ciphertext=Buffer.concat([c.update(JSON.stringify(transaction)),c.final(),c.getAuthTag()]).toString('base64')
 const raw=JSON.stringify({event_type:'TRANSACTION.SUCCESS',resource:{algorithm:'AEAD_AES_256_GCM',original_type:'transaction',nonce:'testnoncetes',associated_data:'transaction',ciphertext}})
 const refs:string[]=[]
 const pay=channel('wechat',wx,async(u,o)=>{
  const p=String(u),r=JSON.parse(o?.body as string||'{}')
  if(r.out_refund_no)refs.push(r.out_refund_no)
  const v=JSON.stringify(p.endsWith('/native')?{code_url:'weixin://wxpay/bizpayurl?abc'}:r.out_refund_no?{...r,status:'SUCCESS'}:transaction)
  return new Response(v,{headers:wxh(v)})
 })
 const rec=pay.callback(raw,wxh(raw))
 assert.equal(rec.p.order,id);assert.equal(rec.p.amount,1209)
 assert.throws(()=>pay.callback(raw,wxh(raw,-400)))
 assert.throws(()=>pay.callback(raw+' ',wxh(raw)))
 assert.match(encode(await pay.create(id,1209)),/^data:image\/gif/)
 assert.deepEqual((await pay.lookup(id))?.p,rec.p)
 for(let i=0;i<2;i++)assert.equal(await pay.refund(id,'txn',1209,1209),true)
 assert.deepEqual(refs,[compact(id),compact(id)])
})
test('支付宝正常和错误签名、查询超时、重复退款、固定商户',async()=>{
 const refs:string[]=[]
 const pay=channel('alipay',al,async(u,o)=>{
  const q=o!.body as URLSearchParams
  const p=JSON.parse(q.get('biz_content')!)
  if(p.out_request_no)refs.push(p.out_request_no)
  const v=JSON.stringify({...proof,code:'10000',qr_code:'https://qr.alipay.com/TEST',refund_fee:'12.09'})
  return new Response('{"'+q.get('method')!.replaceAll('.','_')+'_response":'+v+',"sign":"'+signData(v)+'"}')
 })
 const encodeForm=(q:Record<string,string>)=>new URLSearchParams({...q,sign_type:'RSA2',sign:signData(form(q))}).toString()
 const a=encodeForm(proof)
 assert.throws(()=>pay.callback(a.replace('12.09','12.99'),new Headers()))
 assert.throws(()=>pay.callback(encodeForm({...proof,seller_id:'1'}),new Headers()))
 assert.equal(pay.callback(a,new Headers()).p.amount,1209)
 assert.equal((await pay.lookup(id))?.p.amount,1209)
 await pay.create(id,1209);await pay.close(id)
 for(let i=0;i<2;i++)assert.equal(await pay.refund(id,'t1',1209),true)
 assert.deepEqual(refs,[compact(id),compact(id)])
 for(const [n,c] of [['alipay',al],['wechat',wx]] as const)await assert.rejects(channel(n,c,async()=>{throw Error('timeout')}).lookup(id))
})
test('签名通知先到、重复、金额不符、随后轮询不多发码',async()=>{
 const t=await setup(),s=store({...t.s.cfg,prod:true,dynamic:true,channel:manual}),app=siteApp(s)
 try{
  await t.pool.query('insert into pay_channels(name,merchant_hash,sealed) values($1,$2,$3)',['alipay','test',s.v.seal('payment/alipay',JSON.stringify(al))])
  await t.pool.query('update sales_config set selling=true where id=1')
  for(const same of [true,false]){
   const x=await s.transaction(c=>s.create(c,{kind:'year',days:365},undefined,null,'127.0.0.1','alipay'))
   const q={...proof,out_trade_no:compact(x.order),trade_no:randomUUID(),total_amount:same?(x.amount/100).toFixed(2):'1.99'}
   const payload=new URLSearchParams({...q,sign_type:'RSA2',sign:signData(form(q))}).toString()
   for(let i=0;i<2;i++){
    const res=await app.inject({method:'POST',url:'/api/pay/alipay',headers:{host:'localhost','content-type':'application/x-www-form-urlencoded'},payload})
    assert.equal(res.statusCode,200)
   }
   assert.equal((await t.pool.query('select state from orders where id=$1',[x.order])).rows[0].state,same?'issued':'review')
  }
  await s.poll()
  assert.equal(await t.count('licenses'),1)
 }finally{await app.close();await t.done()}
})
