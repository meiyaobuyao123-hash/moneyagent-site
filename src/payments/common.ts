import {createPrivateKey,createPublicKey,sign,verify,randomBytes,createHmac} from 'node:crypto'
import type {Channel,Payment} from '../store.ts'
export type Proof={p:Payment,signature:string}
export type Pay=Channel&{
 create(order:string,cents:number):Promise<string>
 close(order:string):Promise<void>
 callback(raw:string,headers:Headers):Proof
 probe():Promise<void>
}
export type Merchant=Record<string,string>
export function ok(v:unknown):asserts v {if(!v)throw Error('支付平台校验失败')}
export function signer(config:Merchant) {
 const privateKey=createPrivateKey(config.privateKey),publicKey=createPublicKey(config.publicKey)
 for(const key of [privateKey,publicKey])ok(key.asymmetricKeyType==='rsa'&&Number(key.asymmetricKeyDetails?.modulusLength)>=2048)
 const marker=randomBytes(32)
 const tag=(p:Payment)=>createHmac('sha256',marker).update(JSON.stringify(p)).digest('base64url')
 return {
  sign:(s:string)=>sign('RSA-SHA256',Buffer.from(s),privateKey).toString('base64'),
  check:(s:string,sig:string)=>ok(typeof sig==='string'&&verify('RSA-SHA256',Buffer.from(s),publicKey,Buffer.from(sig,'base64'))),
  seal(p:Payment){ok(typeof p.transaction==='string'&&p.transaction.length>0&&p.transaction.length<=128&&Number.isSafeInteger(p.amount)&&p.amount>0);return {p,signature:tag(p)}},
  verify:(p:Payment,v:string)=>tag(p)===v
 }
}
export function orderId(v:string){
 ok(/^[a-f0-9]{32}$/i.test(v))
 return v.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5').toLowerCase()
}
export function compact(id:string){const v=id.replaceAll('-','');ok(orderId(v)===id);return v}
export const form=(q:Merchant)=>Object.keys(q).sort().filter(k=>q[k]!==''&&k!=='sign').map(k=>k+'='+q[k]).join('&')
export async function body(r:Response){
 const b=await r.text();ok(b.length<131072);return b
}
