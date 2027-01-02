// Installed into a root-owned directory, outside all site snapshots.
import {readFile,open,chmod,link,stat} from 'node:fs/promises'
import {verify,createHash,createPublicKey} from 'node:crypto'
import {strict as assert} from 'node:assert'
import pg from 'pg'
process.umask(0o077)
const dir='/srv/moneyagent-production/releases'
const [v]=process.argv.slice(2)
const db=new pg.Client({host:'/run/moneyagent-db',user:'staging',database:'staging',password:(await readFile('/etc/moneyagent-production/database','utf8')).trim(),statement_timeout:8000})
async function consent(){
 const {rows}=await db.query("select selling,exists(select 1 from audit where action='sales' and ref='settings' and reason='start') as started from sales_config where id=1")
 assert.equal(rows.length,1)
 return rows[0].selling===false && rows[0].started===false
}
async function publish(){
 if(v==='status'){
  const r=await db.query("select version,sha from releases where approved and scope='all' order by string_to_array(version,'.')::int[] desc limit 1")
  console.log(JSON.stringify({preSale:await consent(),release:r.rows[0]??null}))
  return
 }
 assert.match(v,/^0\.(?:17|18)\.[0-9]{1,4}$/)
 const pub=(await readFile(new URL('./update.pub',import.meta.url),'utf8')).trim()
 const key=createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:pub},format:'jwk'})
 const {version,signature,size,sha,notes,mode,manifestSignature}=JSON.parse(await (async()=>{
   let body='';for await(const bytes of process.stdin)body+=bytes;return body
 })())
 assert.equal(version,v)
 assert.match(sha,/^[a-f0-9]{64}$/)
 assert.ok(Number.isSafeInteger(size)&&size>=1024&&size<=1500000000)
 assert.ok(typeof notes==='string'&&notes.length>0&&notes.length<=1500&&!/[\x00-\x1f<>]/.test(notes))
 assert.ok(['confirmed','presale'].includes(mode))
 const body=['MoneyAgent/update/v2','com.wenruiwei.tradingagent.deepseek',v,size,sha].join('\n')
 // The frozen Mac signer uses literal backslash-n for the two metadata boundaries.
 for(const [msg,sig] of [[body,signature],[body+'\\n'+mode+'\\n'+notes,manifestSignature]]){
   assert.ok(verify(null,Buffer.from(msg),key,Buffer.from(sig,'base64url')))
 }
 const tmp=dir+'/.inbox/'+sha+'.part'
 const f=await open(tmp,0x20000)
 const attrs=await f.stat()
 assert.ok(attrs.isFile()&&attrs.uid===0&&attrs.size===size&&!(attrs.mode&0o022))
 const h=createHash('sha256')
 for await(const b of f.createReadStream())h.update(b)
 assert.equal(h.digest('hex'),sha)
 const target=dir+'/'+sha+'.dmg'
 await db.query('BEGIN')
 try{
  await db.query('LOCK TABLE releases IN SHARE ROW EXCLUSIVE MODE')
  await db.query('select id from sales_config where id=1 for update')
  assert.ok(mode==='confirmed'||await consent())
  assert.equal((await db.query("select 1 from releases where approved and string_to_array(version,'.')::int[]>=string_to_array($1,'.')::int[]",[v])).rowCount,0)
  await link(tmp,target).catch(async e=>{
    if(e.code!=='EEXIST')throw e
    assert.equal((await stat(target)).ino,attrs.ino)
  })
  await chmod(target,0o644)
  const r=await db.query("insert into releases(version,issued,min_os,bytes,sha,signature,notes,scope,approved) values($1,$2,'13.5',$3,$4,$5,$6,'all',true) on conflict(version) do update set issued=excluded.issued,min_os=excluded.min_os,bytes=excluded.bytes,sha=excluded.sha,signature=excluded.signature,notes=excluded.notes,scope='all',approved=true,changed=now() where releases.sha is null and not releases.approved",[v,new Date().toISOString(),size,sha,signature,notes])
  assert.equal(r.rowCount,1)
  await db.query("insert into audit(action,ref,reason) values('publish',$1,$2)",[v,'Mac 更新验签及安装包核验通过 '+sha+' '+mode+' '+notes])
  await db.query('COMMIT')
 }catch(e){await db.query('ROLLBACK');throw e}
 console.log(JSON.stringify({published:v,sha}))
}
await db.connect()
try {await publish()} finally{await db.end()}
