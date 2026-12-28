import {createPrivateKey,generateKeyPairSync,randomBytes} from 'node:crypto'
import {readFileSync,statSync} from 'node:fs'
import pg from 'pg'
import {resolve} from 'node:path'
import {vault} from './core.ts'
import {mock,store} from './store.ts'
import {diagnostic} from './diagnostic.ts'
import {siteApp} from './site.ts'
const env=process.env,prod=env.NODE_ENV==='production'
if(prod)throw Error('正式站尚缺商户、签名发行和文案审核，启动已拒绝。')
const local=env.MODE==='isolated'
if(!local&&env.MODE!=='staging')throw Error('请明确使用隔离或预发布配置')
function read(name:string){
 const f='/run/site/'+name
 if((statSync(f).mode&0o777)!==0o600)throw Error('请将配置文件权限设为 0600')
 return readFileSync(f)
}
const master=local?randomBytes(32):read('storage')
const key=local?generateKeyPairSync('ed25519').privateKey:createPrivateKey(read('lease'))
const port=Number(env.PORT||0)
const origin=local?'https://localhost':env.SITE_ORIGIN!,adminOrigin=local?'https://admin.localhost':env.ADMIN_ORIGIN!
if(!origin?.startsWith('https://')||!adminOrigin?.startsWith('https://')||adminOrigin===origin)throw Error('站点地址缺失或重复')
const pool=new pg.Pool(local?{host:resolve('.build/pg'),database:'postgres',user:'site',port:54718,ssl:false}:{host:'postgres',database:'staging',user:'staging',password:read('database').toString().trim()})
if(local)throw Error('隔离模式使用 scripts/demo.ts，每次使用独立数据。')
const cfg={pool,master,key,kid:'staging',channel:mock(vault(master),false),price:100,renewal:100,prod,origin,adminOrigin,minimum:'0.0.0'}
const s=store(cfg)
await s.migrate()
const app=siteApp(s)
const timer=setInterval(()=>s.poll().catch(e=>console.warn(diagnostic('poll',e))),60000)
await app.listen({host:'0.0.0.0',port:port||8080})
async function finish(){clearInterval(timer);await app.close();await pool.end()}
process.on('SIGINT',finish);process.on('SIGTERM',finish)
