import test from 'node:test'
import a from 'node:assert/strict'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {setup} from './db.ts'
test('断电演练 入账、激活、续费各随机强制中断 50 次 seed 20261230',{timeout:180000},async t=>{
 const {s,pool,checkout,schema,done,client}=await setup();t.after(done)
 let seed=20261230
 const random=(values:string[])=>values[(seed=seed*16807%2147483647)%values.length]
 async function halt(points:string[],input:object){
  const child=fork(new URL('./crash-child.ts',import.meta.url),[],{silent:true,execArgv:[],timeout:9000})
  const result=once(child,'exit')
  child.send({point:random(points),cutPower:true,...input,schema,data:s.cfg.master.toString('base64')})
  a.deepEqual(await result,[null,'SIGKILL'])
 }
 const count=async(table:string)=>(await pool.query('select count(*)::int n from '+table)).rows[0].n
 for(let i=0;i<50;i++){
  const {o,p,sig}=await checkout()
  await halt(["update orders set state='paid'",'insert into licenses',"update orders set state='issued'",'update licenses set activation_limit'],{p,sig})
  a.equal(await count('licenses'),i)
  a.equal(await s.accept(p,sig),'issued')
  const mac=client(),path='/api/activate',receipt=await s.transaction(c=>s.receipt(c,o.receipt))
  const request=mac.request(path,receipt.code!)
  await halt(['insert into nonce','update licenses set activated','insert into devices','update licenses set seq=seq+1'],{request,path})
  a.equal(await count('devices'),i)
  await s.license(path,request,'test')
  const before=(await pool.query('select id,expires_at from licenses where id=(select lic from orders where id=$1)',[o.order])).rows[0]
  const renewal=await checkout(before.id)
  await halt(["update orders set state='paid'","update orders set state='issued'",'update orders set starts','update licenses set activation_limit'],{p:renewal.p,sig:renewal.sig})
  a.equal(+(await pool.query('select expires_at from licenses where id=$1',[before.id])).rows[0].expires_at,+before.expires_at)
  a.equal(await s.accept(renewal.p,renewal.sig),'issued')
  a.equal(await s.accept(renewal.p,renewal.sig),'duplicate')
  a.ok(+(await pool.query('select expires_at from licenses where id=$1',[before.id])).rows[0].expires_at>+before.expires_at)
  a.equal(await count("orders where state='issued'"),(i+1)*2)
  a.equal(await count('devices'),i+1)
 }
})
