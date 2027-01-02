import {readFileSync} from 'node:fs'
import {generateKeyPairSync,verify,sign} from 'node:crypto'
import assert from 'node:assert/strict'
const src=readFileSync(new URL('../ops/apex/publish.mjs',import.meta.url),'utf8')
const start=src.indexOf(" const body=['MoneyAgent/update/v2"),end=src.indexOf(" const tmp=dir",start)
assert(start>0&&end>start)
const check=new Function('assert','verify','key','v','size','sha','signature','mode','notes','manifestSignature',src.slice(start,end))
const {publicKey,privateKey}=generateKeyPairSync('ed25519')
const v='0.17.1',size=12345,hash='0'.repeat(64)
const body=['MoneyAgent/update/v2','com.wenruiwei.tradingagent.deepseek',v,size,hash].join('\n')
const make=m=>sign(null,Buffer.from(m),privateKey).toString('base64url')
const notice='测试镜像'
for(const mode of ['presale','confirmed']){
 const meta=make([body,mode,notice].join(String.raw`\n`))
 const valid=(notes=notice,flag=mode,bytes=size)=>check(assert,verify,publicKey,v,bytes,hash,make(body),flag,notes,meta)
 valid()
 assert.throws(()=>valid(notice+'！'))
 assert.throws(()=>valid(notice,mode==='presale'?'confirmed':'presale'))
 assert.throws(()=>valid(notice,mode,size+1))
}
console.log('PASS release parity 2/2 and changed notice, mode or size rejected 6/6')
