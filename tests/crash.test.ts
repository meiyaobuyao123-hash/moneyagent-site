import test from 'node:test'
import a from 'node:assert/strict'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {setup} from './db.ts'
test('独立进程在入账、建授权、待发、激活、停用写后退出，再连接和重试',async t=>{
 const {s,pool,checkout,schema,done,count,client}=await setup();t.after(done)
 const {p,sig,o}=await checkout()
 async function stop(point:string,path?:string,request?:object){
  const proc=fork(new URL('./crash-child.ts',import.meta.url),[],{silent:true,execArgv:[],timeout:6000})
  const result=once(proc,'exit')
  proc.send({point,path,request,p,sig,schema,data:s.cfg.master.toString('base64')})
  a.deepEqual(await result,[72,null])
 }
 for(const point of ["update orders set state='paid'",'insert into licenses',"update orders set state='issued'"]){
  await stop(point)
  a.equal(await count("orders where state='pending'"),1)
  a.equal(await count('mail'),0);a.equal(await count('licenses'),0)
 }
 a.equal(await s.accept(p,sig),'issued')
 a.equal(await count('mail'),0);a.equal(await count('licenses'),1)
 const {code}=await s.transaction(c=>s.receipt(c,o.receipt)),mac=client(),activate='/api/activate'
 const act=mac.request(activate,code!)
 await stop('insert into devices',activate,act)
 a.equal(await count('devices'),0)
 await s.license(activate,act,'test')
 a.equal(await count('devices'),1)
 const mac2=client()
 await a.rejects(mac2.act(code!),/已绑定其他设备/)
})
