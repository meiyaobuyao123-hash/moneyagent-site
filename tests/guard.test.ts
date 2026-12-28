import {test} from 'node:test'
import a from 'node:assert/strict'
import {randomBytes,generateKeyPairSync,randomUUID} from 'node:crypto'
import {setup} from './db.ts'
import {api} from '../src/api.ts'
import {eq,store} from '../src/store.ts'
import {policy,state,skew,validate,ticket,id,visible} from '../src/core.ts'
import {mailPage} from '../src/render.ts'

test('付款 1、2、5、9、10 验证渠道及金额，订单不存在进入待处理',async t=>{
 const {s,channel,checkout,count,done}=await setup();t.after(done)
 const {p,sig}=await checkout()
 await a.rejects(s.accept(p,id()))
 await a.rejects(s.accept({...p,channel:'unknown'},sig))
 const wrong={...p,merchant:'else'}
 await a.rejects(s.accept(wrong,channel.signature(wrong)))
 const small={...p,amount:1},early={...p,order:randomUUID()}
 for(const x of [small,early])a.equal(await s.accept(x,channel.signature(x)),'review')
 a.equal(await count('licenses'),0)
 a.equal(await count('attention'),2)
 a.throws(()=>store({...s.cfg,prod:true}))
 await a.rejects(s.transaction(c=>s.receipt(c,p.order)))
})
test('事务中间中断，付款、发码、待发、激活、解绑逐项回滚',async t=>{
 const {s,checkout,count,pool,done,client}=await setup();t.after(done)
 const {p,sig,o}=await checkout()
 const fault=async(table:string,event:string,op:()=>Promise<any>)=>{
  await pool.query('create trigger unit_interrupt before '+event+' on '+table+' for each statement execute function forbid_change()')
  try{await a.rejects(op(),/append only/)}finally{await pool.query('drop trigger unit_interrupt on '+table)}
 }
 for(const [table,op] of [['orders','update'],['licenses','insert'],['mail','insert']]){
  await fault(table,op,()=>s.accept(p,sig))
  a.equal(await count("orders where state='pending'"),1);a.equal(await count('licenses'),0);a.equal(await count('mail'),0)
 }
 a.equal(await s.accept(p,sig),'issued')
 const {code}=await s.transaction(c=>s.receipt(c,o.receipt)),mac=client()
 await fault('mail','insert',()=>mac.act(code!));a.equal(await count('devices'),0)
 await mac.act(code!)
 const l=(await pool.query('select * from licenses')).rows[0]
 await fault('mail','insert',()=>s.transaction(c=>s.unbind(c,l,true)))
 a.equal(await count('devices where unbound is null'),1)
 a.equal(await count('changes'),0)
 for(let i=0;i<3;i++){await s.transaction(c=>s.unbind(c,l,true));await mac.act(code!)}
 await a.rejects(s.transaction(c=>s.unbind(c,l,true)),/365/)
 await s.transaction(c=>s.unbind(c,l,false))
 a.equal(await count("changes where action='self'"),3)
})
test('跨站请求、过期验证码、会话类型、邮箱与错误页面保护',async t=>{
 const {s,pool,done,to}=await setup(),app=api(s);t.after(async()=>{await app.close();await done()})
 const headers={host:'localhost',origin:'https://localhost'},init=await app.inject({url:'/api/init',headers})
 const cookies={'__Host-xs':init.cookies[0].value}
 const post=(path:string,data:any,origin='https://localhost')=>app.inject({url:'/api/'+path,method:'POST',headers:{...headers,origin,'x-csrf':init.json().csrf},cookies,payload:data})
 a.equal((await post('unbind-web',{},'https://example.invalid')).statusCode,403)
 const result=await post('pin',{email:'<b>'+to})
 a.equal(result.statusCode,400);a.ok(!result.body.includes(to))
 a.equal((await app.inject({url:'/admin/api/dashboard',headers})).statusCode,403)
 for(let i=0;i<6;i++){
  await pool.query("update sends set at=at-interval '61 seconds'")
  await post('pin',{email:to})
 }
 a.equal((await pool.query("select count(*) n from sends")).rows[0].n,'5')
 await pool.query("update pins set expires=now()-interval '1 second'")
 a.equal((await post('login',{email:to,pin:'000000'})).statusCode,403)
 a.equal((await pool.query("select count(*) n from sessions")).rows[0].n,'0')
 const key='synthetic'+id(),bad=await post('check',{key})
 a.ok(!bad.body.includes(key))
 const html=mailPage('https://example.invalid',{code:'<b>',until:'</span>'})
 a.ok(html.includes('activate#%3Cb%3E')&&!html.includes('activate?'))
})
test('已解绑电脑断网、48 小时离线、时钟与第 31 日限制',()=>{
 const p={damaged:false,valid:true,same:true,status:'active' as const,exposure:false,release:'2026-12-31',until:null,security:false,clock:false,offlineDays:2,permanent:false,unsafe:false}
 a.equal(state(p),'ACTIVE')
 a.equal(state({...p,offlineDays:20}),'OFFLINE_NOTICE')
 for(const days of [30,31,400]){
  const q=policy(state({...p,offlineDays:days}))
  a.equal(q.risk,false);a.equal(q.protect,true)
  a.equal(state({...p,offlineDays:days,permanent:true}),'ACTIVE')
 }
 a.equal(state({...p,clock:skew(1,900000)}),'CLOCK')
 a.equal(state({...p,clock:skew(1000000,900000),offlineDays:500}),'STALE')
 a.equal(state({...p,status:'unbound',exposure:null}),'WINDDOWN')
 a.equal(state({...p,status:'unbound',exposure:false}),'ENDED')
})
test('签发后字段完整性、错误公钥、序号回退、设备拷贝、密钥轮换',()=>{
 const make=()=>generateKeyPairSync('ed25519'),k=make(),backup=make()
 const x={lic:id(),seq:8,pk:id(),dev:id(),nonce:id(),status:'active' as const,kid:'a',features:[],upgrade_until:null,min_safe_version:'0.0.0'}
 const keys=new Map([['a',k.publicKey],['b',backup.publicKey]])
 const old=ticket(x,k.privateKey,Date.now())
 for(const edit of [{data:'e30'},{sig:id()},{kid:'b'}])a.throws(()=>validate({...old,...edit},keys,x))
 for(const exp of [{seq:9},{nonce:id()},{pk:id()},{dev:id()}])a.throws(()=>validate(old,keys,{...x,...exp}))
 a.throws(()=>validate(ticket(x,make().privateKey,Date.now()),keys,x))
 const replacement=ticket({...x,kid:'b'},backup.privateKey,Date.now())
 keys.delete('a')
 a.throws(()=>validate(old,keys,x))
 a.equal(validate(replacement,keys,x).kid,'b')
})
test('重装后旧公钥、签名内容和时间被替换时不换发',async t=>{
 const {s,checkout,client,done,pool}=await setup();t.after(done)
 const {o,p,sig}=await checkout();await s.accept(p,sig)
 const code=(await s.transaction(c=>s.receipt(c,o.receipt))).code!
 const c=client();await c.act(code)
 const lic=(await pool.query('select id from licenses')).rows[0].id
 const req=c.request('/api/check',lic)
 await a.rejects(s.license('/api/unbind',req,'test'))
 await a.rejects(s.license('/api/check',{...req,time:req.time-500000},'test'))
 await a.rejects(s.license('/api/check',{...req,body:{...req.body,extra:'unexpected'}},'test'))
 await a.rejects(s.license('/api/check',client(c.dev).request('/api/check',lic),'test'))
})
test('全局流量限制',async t=>{
 const {s,done}=await setup(),app=api(s);t.after(async()=>{await app.close();await done()})
 let status=0
 for(let i=0;i<181;i++)status=(await app.inject({url:'/api/init',headers:{host:'localhost'}})).statusCode
 a.equal(status,429)
})

import {diagnostic} from '../src/diagnostic.ts'
test('日志只保留运维事件，不带输入',()=>{
 const marker='unit-'+id()
 for(const op of ['poll','mail','listen','shutdown'] as const){
  const text=diagnostic(op,new Error(marker))
  a.ok(text.length>0&&!text.includes(marker))
 }
})
