// Smoke only on an ephemeral local service. Never print or pass test secrets to the shell.
import pg from 'pg'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,realpathSync,statSync,mkdirSync,readdirSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {vault} from '../src/core.ts'
const root=realpathSync(process.argv[2])
assert.match(root,/^\/private\/tmp\/ma12\.[A-Za-z0-9]{6}$/)
assert.equal(statSync(root).mode&511,448)
assert.ok(statSync(join(root,'.moneyagent-local-v2')).isFile())
const helper=join(root,'installed/MoneyAgent.app/Contents/Resources/runtime/license-helper')
assert.ok(readFileSync(helper).includes('SIMULATE_WALL_MS'))
assert.ok(!spawnSync('/usr/bin/nm',['-u',helper],{encoding:'utf8'}).stdout.includes('SecItem'))
const db=new pg.Pool({host:join(root,'pg'),port:54729,database:'postgres',user:'demo',ssl:false})
const v=vault(readFileSync(join(root,'master.test')))
const dir=mkdtempSync(join(root,'run-sale-'))
const dev=join(dir,'license')
mkdirSync(dev,{mode:0o700})
const base='http://127.0.0.1:41871'
const jar=new Map<string,string>()
async function req(path:string,data?:any):Promise<any>{
 const csrf=data?(await req('init')).csrf:''
 const response=await fetch(base+'/api/'+path,{method:data?'POST':'GET',redirect:'error',headers:{
  cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),origin:base,...(data?{'x-csrf':csrf,'content-type':'application/json'}:{})
 },body:data?JSON.stringify(data):undefined})
 for(const c of response.headers.getSetCookie()){const [k,v]=c.split(';')[0].split('=');jar.set(k,v)}
 if(!response.ok)throw Error(path+' status '+response.status)
 return await response.json() as any
}
function device(op:string,code?:string,conflict=false,time?:number){
 const r=spawnSync(helper,[dev],{input:JSON.stringify({op,code}),encoding:'utf8',timeout:18000,env:{PATH:'/usr/bin:/bin',...(conflict?{FIXTURE_UUID:'00000000-0000-1000-8000-0123456789BC'}:{}),...(time?{SIMULATE_WALL_MS:String(time)}:{})}})
 assert.equal(r.status,conflict?1:0,'device '+op)
 const result=JSON.parse(r.stdout)
 if(conflict)assert.match(result.error,/其他设备/)
 return result
}
async function barrier(event:string){
 if(process.argv[3]!=='--supervised')return
 console.log('SYNC',event,dir.slice(root.length+1))
 await new Promise<void>((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('test host timed out')),110000)
  const stop=()=>{clearTimeout(timer);process.stdin.pause();process.stdin.off('end',end)}
  function end(){stop();reject(Error('test host stopped'))}
  process.stdin.once('end',end)
  process.stdin.resume()
  process.stdin.once('data',chunk=>{stop();if(String(chunk)==='next\n')resolve();else reject(Error('invalid test control'))})
 })
}
async function verifyGuestPrivacy(code:string){
 // A separate browser with no login cookies and only the already bound test code.
 const owner = new Map(jar)
 const order = (await req('receipt')).id
 assert.ok(order)
 jar.clear()
 try{
  const summary=await req('renew-info',{code})
  assert.deepEqual(Object.keys(summary).sort(),['suffix','until'])
  assert.ok(summary.suffix?.length===4 && typeof summary.until==='string')
  await assert.rejects(req('licenses'),/licenses status 401/)
  await assert.rejects(req('refund',{order,code}),/refund status 400/)
  await assert.rejects(req('refund',{order,txn:code}),/refund status 400/)
  const q=await db.query('select refund_request is null as untouched from orders where id=$1',[order])
  assert.ok(q.rowCount===1 && q.rows[0].untouched)
  console.log('PASS guest renewal omits identity, account inaccessible and refund denied')
 }finally{
  jar.clear()
  for(const [key,value] of owner)jar.set(key,value)
 }
}
async function pay(code?:string){
 const price=await req('quote',{kind:'year',days:365})
 await req('orders',{mode:code?'renew':'buy',consent:true,chip:'apple',...price,code})
 await req('simulate',{})
 const r=await req('receipt')
 assert.ok(r.state==='issued'&&r.code&&r.amount===price.amount)
 return r.code as string
}
try{
 assert.ok((await req('init')).mock)
 const code=await pay()
 console.log('PASS 1 anonymous simulated checkout')
 const email=randomUUID()+'@example.invalid'
 await req('pin',{email})
 const otp=(await db.query('select id,payload from mail order by send_at desc limit 10')).rows.map(m=>JSON.parse(v.open('mail/'+m.id,m.payload))).find(m=>m.to===email&&m.info.pin)
 assert.ok(otp)
 await req('login',{pin:otp.info.pin,email})
 await req('save',{code})
 const items=(await req('licenses')).items
 assert.equal(items.length,1)
 console.log('PASS 2 account, owned license')
 assert.equal(device('status').state,'UNACTIVATED')
 const active=device('activate',code)
 assert.equal(active.state,'ACTIVE')
 console.log('PASS 3 packaged activation helper')
 await barrier('active')
 const mutate=async(seconds:number)=>{
  const result=await db.query("update licenses set expires_at=now()+$1*interval '1 second' where id=$2 and tester and not exists(select 1 from trial_codes where lic=$2)",[seconds,items[0].id])
  assert.equal(result.rowCount,1)
  return device('check')
 }
 for(const n of [7,1]){
  const x=await mutate(n*86400-1)
  assert.equal(Math.ceil((x.deadline-Date.now())/86400000),n)
 }
 console.log('PASS 7 deadline feed (not window check)')
 const soon=await mutate(70)
 // Two synthetic cached tickets from this fresh directory only. Device signing material stays with the helper.
 const copies=readdirSync(dev).filter(name=>name==='pass.json'||/^[a-f0-9]{32}-pass$/.test(name))
 assert.equal(copies.length,2)
 const cache=copies.map(name=>readFileSync(join(dev,name)))
 assert.equal(device('status',undefined,false,soon.deadline-1000).state,'ACTIVE')
 assert.equal(device('status',undefined,false,soon.deadline).state,'EXPIRED_WINDDOWN')
 assert.equal(device('status').state,'EXPIRED_WINDDOWN')
 for(let i=0;i<copies.length;i++)writeFileSync(join(dev,copies[i]),cache[i])
 assert.equal(device('status',undefined,false,soon.deadline-50000).state,'EXPIRED_WINDDOWN')
 assert.equal((await mutate(-10)).state,'EXPIRED_WINDDOWN')
 console.log('PASS two synthetic cached copies cannot erase observed expiry')
 console.log('PASS 8 persisted deadline boundary, clock rollback')
 await barrier('expired')
 await pay(code)
 const renewed=device('check')
 assert.ok(renewed.online&&renewed.state==='ACTIVE'&&renewed.deadline>active.deadline)
 console.log('PASS 9 same account renewal and revalidation')
 await barrier('renewed')
 if(process.argv[3]==='--supervised')process.stdin.destroy()
 await verifyGuestPrivacy(code)
 device('activate',code,true)
 console.log('PASS 12 denial on a second synthetic device')
}finally{await db.end()}
