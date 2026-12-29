// 仅在 GitHub 临时机的演练容器中运行。通过本机 HTTP 访问该容器，防止误指真实服务。
import pg from 'pg'
import {readFileSync} from 'node:fs'
import {generateKeyPairSync,sign,randomBytes,createPrivateKey} from 'node:crypto'
import {store,mock} from './src/store.ts'
import {id,requestBytes,vault} from './src/core.ts'
import assert from 'node:assert/strict'
assert.equal(process.env.MODE,'staging')
assert.equal(process.env.SITE_ORIGIN,'https://site.test')
assert.equal(process.env.DELIVERY,'off')
assert.equal(process.env.REHEARSAL,'local')
const read=n=>readFileSync('/run/site/'+n)
const master=read('storage'),pool=new pg.Pool({host:'postgres',user:'staging',database:'staging',password:read('database').toString().trim()})
const s=store({pool,master,key:createPrivateKey(read('lease')),channel:mock(vault(master),false),prod:false})
const rows=[]
try{
 for(let i=0;i<50;i++){
  const {lic}=await s.transaction(c=>s.provision(c,'case'+i+'@'+'example.invalid'))
  const sealed=(await pool.query('select sealed from licenses where id=$1',[lic])).rows[0].sealed
  const code=s.v.open('license/'+lic,sealed),pair=generateKeyPairSync('ed25519')
  const body={code,model:'Mac',dev:randomBytes(16).toString('hex'),os:'15.5',version:'1.0.0',pub:pair.publicKey.export({format:'jwk'}).x}
  const time=Date.now(),nonce=id(),sig=sign(null,requestBytes('/api/activate',time,nonce,body),pair.privateKey).toString('base64url')
  rows.push(JSON.stringify({body,time,nonce,sig}))
 }
}finally{await pool.end()}
const {request}=await import('node:http')
for(const path of ['/','/api/activate']){
 const latencies=await Promise.all(rows.map(payload=>new Promise((resolve,reject)=>{
  const start=performance.now(),post=path!=='/'
  const req=request({hostname:'127.0.0.1',port:8080,path,method:post?'POST':'GET',headers:{host:'site.test','content-type':'application/json'},timeout:8000},res=>{
   let size=0;res.on('data',b=>size+=b.length);res.on('end',()=>res.statusCode===200&&size>0?resolve(performance.now()-start):reject(Error('HTTP '+res.statusCode)))
  })
  req.on('timeout',()=>req.destroy(Error('timeout')));req.on('error',reject);req.end(post?payload:undefined)
 })))
 latencies.sort((a,b)=>a-b)
 console.log(path,'n',latencies.length,'p50_ms',latencies[24].toFixed(1),'p95_ms',latencies[47].toFixed(1),'max_ms',latencies[49].toFixed(1))
 if(latencies[47]>500)process.exitCode=1
}
