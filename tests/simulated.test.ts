import test from 'node:test'
import a from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'
import {ticket,validate,skew,policy,state,day,device,id,type Status} from '../src/core.ts'
// 合成客户端。硬件由测试夹具独立给出，拷贝整个本地状态也不能改变它。
const epoch=Date.UTC(2026,11,29),issuer=generateKeyPairSync('ed25519'),keys=new Map([['fixture',issuer.publicKey]])
const claims={kid:'fixture',lic:id(),pk:id(),dev:device('machine-A'),nonce:id(),seq:1,status:'active' as Status,features:[],min_safe_version:'1.0.0',upgrade_until:null}
const issue=(fields=claims,now=epoch)=>ticket(fields,issuer.privateKey,now)
const initial=issue()
type RecordFile={proof:typeof initial, floor:number,seq:number}
function client(hw='machine-A',saved:RecordFile={proof:initial,floor:epoch,seq:1}){
 const local=structuredClone(saved)
 function receive(proof:typeof initial,nonce:string){
  const p=validate(proof,keys,{...claims,dev:device(hw),nonce,seq:local.seq})
  local.proof=proof;local.seq=p.seq;local.floor=p.iat*1000
 }
 function read(now:number){
  const p=validate(local.proof,keys,{...claims,seq:local.seq,nonce:JSON.parse(Buffer.from(local.proof.data,'base64url').toString()).nonce})
  const clock=skew(now,local.floor)
  if(!clock)local.floor=Math.max(local.floor,now)
  return state({damaged:false,valid:true,same:p.dev===device(hw),status:p.status,exposure:false,release:'2026-12-29',until:null,security:false,clock,offlineDays:Math.floor((now-1000*p.iat)/day),permanent:false,unsafe:false})
 }
 return {local,receive,read}
}
test('G19–22、29、30 合成客户端拒绝错误签发者、设备、重放和回退',()=>{
 const c=client()
 const bad=generateKeyPairSync('ed25519')
 for(const wrong of [{...initial,data:initial.data+'A'},ticket(claims,bad.privateKey,epoch),issue({...claims,dev:device('machine-B')}),ticket({...claims,status:'disabled'},bad.privateKey,epoch)]){
  a.throws(()=>c.receive(wrong,claims.nonce));a.equal(c.read(epoch),'ACTIVE')
 }
 a.throws(()=>c.receive(initial,id()))
 c.receive(issue({...claims,status:'disabled',seq:2}),claims.nonce)
 a.throws(()=>c.receive(initial,claims.nonce));a.equal(c.read(epoch),'ENDED')
})
test('G23 拷贝全部合成文件换机，旧机不受影响',()=>{
 const a1=client(),b=client('machine-B',a1.local)
 a.equal(b.read(epoch),'OTHER_MAC');a.equal(policy(b.read(epoch)).risk,false)
 a.equal(a1.read(epoch),'ACTIVE')
})
test('C、F、G26–28 误调恢复、断网 48 小时重连、解绑后旧机离线第 31 天',()=>{
 const c=client()
 a.equal(c.read(epoch-600001),'CLOCK')
 a.equal(c.read(epoch+400*day),'STALE');a.equal(c.read(epoch),'CLOCK')
 const nonce=id()
 c.receive(issue({...claims,nonce}),nonce);a.equal(c.read(epoch),'ACTIVE')
 a.equal(c.read(epoch+2*day),'ACTIVE')
 const n=id()
 c.receive(issue({...claims,nonce:n,seq:2},epoch+2*day),n)
 const offline=client('machine-A',c.local)
 c.receive(issue({...claims,status:'unbound',seq:3},epoch+2*day),claims.nonce)
 a.equal(c.read(epoch+2*day),'ENDED')
 for(const [d,label] of [[0,'ACTIVE'],[19,'ACTIVE'],[20,'OFFLINE_NOTICE'],[30,'STALE'],[31,'STALE'],[400,'STALE']] as const){
  const s=offline.read(epoch+(2+d)*day)
  a.equal(s,label);a.equal(policy(s).risk,d<30);a.equal(policy(s).protect,true)
 }
})
