import {request} from 'node:http'
import {randomUUID} from 'node:crypto'
import {invite} from './sales.ts'
import {one,type Store} from './store.ts'
import type {FastifyInstance} from 'fastify'

// Deliberately avoids serializing responses, cookies or URLs to diagnostics.
export async function smoke(s:Store,app?:FastifyInstance){
 const origin=s.cfg.origin,host=new URL(origin).host
 function browser(){
  const jar=new Map<string,string>()
  async function call(path:string,body?:object,status=200):Promise<any>{
   const headers:Record<string,string>={host,origin}
   if(body){
    const init=await call('/api/init')
    headers['x-csrf']=init.csrf;headers['content-type']='application/json'
   }
   headers.cookie=Array.from(jar,([k,v])=>k+'='+v).join('; ')
   const result=app?await app.inject({url:path,method:body?'POST':'GET',headers,payload:body}):await new Promise<{statusCode:number,body:string,headers:any}>((resolve,reject)=>{
    const req=request({host:'127.0.0.1',port:18080,method:body?'POST':'GET',path,headers,timeout:5000},res=>{
     let data=''
     res.on('data',chunk=>data+=chunk)
     res.on('end',()=>resolve({statusCode:res.statusCode!,headers:res.headers,body:data}))
    })
    req.on('timeout',()=>req.destroy());req.on('error',reject);req.end(body?JSON.stringify(body):undefined)
   })
   if(result.statusCode!==status)throw Error(path+' status '+result.statusCode)
   const cookies=result.headers['set-cookie']||[]
   for(const line of typeof cookies==='string'?[cookies]:cookies){
    const [k,v]=line.split(';')[0].split('=');jar.set(k,v)
   }
   if(!path.startsWith('/api/'))return result.body
   return result.body?JSON.parse(result.body):{}
  }
  return call
 }
 const a=browser(),b=browser()
 for(const page of ['/','/terms','/risk','/privacy','/refund','/purchase','/recover','/contact','/download']){
  if(!(await b(page)).includes('MoneyAgent'))throw Error(page)
 }
 await b('/admin/',undefined,404)
 await b('/api/simulate',{},404)
 const tpl={kind:'short',days:7}
 const purchase={...tpl,mode:'buy',chip:'apple',consent:true,quote:(await b('/api/quote',tpl)).quote}
 if((await b('/api/orders',purchase,403)).error!=='暂未开售')throw Error('gate')
 const email='smoke-'+randomUUID().slice(0,8)+'@example.invalid'
 await b('/api/pin',{email},403)
 await b('/api/support',{mail:email,topic:1,order:'',message:'网站发布页面功能核验'})
 const value=(await s.transaction(c=>invite(s,c))).split('=')[1]
 await a('/api/experience',{value})
 await b('/api/experience',{value},403)

 const o=await a('/api/orders',purchase)
 const link=(await s.cfg.pool.query('select trial_id from orders where id=$1',[o.number])).rows[0]?.trial_id
 if(!link)throw Error('绑定检查失败')
 try{
  await a('/api/simulate',{})
  await a('/api/simulate',{},409)
  const p=await a('/api/receipt')
  if(!p.code||!p.trialTxn)throw Error('发码失败')
  const pin=(await a('/api/pin',{email})).trialPin
  await a('/api/login',{email,pin})
  await a('/api/save',{code:p.code})
  if((await a('/api/licenses')).items.length!==1)throw Error('授权列表错误')
  const proof={method:'trial',txn:p.trialTxn,amount:p.amount}
  if((await a('/api/recover',proof)).code!==p.code)throw Error('找回错误')
  await b('/api/recover',proof,400)
  await b('/api/renew-info',{code:p.code},400)
  const renew=await a('/api/orders',{...purchase,mode:'renew',code:p.code})
  await a('/api/simulate',{})
  const renewal=await a('/api/receipt')
  const data={order:renew.number,txn:renewal.trialTxn}
  await b('/api/refund',data,400);await a('/api/refund',data)
  await s.transaction(async c=>{
   const ok=await one(c,"select id from orders where id=$1 and trial_id=$2 and channel='trial' for update",[renew.number,link])
   if(!ok||!await s.refund(c,renew.number))throw Error('退款失败')
   await c.query("insert into audit(action,ref,reason) values('trial-refund',$1,'发布核验')",[renew.number])
  })
  if((await a('/api/receipt')).state!=='refunded')throw Error('退款核对失败')
 }finally{
  await s.transaction(async c=>{
   await c.query('update trial_links set disabled=true,session_hash=null where id=$1',[link])
   await c.query("update licenses set status='disabled' where trial_id=$1 and status='active'",[link])
  })
 }
}
