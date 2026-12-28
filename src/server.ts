import {createPrivateKey} from 'node:crypto'
import {readFileSync,lstatSync} from 'node:fs'
import pg from 'pg'
import {vault} from './core.ts'
import {mock,store} from './store.ts'
import {diagnostic} from './diagnostic.ts'
import {siteApp} from './site.ts'
import {sender} from './outbox.ts'
import {deliver} from './mail.ts'
import {setupToken} from './users.ts'

const env=process.env
function read(name:string){
 const f='/run/site/'+name,st=lstatSync(f)
 if(!st.isFile()||(st.mode&0o777)!==0o600||st.uid!==process.getuid?.())throw Error('配置文件权限不对')
 return readFileSync(f)
}
function originFor(key:string){
 const origin=env[key],url=new URL(origin||'about:blank')
 if(!origin||url.protocol!=='https:'||origin!==url.origin)throw Error('站点地址无效')
 return origin
}
async function main(){
 if(env.MODE!=='staging'||env.NODE_ENV==='production'||env.PRODUCTION)throw Error('此版本只运行预发布环境')
 const origin=originFor('SITE_ORIGIN'),adminOrigin=originFor('ADMIN_ORIGIN')
 if(origin===adminOrigin)throw Error('后台需独立地址')
 const master=read('storage'),key=createPrivateKey(read('lease'))
 if(master.length!==32||key.asymmetricKeyType!=='ed25519')throw Error('请检查预发布配置')
 const pool=new pg.Pool({host:'postgres',database:'staging',user:'staging',password:read('database').toString().trim(),connectionTimeoutMillis:5000})
 const s=store({pool,master,key,behindCaddy:env.EDGE==='caddy',kid:'staging',channel:mock(vault(master),false),price:100,renewal:100,prod:false,origin,adminOrigin,minimum:'0.0.0',releaseDir:'/releases'})
 const mail=env.DELIVERY==='restricted'?JSON.parse(read('smtp').toString()):null
 const send=mail?sender(origin,mail):null
 if(process.argv[2]==='setup'){
  if(!mail||!send)throw Error('需要测试收件人')
  const t=await setupToken(s)
  await send({type:'初始化后台',to:mail.recipient,info:{link:adminOrigin+'/admin/adminlogin#'+t}},crypto.randomUUID())
  await pool.end();return
 }
 const app=siteApp(s)
 let polling=false,working=false
 const poll=setInterval(async()=>{
  if(polling)return
  polling=true
  try{await s.poll()}catch(e){console.warn(diagnostic('poll',e))}finally{polling=false}
 },60000)
 const worker=setInterval(async()=>{
  if(!send||working)return
  working=true
  try{await deliver(s,send)}catch(e){console.warn(diagnostic('mail',e))}finally{working=false}
 },3000)
 await pool.query('select 1 from licenses limit 0')
 await app.listen({host:'0.0.0.0',port:8080})
 async function finish(){
  clearInterval(poll);clearInterval(worker)
  try{await app.close();await pool.end()}catch(e){console.warn(diagnostic('shutdown',e));process.exitCode=1}
 }
 process.once('SIGINT',finish);process.once('SIGTERM',finish)
}
main().catch(e=>{console.error(diagnostic('listen',e));process.exit(1)})
