import {publicRelease} from './public-config.ts'
import type {FastifyInstance} from 'fastify'
import {createPublicKey,verify,createHash} from 'node:crypto'
import {open} from 'node:fs/promises'
import {resolve} from 'node:path'
import {id,visible,unpack,publicKey,requestBytes,sha} from './core.ts'
import {check,one,type Store} from './store.ts'

export function releases(app:FastifyInstance,s:Store,root:string){
 const {cfg,v}=s
 const order=" order by issued desc,string_to_array(version,'.')::int[] desc"
 const files="select * from releases where approved and signature is not null and issued is not null and sha is not null"
 const includes=(row:any,lic:any)=>visible(row.scope,lic.id,lic.tester)
 const verified=new Map<string,string>()
 async function download(row:any,r:any,rep:any){
  check(row&&/^[a-f0-9]{64}$/.test(row.sha)&&/^\d+\.\d+\.\d+$/.test(row.version),'尚无可用的正式安装包。',404)
  const file=await open(resolve(root,row.sha+'.dmg'),'r')
  try{
   const {size,mtimeMs,ctimeMs,ino,dev}=await file.stat()
   check(size===+row.bytes&&size>0,'文件大小不符。',503)
   const fingerprint=[dev,ino,size,mtimeMs,ctimeMs].join('/')
   if(verified.get(row.sha)!==fingerprint){
   const h=createHash('sha256')
   for await(const x of file.createReadStream({autoClose:false,start:0}))h.update(x)
   check(h.digest('hex')===row.sha,'文件校验失败。',503)
   verified.set(row.sha,fingerprint)
   }
   const range=r.headers.range
   let start=0,end=size-1
   rep.header('Accept-Ranges','bytes').header('Content-Disposition','attachment; filename="MoneyAgent_'+row.version+'_aarch64.dmg"')
   if(range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(range)
    if(!m||(!m[1]&&!m[2])){await file.close();return rep.code(416).header('Content-Range','bytes */'+size).send()}
    start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]))
    if(m[1]&&m[2])end=Math.min(size-1,Number(m[2]))
    if(start>end||start>=size){await file.close();return rep.code(416).header('Content-Range','bytes */'+size).send()}
    rep.code(206).header('Content-Range','bytes '+start+'-'+end+'/'+size)
   }
   return rep.type('application/octet-stream').header('Content-Length',end-start+1).send(file.createReadStream({start,end,autoClose:true}))
  }catch(e){await file.close();throw e}
 }
 app.get('/api/public-release',async(_r,rep)=>{
  const row=(await cfg.pool.query(files+" and scope='all'"+order+' limit 1')).rows[0]
  rep.header('Cache-Control','no-store')
  const release=publicRelease(row)
  check(release,'尚无可用的正式安装包。',404)
  return release
 })
 app.get('/api/download',async(r,rep)=>{
  const latest=(await cfg.pool.query(files+" and scope='all'"+order+' limit 1')).rows[0]
  return download(latest,r,rep)
 })
 app.post('/api/updates',async r=>{
  const {lease,nonce,time,sig}=r.body as any
  let t
  try{t=unpack(lease.data,lease.sig,createPublicKey(cfg.key))}catch{check(false,'请先核对授权。',403)}
  check(t.v===2&&t.kid===cfg.kid&&t.status==='active'&&(!t.exp||t.exp*1000>Date.now())&&Number.isSafeInteger(time)&&Math.abs(time-Date.now())<300000&&/^[\w-]{20,80}$/.test(nonce),'通行证已失效。',403)
  return s.transaction(async c=>{
   const l=await one(c,"select l.*,d.pub from licenses l join devices d on d.lic=l.id where l.id=$1 and d.dev=$2 and l.status='active' and l.seq=$3 for update",[t.lic,t.dev,t.seq])
   check(l&&sha(Buffer.from(l.pub,'base64url'))===t.pk&&typeof sig==='string'&&verify(null,requestBytes('/api/updates',time,nonce,lease),publicKey(l.pub),Buffer.from(sig,'base64url')),'无法验证设备。',403)
   check(await one(c,'insert into nonce(lic,value) values($1,$2) on conflict do nothing returning value',[l.id,nonce]),'重复请求。',409)
   const rows=(await c.query(files+order)).rows.filter(x=>includes(x,l)),last=rows.find(x=>!x.security)
   if(l.expires_at&&+l.expires_at<=Date.now())return rows.length?[{version:rows[0].version,reason:'需要续费'}]:[]
   const result=[]
   for(const x of rows.filter(x=>x.security||x===last)){
    const size=Number(x.bytes)
    check(Number.isSafeInteger(size)&&size>0,'更新包大小错误。',503)
    const value=id()
    await c.query("insert into downloads(digest,lic,seq,dev,version) values($1,$2,$3,$4,$5)",[v.mac('file',value),t.lic,t.seq,t.dev,x.version])
    result.push({version:x.version,security:x.security,sha:x.sha,signature:x.signature,notes:x.notes,minOS:x.min_os,size,issued:x.issued,url:cfg.origin+'/api/file/'+value})
   }
   return result
  })
 })
 app.get('/api/file/:grant',async(r,rep)=>{
  const path=r.url,grant=(r.params as any).grant
  const sig=r.headers['x-device-signature'],time=Number(r.headers['x-device-time']),nonce=r.headers['x-device-nonce']
  check(typeof sig==='string'&&Number.isSafeInteger(time)&&Math.abs(time-Date.now())<300000&&typeof nonce==='string'&&/^[\w-]{20,80}$/.test(nonce),'请从已激活的设备下载。',403)
  const row=await s.transaction(async c=>{
   const l=await one(c,`select l.*,d.pub,g.version from downloads g join licenses l on g.lic=l.id and g.seq=l.seq
    join devices d on d.lic=l.id and g.dev=d.dev where g.digest=$1 and g.expires>now() and l.status='active' for update`,[v.mac('file',grant)])
   check(l&&verify(null,requestBytes(path,time,nonce,{range:r.headers.range||''}),publicKey(l.pub),Buffer.from(sig,'base64url')),'链接失效，请重新核对。',403)
   const current=await one(c,files+' and version=$1',[l.version])
   check(current&&includes(current,l),'版本不可用。',403)
   check(await one(c,'insert into nonce(lic,value) values($1,$2) on conflict do nothing returning value',[l.id,nonce]),'重复请求。',409)
   return current
  })
  return download(row,r,rep)
 })
}
