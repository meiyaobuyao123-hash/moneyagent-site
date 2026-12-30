// 只在随机测试 schema 的独立子进程中运行。配置和合成消息只走父子管道。
import {resolve} from 'node:path'
import {generateKeyPairSync} from 'node:crypto'
import pg from 'pg'
import {store,mock} from '../src/store.ts'
import {vault} from '../src/core.ts'
process.once('message',async (m:any)=>{
 if(!/^unit_[0-9a-f]{16}$/.test(m.schema))process.exit(82)
 const pool=new pg.Pool({host:resolve('.build/pg'),user:'site',port:54718,database:'postgres',ssl:false,options:'-c search_path='+m.schema})
 const master=Buffer.from(m.data,'base64')
 const s=store({pool,master,key:generateKeyPairSync('ed25519').privateKey,kid:'test',channel:mock(vault(master),false),price:12300,renewal:9900,prod:false,minimum:'0.0.1',origin:'https://localhost',adminOrigin:'https://admin.localhost'})
 pool.on('connect',(client:any)=>{
  const exec=client.query.bind(client)
  client.query=async (sql:string,...args:any[])=>{
   const row=await exec(sql,...args)
   if(sql.startsWith(m.point)){if(m.cutPower)process.kill(process.pid,'SIGKILL');process.exit(72)}
   return row
  }
 })
 if(m.path)await s.license(m.path,m.request,'test')
 else await s.accept(m.p,m.sig)
 process.exit(83)
})
