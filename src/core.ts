import {createHash,createHmac,createCipheriv,createDecipheriv,randomBytes,randomInt,sign,verify,createPublicKey,type KeyObject} from 'node:crypto'
const alphabet='0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const day=86400000
export const sha=(x:string|Buffer)=>createHash('sha256').update(x).digest('hex')
export const id=()=>randomBytes(24).toString('base64url')
export function codeInput(s:string){
 const raw=s.replace(/[\s-]/g,'').toUpperCase()
 return (raw.length===18 && raw.startsWith('MA') ?raw.slice(2):raw).replaceAll('O','0').replace(/[IL]/g,'1')
}
function check(left:string){
 let sum=0
 for(let i=0;i<15;i++){const a=alphabet.indexOf(left[i])*(2-i%2);sum+=Math.floor(a/32)+a%32}
 return alphabet[(32-sum%32)%32]
}
export function normalize(s:string){
 const x=codeInput(s)
 if(x.length!==16||![...x].every(c=>alphabet.includes(c))||x[15]!==check(x)) throw Error('授权码无效')
 return x
}
export function display(x:string){return 'MA-'+normalize(x).match(/.{4}/g)!.join('-')}
export function issue(){
 for(;;){
  const a=Array.from({length:15},()=>alphabet[randomInt(32)]).join('')
  const x=a+check(a)
  if(!['0000000000000000','7K4Q9XWD2MHTC5R8','ZYXWVTSRQPNMKJHG'].includes(x))return x
 }
}
export function device(uuid:string){return sha('moneyagent-device-v1\n'+uuid.toUpperCase()).slice(0,32)}
export function vault(master:Buffer){
 if(master.length!==32)throw Error('配置缺失')
 const derive=(p:string)=>createHmac('sha256',master).update('moneyagent-v1/'+p).digest()
 return {
  mac:(kind:string,value:string)=>createHmac('sha256',derive(kind)).update(value).digest('hex'),
  seal:(kind:string,s:string)=>{
   const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',derive('store'),iv)
   c.setAAD(Buffer.from(kind))
   return Buffer.concat([iv,c.update(s,'utf8'),c.final(),c.getAuthTag()]).toString('base64url')
  },
  open:(kind:string,data:string)=>{
   const x=Buffer.from(data,'base64url'),c=createDecipheriv('aes-256-gcm',derive('store'),x.subarray(0,12))
   c.setAAD(Buffer.from(kind));c.setAuthTag(x.subarray(-16))
   return Buffer.concat([c.update(x.subarray(12,-16)),c.final()]).toString()
  }
 }
}
export function publicKey(raw:string){
 if(!/^[\w-]{43}$/.test(raw)||Buffer.from(raw,'base64url').toString('base64url')!==raw)throw Error('设备公钥格式不正确')
 return createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:raw},format:'jwk'})
}
export type Status='active'|'refunded'|'disabled'
export type Lease={v:2,activated_at?:number,lic:string,dev:string,pk:string,seq:number,iat:number,exp:number|null,status:Status,expires_at:number|null,features:string[],min_safe_version:string,kid:string,nonce:string}
export const requestBytes=(path:string,time:number,nonce:string,body:object)=>Buffer.from(['moneyagent-request-v1',path,time,nonce,sha(JSON.stringify(body))].join('\n'))
const bytes=(raw:Buffer)=>Buffer.concat([Buffer.from('moneyagent-lease-v1\n'),raw])
export function ticket(c:Omit<Lease,'v'|'exp'|'iat'>,key:KeyObject,now:number,permanent=false){
 const iat=Math.floor(now/1000),data:Lease={v:2,...c,iat,exp:permanent?null:iat+2592000}
 const raw=Buffer.from(JSON.stringify(data))
 return {kid:data.kid,data:raw.toString('base64url'),sig:sign(null,bytes(raw),key).toString('base64url')}
}
export function unpack(data:string,sig:string,key:KeyObject){
 const b=Buffer.from(data,'base64url'),s=Buffer.from(sig,'base64url')
 if(b.length>4096||b.toString('base64url')!==data||s.toString('base64url')!==sig||!verify(null,bytes(b),key,s))throw Error('无法验证通行证')
 return JSON.parse(b.toString())
}
export function validate(t:ReturnType<typeof ticket>,keys:Map<string,KeyObject>,expect:{nonce:string,seq:number,lic:string,dev:string,pk:string}){
 const k=keys.get(t.kid)
 if(!k)throw Error('无法验证通行证')
 const x:Lease=unpack(t.data,t.sig,k)
 if(x.v!==2||x.kid!==t.kid||x.nonce!==expect.nonce||x.lic!==expect.lic||x.dev!==expect.dev||x.pk!==expect.pk||!Number.isSafeInteger(x.seq)||x.seq<expect.seq||!Number.isSafeInteger(x.iat)||(x.exp!==null&&x.exp!==x.iat+2592000)||!['active','refunded','disabled'].includes(x.status)||(x.expires_at!==null&&(!Number.isSafeInteger(x.expires_at)||x.expires_at<0))||!Array.isArray(x.features)||!x.features.every(f=>['binance','cn_stock','futu'].includes(f)))throw Error('无法验证通行证')
 return x
}
export const cnDay=(ms:number)=>new Date(ms+8*3600000).toISOString().slice(0,10)
export function nextYear(today:string,last:string){
 const base=last>today?last:today
 const y=Number(base.slice(0,4))+1
 return String(y)+(base.endsWith('-02-29')?'-02-28':base.slice(4))
}
export type State={damaged:boolean,valid:boolean,same:boolean,status:Status,exposure:boolean|null,now:number,expiresAt:number|null,clock:boolean,offlineDays:number,permanent:boolean,unsafe:boolean}
export function state(p:State){
 if(p.damaged)return 'DAMAGED'
 if(!p.valid)return 'UNACTIVATED'
 if(!p.same)return 'OTHER_MAC'
 if(p.status!=='active')return p.exposure!==false?'WINDDOWN':'ENDED'
 if(p.expiresAt!==null&&p.now>=p.expiresAt)return p.exposure!==false?'EXPIRED_WINDDOWN':'EXPIRED'
 if(p.clock)return 'CLOCK'
 if(!p.permanent&&p.offlineDays>=30)return 'STALE'
 if(p.unsafe)return 'UNSAFE'
 return 'ACTIVE'
}
export function policy(x:ReturnType<typeof state>){
 const risk=x==='ACTIVE'
 const view=risk||x==='STALE'||x==='CLOCK'||x==='UNSAFE'
 return {risk,view,protect:view||x==='WINDDOWN'||x==='EXPIRED_WINDDOWN'}
}
export const skew=(now:number,floor:number)=>now<floor-600000
export function exposure(fromAgent:boolean,paper:boolean,open:boolean|null){return !paper&&fromAgent&&open!==false}
export const cohort=(lic:string)=>parseInt(sha(lic).slice(0,8),16)%100
export function visible(scope:string,lic:string,owner:boolean){
 return scope==='all'||(scope==='self'&&owner)||(['10','50'].includes(scope)&&cohort(lic)<Number(scope))
}
