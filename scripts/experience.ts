// 本机专用。仅在新建的私有测试目录生成测试凭据，不访问生产服务或系统钥匙串。
import {createPrivateKey,createPublicKey,generateKeyPairSync,randomBytes,randomUUID} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync,lstatSync} from 'node:fs'
import {resolve} from 'node:path'
import {execFile} from 'node:child_process'
import pg from 'pg'
import {vault,display} from '../src/core.ts'
import {store,mock,one} from '../src/store.ts'
import {siteApp} from '../src/site.ts'
import {setupToken} from '../src/users.ts'
import {rules} from '../src/terms.ts'
process.umask(0o077)
const root=resolve(process.argv[2]||'.')
const file=(name:string)=>resolve(root,name)
const meta=lstatSync(root)
if(!meta.isDirectory()||meta.uid!==process.getuid!()||(meta.mode&511)!==448||!existsSync(file('.moneyagent-local-v2')))throw Error('非独立体验目录')
function local(name:string,make:()=>Buffer){
 const path=file(name)
 if(!existsSync(path))writeFileSync(path,make(),{mode:0o600,flag:'wx'})
 const st=lstatSync(path)
 if(!st.isFile()||st.uid!==meta.uid||(st.mode&511)!==384)throw Error('体验文件权限错误')
 return readFileSync(path)
}
const privateBytes=()=>generateKeyPairSync('ed25519').privateKey.export({format:'der',type:'pkcs8'})
const signing=(name:string)=>createPrivateKey({key:local(name,privateBytes),format:'der',type:'pkcs8'})
const key=signing('lease.test'),next=signing('next.test'),update=signing('update.test')
const pub=(k:typeof key)=>createPublicKey(k).export({format:'jwk'}).x
const pubs=JSON.stringify({main:pub(key),next:pub(next),update:pub(update)})
if(local('testing-public.json',()=>Buffer.from(pubs)).toString()!==pubs)throw Error('测试公钥不一致')
if(process.argv[3]==='prepare')process.exit(0)
const master=local('master.test',()=>randomBytes(32)),channel=mock(vault(master),false)
const pool=new pg.Pool({host:file('pg'),user:'demo',database:'postgres',port:54729,ssl:false})
const origin='http://127.0.0.1:41871',adminOrigin='http://localhost:41872'
const s=store({pool,master,key,kid:'main',channel,price:rules.annual,renewal:rules.annual,prod:false,experience:true,minimum:'0.0.1',origin,adminOrigin})
await s.migrate()
await pool.query('create table if not exists trial_codes(slot text primary key,lic uuid unique references licenses,original timestamptz)')
for(const slot of ['annual','forever']){
 if((await pool.query('select 1 from trial_codes where slot=$1',[slot])).rowCount)continue
 const o=await s.transaction(c=>s.create(c,{kind:'year',days:365}))
 const p={order:o.order,transaction:randomUUID(),amount:o.amount,merchant:'demo',channel:'mock',currency:'CNY'}
 await s.accept(p,channel.capture(p))
 await s.transaction(async c=>{
  const {lic}=await one(c,'select lic from orders where id=$1',[o.order])
  if(slot==='forever')await c.query("update licenses set perpetual=true,activation_limit='infinity',expires_at=null where id=$1",[lic])
  await c.query('insert into trial_codes(slot,lic) values($1,$2)',[slot,lic])
 })
}
const codes=await s.transaction(async c=>Object.fromEntries((await c.query('select l.id,sealed,slot from trial_codes t join licenses l on l.id=t.lic')).rows.map(r=>[r.slot,display(s.v.open('license/'+r.id,r.sealed))])))
local('trial.json',()=>Buffer.from(JSON.stringify(codes)))
if(process.argv[3]==='init'){await pool.end();process.exit(0)}
const apps=[siteApp(s),siteApp(s)]
apps[0].addHook('onRequest',async(req,rep)=>{if(req.host!==new URL(origin).host||req.url.startsWith('/admin'))return rep.code(403).send()})
apps[1].addHook('onRequest',async(req,rep)=>{if(req.host!==new URL(adminOrigin).host||!req.url.startsWith('/admin/'))return rep.code(403).send()})
for(const [i,a] of apps.entries())await a.listen({host:'127.0.0.1',port:41871+i})
const poll=setInterval(()=>s.poll().catch(()=>{}),60000)
process.once('SIGTERM',async()=>{clearInterval(poll);await Promise.all(apps.map(a=>a.close()));await pool.end()})
if(process.argv[3]!=='smoke'){
 const initialized=(await pool.query('select 1 from admins where pass is not null')).rowCount
 const token=initialized?'':await setupToken(s)
 const home=file('打开体验.html')
 writeFileSync(home,'<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>MoneyAgent 本机体验</title><h1>MoneyAgent 本机体验</h1><p>请使用模拟信息。首次设置后台的链接有效期为十五分钟。</p><a target="_blank" rel="noreferrer" href="'+origin+'/">打开官网</a>　<a target="_blank" rel="noreferrer" href="'+adminOrigin+'/admin/adminlogin#'+token+'">后台与体验收件箱</a>',{mode:0o600})
 execFile('/usr/bin/open',[home])
}
