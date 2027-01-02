import {smoke} from './site-check.ts'
import {invite} from './sales.ts'
import {display} from './core.ts'
import {writeFileSync} from 'node:fs'
import {rules} from './terms.ts'
import {createPrivateKey} from 'node:crypto'
import {readFileSync,lstatSync} from 'node:fs'
import pg from 'pg'
import {vault} from './core.ts'
import {price} from './public-config.ts'
import {mock,manual,store} from './store.ts'
import {diagnostic} from './diagnostic.ts'
import {siteApp} from './site.ts'
import {sender} from './outbox.ts'
import {deliver} from './mail.ts'
import {setupToken} from './users.ts'

const env=process.env
function read(name:string){
 const f=(env.CREDENTIALS_DIRECTORY||'/run/site')+'/'+name,st=lstatSync(f)
 if(!st.isFile()||![0o400,0o600].includes(st.mode&0o777)||st.uid!==process.getuid?.())throw Error('配置文件权限不对')
 return readFileSync(f)
}
function originFor(key:string){
 const origin=env[key],url=new URL(origin||'about:blank')
 if(!origin||url.protocol!=='https:'||origin!==url.origin)throw Error('站点地址无效')
 return origin
}
async function main(){
 const prod=env.MODE==='production'&&env.NODE_ENV==='production'
 if(!prod&&(env.MODE!=='staging'||env.NODE_ENV!=='staging'||env.PRODUCTION))throw Error('环境不一致')
 const dynamic=prod&&env.EDGE==='nginx'
 if(prod&&!dynamic&&env.DELIVERY!=='live')throw Error('正式邮件服务必须配置')
 if((env.MODE!==readFileSync('profile','utf8').trim()))throw Error('构建与运行环境不符')
 const visible=prod?JSON.parse(readFileSync('public.json','utf8')):null
 if(prod&&(!visible?.reviewed||(!dynamic&&!visible.contact)||env.MERCHANT_ID))throw Error('正式配置无效')
 const origin=originFor('SITE_ORIGIN'),adminOrigin=originFor('ADMIN_ORIGIN')
 if(origin===adminOrigin)throw Error('后台需独立地址')
 const master=read('storage'),key=createPrivateKey(read('lease'))
 if(master.length!==32||key.asymmetricKeyType!=='ed25519')throw Error('请检查预发布配置')
 const pool=new pg.Pool({host:env.MA_SOCKET||'postgres',database:'staging',user:'staging',password:read('database').toString().trim(),connectionTimeoutMillis:5000})
 const s=store({pool,master,key,dynamic,behindCaddy:dynamic||env.EDGE==='caddy',kid:prod?(env.LEASE_KID||'main'):'staging',channel:prod?manual:mock(vault(master),false),price:prod?price(visible.priceFen):rules.annual,renewal:prod?price(visible.priceFen):rules.annual,prod,contact:visible?.contact,origin,adminOrigin,minimum:'0.0.0',releaseDir:env.MA_RELEASES||'/releases'})
 const mail=prod&&!dynamic||env.DELIVERY==='restricted'?JSON.parse(read('smtp').toString()):null
 const send=mail?sender(origin,mail,prod):null
 if(process.argv[2]==='setup'){
  if(!mail||!send)throw Error('需要测试收件人')
  const t=await setupToken(s)
  await send({type:'初始化后台',to:mail.recipient,info:{link:adminOrigin+'/admin/adminlogin#'+t}},crypto.randomUUID())
  await pool.end();return
 }
 if(dynamic&&process.argv[2]==='smoke'){
  try{await smoke(s);console.log('MoneyAgent public + trial OK')}catch(e){
   const message=(e as Error).message
   if(/^\/[a-z/-]+ status \d+$/.test(message))console.error(message)
   throw Error('本机验收失败')
  }finally{await pool.end()}
  return
 }
 if(dynamic&&process.argv[2]==='owner'){
  if(!env.OWNER_DIR||process.getuid?.()!==0)throw Error('需在服务器本机初始化')
  const setup=await setupToken(s,72*60)
  await s.transaction(async c=>{
   const link=await invite(s,c,72*60)
   const {lic}=await s.provision(c,null)
   const l=(await c.query("update licenses set perpetual=true,activation_limit='infinity' where id=$1 returning sealed",[lic])).rows[0]
   const lines=['后台首次设置 '+adminOrigin+'/admin/adminlogin#'+setup,'体验购买（仅一次） '+link,'首次设置和体验链接请在 72 小时内使用。','个人永久授权码 '+display(s.v.open('license/'+lic,l.sealed))]
   writeFileSync(env.OWNER_DIR+'/access',lines.join('\n')+'\n',{mode:0o600,flag:'wx'})
  })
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
  if(!send&&!dynamic||working)return
  working=true
  try{
   let current=send
   if(dynamic){
    const row=(await pool.query('select smtp,company,filing,contact from sales_config where id=1')).rows[0]
    if(row?.smtp)current=sender(origin,JSON.parse(s.v.open('smtp',row.smtp)),true,{company:row.company,filing:row.filing,contact:row.contact})
   }
   if(current)await deliver(s,current)
  }catch(e){console.warn(diagnostic('mail',e))}finally{working=false}
 },3000)
 await pool.query('select 1 from licenses limit 0')
 await app.listen(env.MA_SOCKET?{host:'127.0.0.1',port:18080}:{host:'0.0.0.0',port:8080})
 async function finish(){
  clearInterval(poll);clearInterval(worker)
  try{await app.close();await pool.end()}catch(e){console.warn(diagnostic('shutdown',e));process.exitCode=1}
 }
 process.once('SIGINT',finish);process.once('SIGTERM',finish)
}
main().catch(e=>{console.error(diagnostic('listen',e));process.exit(1)})
