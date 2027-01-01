// Privileged entry point. A signature is always checked on the server with a pinned public key.
// The client provides neither SQL nor paths on the server.
import {readFile,open,chmod,link,stat} from 'node:fs/promises'
import {verify,createHash,createPublicKey} from 'node:crypto'
import {strict as assert} from 'node:assert'
import pg from 'pg'
process.umask(0o077)
const dir='/srv/moneyagent-production/releases'
const [v]=process.argv.slice(2)
assert.match(v,/^0\.(16\.[01]|17\.[01])$/)
const notes={
 '0.16.0':'新增交易环境分离、试单恢复与本机触发。默认平台模拟。实盘须本人开通并逐次确认。',
 '0.16.1':'更新市场行情和账户连接。',
 '0.17.0':'更新资产规划和软件内更新功能。',
 '0.17.1':'改进软件更新说明。'
}
const pub=(await readFile(new URL('./update.pub',import.meta.url),'utf8')).trim()
const key=createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:pub},format:'jwk'})
const inbox=dir+'/.incoming-'+v
const {version,signature,size,sha}=JSON.parse(await readFile(inbox+'.json','utf8'))
assert.equal(version,v)
assert.match(sha,/^[a-f0-9]{64}$/)
assert.ok(Number.isSafeInteger(size)&&size>0&&size<=1500000000)
assert.ok(verify(null,Buffer.from(['MoneyAgent/update/v2','com.wenruiwei.tradingagent.deepseek',v,size,sha].join('\n')),key,Buffer.from(signature,'base64url')))
const f=await open(inbox+'.dmg',0x20000) // O_NOFOLLOW on Linux
const attrs=await f.stat()
assert.ok(attrs.isFile()&&attrs.uid===0&&attrs.size===size&&!(attrs.mode&0o022))
const h=createHash('sha256')
for await(const b of f.createReadStream())h.update(b)
assert.equal(h.digest('hex'),sha)
const target=dir+'/'+sha+'.dmg'
await link(inbox+'.dmg',target).catch(async e=>{
 if(e.code!=='EEXIST')throw e
 assert.equal((await stat(target)).ino,attrs.ino)
})
await chmod(target,0o644)
const db=new pg.Client({host:'/run/moneyagent-db',user:'staging',database:'staging',password:(await readFile('/etc/moneyagent-production/database','utf8')).trim()})
await db.connect()
try{
 await db.query('BEGIN')
 await db.query('LOCK TABLE releases IN SHARE ROW EXCLUSIVE MODE')
 assert.equal((await db.query("select 1 from releases where approved and string_to_array(version,'.')::int[]>=string_to_array($1,'.')::int[]",[v])).rowCount,0)
 const r=await db.query("insert into releases(version,issued,min_os,bytes,sha,signature,notes,scope,approved) values($1,$2,'13.5',$3,$4,$5,$6,'all',true) on conflict(version) do update set issued=excluded.issued,min_os=excluded.min_os,bytes=excluded.bytes,sha=excluded.sha,signature=excluded.signature,notes=excluded.notes,scope='all',approved=true,changed=now() where releases.sha is null and not releases.approved",[v,new Date().toISOString(),size,sha,signature,notes[v]])
 assert.equal(r.rowCount,1)
 await db.query("insert into audit(action,ref,reason) values('publish',$1,$2)",[v,'Mac 更新验签及安装包核验通过 '+sha])
 await db.query('COMMIT')
}finally{await db.end()}
console.log('Published',v,sha)
