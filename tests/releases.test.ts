import test from 'node:test'
import a from 'node:assert/strict'
import {setup} from './db.ts'
import {api} from '../src/api.ts'
import {sha} from '../src/core.ts'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
test('公开下载只读全部版本、检查摘要和断点，受限更新绑定当前授权',async t=>{
 const {s,done,pool,client,checkout}=await setup()
 const root=await mkdtemp('.build/releases-');s.cfg.releaseDir=root
 const app=api(s);t.after(async()=>{await app.close();await done();await rm(root,{recursive:true})})
 const get=(url:string,range='')=>app.inject({url,headers:{host:'localhost',range}})
 const req=(payload:any)=>app.inject({url:'/api/updates',method:'POST',headers:{host:'localhost'},payload})
 a.equal((await get('/api/download')).statusCode,404)
 const str='synthetic contents',name=sha(str),file=root+'/'+name+'.dmg'
 await writeFile(file,str)
 for(const [version,date,security,scope] of [['0.1.0','2025-01-01',false,'all'],['0.1.1','2090-01-01',false,'all'],['0.1.2','2090-01-02',true,'all'],['0.1.3','2091-01-02',true,'withdrawn']]){
  await pool.query("insert into releases(version,issued,security,scope,approved,sha,bytes,signature) values($1,$2,$3,$4,true,$5,$6,'synthetic')",[version,date,security,scope,name,str.length])
 }
 const part=await get('/api/download','bytes=1-3')
 a.equal(part.statusCode,206);a.equal(part.body,str.slice(1,4))
 a.match(String(part.headers['content-disposition']),/0\.1\.2/)
 a.equal((await get('/api/download','bytes=91-95')).statusCode,416)
 const {p,sig,o}=await checkout();await s.accept(p,sig)
 const mac=client(),lease=await mac.act((await s.transaction(c=>s.receipt(c,o.receipt))).code!)
 a.equal((await req(client().updates(lease))).statusCode,403)
 const payload=mac.updates(lease),answer=await req(payload)
 a.equal(answer.statusCode,200)
 const rows=answer.json()
 a.ok(rows.every((v:any)=>Number.isSafeInteger(v.size)&&v.size>0))
 a.deepEqual(rows.map((x:any)=>x.version),['0.1.2','0.1.1'])
 a.equal((await req(payload)).statusCode,409)
 const path=new URL(rows[0].url).pathname
 const fetchFile=(url:string,proof=mac.proof(url))=>app.inject({url,headers:{host:'localhost',...proof}})
 a.ok(path.length<60)
 a.equal((await get(path)).statusCode,403)
 a.equal((await fetchFile(path,client().proof(path))).statusCode,403)
 const first=mac.proof(path)
 a.equal((await fetchFile(path,first)).statusCode,200)
 a.equal((await fetchFile(path,first)).statusCode,409)
 const url=new URL(rows[1].url).pathname
 await pool.query("update downloads set expires=now()-interval '1 minute' where version='0.1.1'")
 a.equal((await fetchFile(url)).statusCode,403)
 const range=async(from:number,to:number)=>{
  const value='bytes='+from+'-'+to
  return app.inject({url:path,headers:{host:'localhost',range:value,...mac.proof(path,value)}})
 }
 const firstHalf=await range(0,3)
 a.equal(firstHalf.statusCode,206)
 await pool.query("update licenses set expires_at=now()-interval '1 second'")
 const expired=(await req(mac.updates(lease))).json()
 a.deepEqual(expired,[{version:'0.1.2',reason:'需要续费'}])
 // A grant already issued for this download survives expiry. A new grant needs a renewed lease.
 const tail=await range(4,str.length-1)
 a.equal(tail.statusCode,206);a.equal(firstHalf.body+tail.body,str)
 const lic=(await pool.query('select id from licenses')).rows[0].id
 const more=await checkout(lic);await s.accept(more.p,more.sig)
 const renewed=await s.license('/api/check',mac.request('/api/check',lic),'test')
 const checkAgain=await req(mac.updates(renewed))
 a.equal(checkAgain.statusCode,200)
 const after=checkAgain.json()
 a.equal(after.length,2);a.ok(after.every((x:any)=>x.url))
 a.equal((await fetchFile(new URL(after[0].url).pathname)).statusCode,200)
 await pool.query('update licenses set seq=seq+1')
 a.equal((await fetchFile(path)).statusCode,403)
 await writeFile(file,'X'+str.slice(1))
 a.equal((await get('/api/download')).statusCode,503)
})
