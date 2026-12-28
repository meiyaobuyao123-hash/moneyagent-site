import test from 'node:test'
import a from 'node:assert/strict'
import {generateKeyPairSync,randomBytes} from 'node:crypto'
import {codeInput,normalize,issue,display,device,publicKey,ticket,validate,unpack,state,policy,skew,cnDay,nextYear,visible,vault,exposure,type State} from '../src/core.ts'
test('Luhn32 整理与向量',()=>{
 const vs=['0000000000000000','7K4Q9XWD2MHTC5R8','ZYXWVTSRQPNMKJHG']
 for(const v of vs)a.equal(normalize(display(v).toLowerCase()),v)
 a.equal(codeInput('MA- OiL U'),'MA011U')
 a.equal(normalize('o'.repeat(16)),vs[0])
 for(const v of ['7K4Q9XWD2MHTC5RN','U'.repeat(16),'','0'.repeat(15)])a.throws(()=>normalize(v))
 for(let i=0;i<2000;i++){const v=issue();a.equal(v,normalize(v));a.ok(!vs.includes(v))}
})
test('设备向量和凭据密封',()=>{
 a.equal(device('00000000-0000-1000-8000-0123456789ab'),'0d304d732442254ea9cbcced191257f2')
 const v=vault(randomBytes(32)),s=issue(),x=v.seal('A',s)
 a.ok(!x.includes(s));a.notEqual(x,v.seal('A',s));a.throws(()=>v.open('B',x));a.equal(v.open('A',x),s);a.notEqual(v.mac('A',s),v.mac('B',s))
})
test('Ed25519 向量与凭据绑定',()=>{
 a.deepEqual(unpack('eyJ2IjoxLCJzZXEiOjEsImlhdCI6MTgwMDAwMDAwMH0','C_qSAvr77QdclbmYL3N5bnPUXjPY6sf3uu73OriIQB0eYKcL7MQi7Vf0XyEtfJbN2ypUHSKfjM3xBsT1exBcAQ',publicKey('A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg')),{v:1,seq:1,iat:1800000000})
 const k=generateKeyPairSync('ed25519'),keys=new Map([['primary',k.publicKey]]),p={kid:'primary',status:'active' as const,features:[],upgrade_until:null,min_safe_version:'0.1.0',seq:2,nonce:'n',lic:'l',dev:'d',pk:'k'}
 const t=ticket(p,k.privateKey,1000)
 a.equal(validate(t,keys,p).exp,2592001)
 a.equal(validate(ticket(p,k.privateKey,1000,true),keys,p).exp,null)
 for(const bad of [{nonce:'other'},{dev:'other'},{pk:'other'},{seq:3},{lic:'other'}])a.throws(()=>validate(t,keys,{...p,...bad}))
 a.throws(()=>validate({...t,data:t.data+'A'},keys,p));a.throws(()=>validate(t,new Map([['primary',generateKeyPairSync('ed25519').publicKey]]),p))
})
test('状态穷举，受限时保护操作和风险边界',()=>{
 let n=0;const seen=new Set()
 for(let mask=0;mask<512;mask++)for(const status of ['active','refunded','unbound','disabled'] as const)for(const exposure of [true,false,null])for(const offlineDays of [0,19,20,30,31,400]){
 const b=(i:number)=>!!(mask&(1<<i))
 const p:State={damaged:b(0),valid:b(1),same:b(2),security:b(3),clock:b(4),unsafe:b(5),permanent:b(6),release:'2028-01-02',until:b(7)?null:b(8)?'2028-01-01':'2028-01-02',status,exposure,offlineDays}
 const r=state(p),x=policy(r);seen.add(r)
 a.equal(x.risk,!p.damaged&&p.valid&&p.same&&status==='active'&&!p.clock&&!p.unsafe&&(p.permanent||offlineDays<30)&&(p.security||!p.until||p.until>=p.release))
 a.equal(x.protect,['ACTIVE','OFFLINE_NOTICE','WINDDOWN','UNSAFE','STALE','CLOCK'].includes(r))
 if(!p.damaged&&p.valid&&p.same&&status!=='active')a.equal(r,exposure===false?'ENDED':'WINDDOWN')
 n++
 }
 a.deepEqual(seen,new Set(['DAMAGED','UNACTIVATED','OTHER_MAC','WINDDOWN','ENDED','VERSION_NOT_COVERED','CLOCK','STALE','UNSAFE','OFFLINE_NOTICE','ACTIVE']));a.equal(n,36864)
 a.ok(!exposure(false,false,true)&&!exposure(true,true,true)&&exposure(true,false,null))
})
test('北京时间、跨年、闰日、离线、固定发布分组',()=>{
 a.equal(cnDay(Date.parse('2026-12-31T08:00:00-08:00')),'2027-01-01')
 a.equal(cnDay(Date.parse('2026-03-08T03:00:00+09:00')),'2026-03-08')
 a.equal(nextYear('2024-02-29','2023-01-01'),'2025-02-28')
 a.equal(nextYear('2024-02-28','2024-12-31'),'2025-12-31')
 a.ok(!skew(0,600000)&&skew(0,600001))
 for(let i=0;i<1000;i++)if(visible('10',String(i),false))a.ok(visible('50',String(i),false))
})

test('夏令时的两个同名时刻及换年临界点采用北京时间',()=>{
 for(const [stamp,day] of [
  ['2026-03-08T01:59:59-08:00','2026-03-08'],['2026-03-08T03:00:00-07:00','2026-03-08'],
  ['2026-11-01T01:30:00-07:00','2026-11-01'],['2026-11-01T01:30:00-08:00','2026-11-01'],
  ['2027-01-01T00:59:59+09:00','2026-12-31'],['2026-12-31T08:00:00-08:00','2027-01-01']
 ])a.equal(cnDay(Date.parse(stamp)),day)
})
