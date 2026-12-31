import test from 'node:test'
import a from 'node:assert/strict'
import {setup} from './db.ts'
import {api} from '../src/api.ts'
import {deliver} from '../src/mail.ts'
import {mock} from '../src/store.ts'
import {id,unpack} from '../src/core.ts'
test('200 次通知，重复成交和金额不符不会发第二份',async t=>{
 const {s,pool,done,checkout,channel,count}=await setup();t.after(done)
 const {o,p,sig}=await checkout()
 await a.rejects(s.accept({...p,amount:1},sig))
 const states=await Promise.all(Array.from({length:200},()=>s.accept(p,sig)))
 a.equal(states.filter(v=>v==='issued').length,1);a.equal(await count('licenses'),1);a.equal(await count('mail'),0)
 for(const change of [{amount:1},{currency:'USD'},{transaction:id()},{order:id()}]){
  const w={...p,...change};a.equal(await s.accept(w,channel.signature(w)),'review')
 }
 a.equal(await count('licenses'),1)
 const l=(await pool.query('select * from licenses')).rows[0]
 const x=await s.transaction(c=>s.receipt(c,o.receipt))
 a.ok(x.code&&!JSON.stringify(l).includes(x.code));a.equal(l.suffix,x.code?.slice(-4))
 await a.rejects(s.transaction(c=>s.receipt(c,o.order)))
 await pool.query("update orders set paid=now()-interval '25 hours'")
 await a.rejects(s.transaction(c=>s.receipt(c,o.receipt)))
 await a.rejects(pool.query("update orders set state='pending'"))
 await a.rejects(pool.query('truncate events'))
 a.throws(()=>mock(s.v,true))
})
test('过期到账、丢失通知、续费退款和发件箱',async t=>{
 const {s,pool,done,checkout,channel,count}=await setup();t.after(done)
 const {p}=await checkout()
 await pool.query("update orders set created=now()-interval '16 minutes'");await s.poll()
 a.equal(await count("orders where state='expired'"),1)
 channel.capture(p);await s.poll();a.equal(await count("orders where state='issued'"),1)
 const old=(await pool.query('select * from licenses')).rows[0]
 const r=await checkout(old.id);await s.accept(r.p,r.sig)
 a.equal(await count("orders where state='issued'"),2)
 await s.transaction(c=>s.requestRefund(c,{order:r.o.order,txn:r.p.transaction}))
 await s.transaction(c=>s.requestRefund(c,{order:p.order,txn:p.transaction}))
 await a.rejects(s.transaction(c=>s.refund(c,p.order)),new RegExp('请先退续费单.*'+r.o.order))
 a.equal(await count("orders where state='issued'"),2)
 channel.refund=async()=>false
 a.equal(await s.transaction(c=>s.refund(c,r.o.order)),false)
 a.equal(await count("licenses where status='active'"),1)
 channel.refund=async()=>true;await s.transaction(c=>s.refund(c,r.o.order))
 a.equal(await count("orders where state='issued'"),1)
 await s.transaction(c=>s.requestRefund(c,{order:p.order,txn:p.transaction}))
 await s.transaction(c=>s.refund(c,p.order));a.equal(await count("licenses where status='refunded'"),1)
 while(await deliver(s,async()=>{})){}
 a.equal(await count('mail where sent is null'),0)
 await s.transaction(c=>s.mail(c,'x'+'@'+'example.invalid','test'))
 for(let i=0;i<7;i++){await pool.query('update mail set send_at=now()');await deliver(s,async()=>{throw Error()})}
 a.equal(await count('mail where attempts=6'),1)
})
test('并发激活、随机数、换钥匙、停用和重新绑定',async t=>{
 const {s,pool,done,checkout,client,count,pair}=await setup();t.after(done)
 const {o,p,sig}=await checkout();await s.accept(p,sig);const code=(await s.transaction(c=>s.receipt(c,o.receipt))).code!
 const all=[client(),client()]
 const results=await Promise.allSettled(all.map(x=>x.act(code)))
 a.equal(results.filter(x=>x.status==='fulfilled').length,1)
 const lic=(await pool.query('select id from licenses')).rows[0].id
 let active=all[results.findIndex(x=>x.status==='fulfilled')]
 const check='/api/check',r=active.request(check,lic)
 const answer=await s.license(check,r,'test')
 a.equal(unpack(answer.data,answer.sig,pair.publicKey).status,'active')
 await a.rejects(s.license(check,r,'test'))
 for(let i=0;i<3;i++){const next=client(active.dev);await next.act(code);await a.rejects(s.license(check,active.request(check,lic),'test'));active=next}
 await client(active.dev).act(code);a.equal(await count('attention'),1)
 await a.rejects(pool.query("update devices set dev='another'"))
 await a.rejects(pool.query('delete from devices'))
 a.equal(await count('devices'),1)
 await a.rejects(all.find(x=>x.dev!==active.dev)!.act(code),/已绑定其他设备/)
})
test('Fastify 站点保护、请求令牌和模拟付款',async t=>{
 const {s,done,to}=await setup();const app=api(s);t.after(async()=>{await app.close();await done()})
 const init=await app.inject({url:'/api/init',headers:{host:'localhost'}});a.equal(init.statusCode,200)
 const headers={host:'localhost','x-csrf':init.json().csrf,origin:'https://localhost'}
 const cookies={'__Host-xs':init.cookies[0].value}
 const payload={chip:'apple',consent:true,mode:'buy',...s.terms({kind:'year',days:365})}
 a.equal((await app.inject({url:'/api/orders',method:'POST',payload})).statusCode,403)
 const res=await app.inject({url:'/api/orders',method:'POST',payload,headers,cookies})
 a.equal(res.statusCode,200);a.ok(res.cookies[0].httpOnly&&res.cookies[0].secure)
 const paid=await app.inject({url:'/api/simulate',method:'POST',headers,cookies:{...cookies,'__Host-receipt':res.cookies[0].value}})
 a.equal(paid.statusCode,200)
 a.equal((await app.inject({url:'/api/receipt',headers,cookies:{...cookies,'__Host-receipt':id()}})).statusCode,401)
 a.equal((await app.inject({url:'/api/receipt',headers:{host:'localhost'}})).statusCode,401)
})
test('同一浏览器每个标签匹配自己的付款单，不串码',async t=>{
 const {s,done}=await setup();const app=api(s);t.after(async()=>{await app.close();await done()})
 const init=await app.inject({url:'/api/init',headers:{host:'localhost'}})
 const headers={host:'localhost','x-csrf':init.json().csrf,origin:'https://localhost'}
 const cookies:Record<string,string>={'__Host-xs':init.cookies[0].value}
 const numbers=[]
 for(let n=0;n<2;n++){
  const payload={chip:'apple',consent:true,mode:'buy',...s.terms({kind:'year',days:365})}
  const res=await app.inject({url:'/api/orders',method:'POST',payload,headers,cookies})
  for(const x of res.cookies)cookies[x.name]=x.value
  numbers.push(res.json().number)
 }
 a.notEqual(numbers[0],numbers[1])
 for(const num of numbers){
  const res=await app.inject({url:'/api/receipt',headers:{...headers,'x-order-id':num},cookies})
  a.equal(res.json().id,num)
 }
 const wrong=await app.inject({url:'/api/receipt',headers:{...headers,'x-order-id':'bad'},cookies})
 a.equal(wrong.statusCode,401)
})
test('旧码续费待付款时换码、到期或停用，迟到的付款转人工且不发新码',async t=>{
 const {s,pool,done,checkout}=await setup();t.after(done)
 for(const change of ["code_hash='rotated'","activation_limit=now()-interval '1 day'","status='disabled'"]){
  const first=await checkout();await s.accept(first.p,first.sig)
  const lic=(await pool.query('select lic from orders where id=$1',[first.o.order])).rows[0].lic
  const renewal=await checkout(lic)
  await pool.query("update licenses set "+change+" where id=$1",[lic])
  a.equal(await s.accept(renewal.p,renewal.sig),'review')
  const result=await s.transaction(c=>s.receipt(c,renewal.o.receipt))
  a.equal(result.code,null);a.equal(result.state,'review')
 }
})
