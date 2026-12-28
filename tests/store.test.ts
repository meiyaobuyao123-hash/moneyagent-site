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
 a.equal(states.filter(v=>v==='issued').length,1);a.equal(await count('licenses'),1);a.equal(await count('mail'),1)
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
 a.ok((await pool.query('select until_day from licenses')).rows[0].until_day>old.until_day)
 channel.refund=async()=>false
 a.equal(await s.transaction(c=>s.refund(c,r.o.order)),false)
 a.equal(await count("licenses where status='active'"),1)
 channel.refund=async()=>true;await s.transaction(c=>s.refund(c,r.o.order))
 a.equal((await pool.query('select until_day from licenses')).rows[0].until_day,old.until_day)
 await s.transaction(c=>s.refund(c,p.order));a.equal(await count("licenses where status='refunded'"),1)
 while(await deliver(s,async()=>{})){}
 a.equal(await count('mail where sent is null'),0)
 await s.transaction(c=>s.mail(c,'x'+'@'+'example.invalid','test'))
 for(let i=0;i<7;i++){await pool.query('update mail set send_at=now()');await deliver(s,async()=>{throw Error()})}
 a.equal(await count('mail where attempts=6'),1)
})
test('并发激活、随机数、换钥匙、解绑和重新绑定',async t=>{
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
 await a.rejects(client(active.dev).act(code));a.equal(await count('attention'),1)
 const off='/api/unbind'
 await Promise.allSettled([s.license(off,active.request(off,lic),'test'),all.find(x=>x.dev!==active.dev)!.act(code)])
 a.ok(await count('devices where unbound is null')<=1)
 const old=await s.license(check,active.request(check,lic),'test')
 a.equal(unpack(old.data,old.sig,pair.publicKey).status,'unbound')
})
test('Fastify 站点保护、请求令牌和模拟付款',async t=>{
 const {s,done,to}=await setup();const app=api(s);t.after(async()=>{await app.close();await done()})
 const init=await app.inject({url:'/api/init',headers:{host:'localhost'}});a.equal(init.statusCode,200)
 const headers={host:'localhost','x-csrf':init.json().csrf,origin:'https://localhost'}
 const cookies={'__Host-xs':init.cookies[0].value}
 const payload={chip:'apple',consent:true,email:to}
 a.equal((await app.inject({url:'/api/orders',method:'POST',payload})).statusCode,403)
 const res=await app.inject({url:'/api/orders',method:'POST',payload,headers,cookies})
 a.equal(res.statusCode,200);a.ok(res.cookies[0].httpOnly&&res.cookies[0].secure)
 const paid=await app.inject({url:'/api/simulate',method:'POST',headers,cookies:{...cookies,'__Host-receipt':res.cookies[0].value}})
 a.equal(paid.statusCode,200)
 const resend=(receipt:string)=>app.inject({url:'/api/receipt/resend',method:'POST',headers,cookies:{...cookies,'__Host-receipt':receipt}})
 a.equal((await resend(id())).statusCode,401)
 a.equal((await resend(res.cookies[0].value)).statusCode,200)
 a.equal((await resend(res.cookies[0].value)).statusCode,429)
 a.equal((await app.inject({url:'/api/receipt',headers:{host:'localhost'}})).statusCode,401)
})
