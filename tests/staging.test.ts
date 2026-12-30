import test from 'node:test'
import a from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {id} from '../src/core.ts'
import {setup} from './db.ts'
import {siteApp} from '../src/site.ts'
import {sender,compose} from '../src/outbox.ts'

test('预发布误启动拦截、部署脚本无主机时拒绝运行',()=>{
 for(const env of [{NODE_ENV:'production',MODE:'staging'},{MODE:'unknown'}]){
  const p=spawnSync(process.execPath,['src/server.ts'],{env:{...env,PATH:process.env.PATH},encoding:'utf8'})
  a.equal(p.status,1);a.equal(p.stderr.trim(),'服务启动失败')
 }
 for(const cmd of ['deploy','rollback']){
  const p=spawnSync('/bin/sh',['ops/release.sh',cmd],{env:{PATH:process.env.PATH}})
  a.equal(p.status,12)
 }
})
test('健康检查仅限内部，域名隔离、Cookie 和安全头',async t=>{
 const {s,done}=await setup()
 s.cfg.behindCaddy=true
 const app=siteApp(s)
 t.after(async()=>{await app.close();await done()})
 const req=(url:string,host:string)=>app.inject({url,headers:{host}})
 const res=await req('/','localhost')
 a.equal(res.statusCode,200)
 a.match(String(res.headers['content-security-policy']),/script-src 'self';/)
 a.ok(res.headers['strict-transport-security'])
 a.equal((await req('/healthz','127.0.0.1:8080')).statusCode,200)
 a.equal((await req('/healthz','localhost')).statusCode,404)
 a.equal((await req('/admin/list','localhost')).statusCode,403)
 a.equal((await req('/api/init','admin.localhost')).statusCode,403)
 a.equal((await req('/admin/list','admin.localhost')).headers['x-robots-tag'],'noindex, nofollow')
 a.equal((await req('/unknown','localhost')).statusCode,404)
 const k=await req('/api/init','localhost')
 a.ok(k.cookies[0].secure&&k.cookies[0].httpOnly)
 a.equal(k.cookies[0].sameSite,'Lax')
})
test('预发布邮件内容和收件人限制，不连接邮件服务',async()=>{
 const origin='https://review.invalid',to='test'+'@'+'example.invalid'
 const send=sender(origin,{recipient:to,from:to,user:'test',password:id(),port:465,host:'smtp.invalid'})
 await a.rejects(send({to:'other'+'@'+'example.invalid',type:'授权码',info:{}},id()),/仅限测试/)
 for(const type of ['已激活','到期提醒','已退款','续费成功']){
  const m=compose(origin,{type,to,info:{model:'Mac',time:'2026-12-28'}})
  a.match(m.text!,/Mac/);a.match(m.text!,/2026-12-28/);a.match(m.text!,/不是我操作的/)
 }
 a.match(compose(origin,{type:'登录验证码',to,info:{pin:'example'}}).text!,/10 分钟/)
 const page=compose(origin,{type:'授权码',to,info:{code:'synthetic'}})
 a.match(page.html!,/activate#synthetic/)
})
