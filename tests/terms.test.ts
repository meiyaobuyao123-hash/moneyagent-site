import test from 'node:test'
import a from 'node:assert/strict'
import {DAY,plan,priceFor,periods,bj,endTime,refundable,due} from '../src/terms.ts'
import {state,policy} from '../src/core.ts'
test('4.3 计时、闰日、过期及未到期的续费',()=>{
 const time=(d:string)=>Date.parse(d.replace(' ','T')+':00+08:00')
 const t=time('2027-01-08 10:09')
 for(const [n,want] of [[3,'2027-01-11 10:09'],[30,'2027-02-07 10:09'],[365,'2028-01-08 10:09']] as const)a.equal(bj(endTime(t,n)),want)
 a.equal(bj(endTime(time('2028-02-29 10:09'),365)),'2029-02-28 10:09')
 const rows=periods(t,[365,30,7].map((days,i)=>({days,id:String(i),paid:new Date(i<2?t-3000:time('2028-03-01 09:00'))})))
 a.deepEqual(rows.map(r=>bj(r.end)),['2028-01-08 10:09','2028-02-07 10:09','2028-03-08 09:00'])
 for(const n of [3,7])a.deepEqual([30,7,1].flatMap(k=>due(t,t+n*DAY,t+(n-k)*DAY)),[1])
})
test('4.4 全价格、单调性、拆单；4.9 退款',()=>{
 a.deepEqual([3,7,8,10,14,30,60,90,180,204,300,359,365].map(n=>priceFor(n)/100),[18,28,30,33,39,57,81,99,140,150,181,198,200])
 for(let i=3;i<=365;i++){
  if(i>3)a.ok(priceFor(i)>=priceFor(i-1))
  for(let j=3;j<=i-3;j++)a.ok(priceFor(j)+priceFor(i-j)>=priceFor(i))
 }
 for(const [days,t,refund] of [[365,2,182],[365,10,167],[365,30,143],[90,30,42],[14,10,6],[3,1,0],[7,0,0],[365,31,0]]){
  a.equal(refundable({days,amount:priceFor(days),annual:20000},0,t*DAY),refund*100)
 }
 for(const n of [-1,NaN,7,8.3,366,'10'])a.throws(()=>plan('custom',n))
 a.equal(plan('custom',360).kind,'year')
})
test('随机价格、时长、状态各十万组 seed 20261230',()=>{
 let seed=20261230
 const random=()=> (seed=(Math.imul(1664525,seed)+1013904223)>>>0)
 for(let i=0;i<100000;i++){
  const n=3+random()%363,year=100*(100+random()%900),stamp=random()*1000
  a.equal(priceFor(n,year),n>=360?year:Math.round(year/100*Math.sqrt(n/365))*100)
  const delta=(endTime(stamp,n)-stamp)/DAY
  a.ok(delta===n||n===365&&delta===366)
  const m=random(),b=(i:number)=>Boolean(m&(1<<i))
  const r=state({damaged:b(1),valid:b(2),same:b(3),status:b(4)?'active':'disabled',exposure:b(5),now:stamp,expiresAt:b(6)?stamp:null,clock:b(7),permanent:b(8),offlineDays:m%40,unsafe:b(9)})
  a.equal(policy(r).risk,r==='ACTIVE')
  if(['CLOCK','STALE','UNSAFE','WINDDOWN','EXPIRED_WINDDOWN'].includes(r))a.ok(policy(r).protect)
 }
})
import {setup} from './db.ts'
import {api} from '../src/api.ts'
test('V2 下单时长、篡改价格、找回及未注册退款',async t=>{
 const z=await setup(),s=z.s; s.cfg.price=20000
 const app=api(s);t.after(async()=>{await app.close();await z.done()})
 const h={host:'localhost',origin:'https://localhost'},start=await app.inject({url:'/api/init',headers:h})
 const post=(path:string,b:any)=>app.inject({method:'POST',url:'/api/'+path,headers:{...h,'x-csrf':start.json().csrf},cookies:{'__Host-xs':start.cookies[0].value},payload:b})
 const q=s.terms({kind:'year',days:365}),b={...q,mode:'buy',chip:'apple',consent:true,amount:1}
 a.equal((await post('orders',{...b,consent:false})).statusCode,400)
 a.equal((await post('orders',{...b,kind:'short',days:3})).statusCode,409)
 a.equal((await post('orders',b)).json().amount,20000)
 for(const days of [3,7,...Array.from({length:352},(_,i)=>8+i),365]){
  const kind=days<8?'short':days===365?'year':'custom'
  const expected=priceFor(days),offer=s.terms({kind,days})
  const order=await s.transaction(c=>s.create(c,offer))
  a.equal(order.amount,expected);a.equal(offer.amount,expected)
  const pay={order:order.order,transaction:'synthetic-'+days,merchant:'demo',channel:'mock',currency:'CNY',amount:expected}
  a.equal(await s.accept(pay,z.channel.signature(pay)),'issued')
  const receipt=await s.transaction(c=>s.receipt(c,order.receipt));a.equal(receipt.amount,expected)
  if(days===365){
   const data={method:'mock',txn:pay.transaction,amount:pay.amount}
   a.equal((await s.recover(data,'local')).code,receipt.code)
   const info=await post('renew-info',{code:receipt.code})
   a.deepEqual(Object.keys(info.json()).sort(),['suffix','until'])
   await a.rejects(s.transaction(c=>s.requestRefund(c,{order:order.order,txn:'invalid'})))
   for(let i=0;i<5;i++)await a.rejects(s.recover({...data,amount:1},'local'),/未找到/)
   await a.rejects(s.recover(data,'other'),/15 分钟/)
  }
 }
})
test('永久激活期限不转换无限时间戳',()=>{
 a.equal(bj(Infinity),'永久')
 a.equal(bj('infinity'),'永久')
 a.equal(bj(null),'—')
})
