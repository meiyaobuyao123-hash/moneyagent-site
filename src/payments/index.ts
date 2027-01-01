import type {Merchant,Pay} from './common.ts'
import {alipay} from './alipay.ts'
import {wechat} from './wechat.ts'
import qr from 'qrcode-generator'
export type Method='alipay'|'wechat'
export const isMethod=(v:unknown):v is Method=>v==='alipay'||v==='wechat'
export function channel(id:Method,c:Merchant,send=fetch):Pay{
 if(id==='alipay')return alipay(c,send)
 if(id==='wechat')return wechat(c,send)
 throw Error('未知收款渠道')
}
export function encode(s:string){
 if(s.length>512)throw Error()
 const q=qr(0,'M')
 q.addData(s,'Byte');q.make()
 return q.createDataURL(5,20)
}
