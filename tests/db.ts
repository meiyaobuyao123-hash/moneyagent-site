import pg from 'pg'
import {resolve} from 'node:path'
import {randomBytes,generateKeyPairSync,sign} from 'node:crypto'
import {id,vault,requestBytes} from '../src/core.ts'
import {store,mock} from '../src/store.ts'
export async function setup(){
 const schema='unit_'+randomBytes(8).toString('hex'),host=resolve('.build/pg'),base={host,user:'site',port:54718,database:'postgres',ssl:false}
 const manager=new pg.Pool(base)
 await manager.query('CREATE SCHEMA '+schema)
 const pool=new pg.Pool({...base,options:'-c search_path='+schema,max:12})
 const master=randomBytes(32),pair=generateKeyPairSync('ed25519'),channel=mock(vault(master),false)
 const s=store({pool,master,key:pair.privateKey,kid:'main',channel,price:12300,renewal:9900,prod:false,minimum:'0.0.1',origin:'https://localhost',adminOrigin:'https://admin.localhost'})
 await s.migrate()
 const count=async(name:string)=>+(await pool.query('select count(*) n from '+name)).rows[0].n
 const done=async()=>{await pool.end();await manager.query('drop schema '+schema+' cascade');await manager.end()}
 const to='demo'+'@'+'example.invalid'
 const checkout=async(lic?:string)=>{
  const o=await s.transaction(c=>s.create(c,{kind:'year',days:365},lic))
  const p={order:o.order,merchant:'demo',channel:'mock',transaction:id(),amount:o.amount,currency:'CNY'}
  return {o,p,sig:channel.signature(p)}
 }
 const client=(dev=randomBytes(16).toString('hex'))=>{
  const kp=generateKeyPairSync('ed25519'),pub=kp.publicKey.export({format:'jwk'}).x
  function request(path:string,code:string){
   const body=path==='/api/activate'?{dev,code,pub,model:'Mac Studio',version:'1.0.0',os:'15.5'}:{dev,lic:code}
   const nonce=id(),time=Date.now(),sig=sign(null,requestBytes(path,time,nonce,body),kp.privateKey).toString('base64url')
   return {body,nonce,time,sig}
  }
  const proof=(path:string,range='')=>{
   const nonce=id(),time=Date.now()
   return {'x-device-time':String(time),'x-device-nonce':nonce,'x-device-signature':sign(null,requestBytes(path,time,nonce,{range}),kp.privateKey).toString('base64url')}
  }
  return {dev,request,proof,updates:(lease:object)=>{const nonce=id(),time=Date.now();return {lease,time,nonce,sig:sign(null,requestBytes('/api/updates',time,nonce,lease),kp.privateKey).toString('base64url')}},act:(code:string)=>s.license('/api/activate',request('/api/activate',code),'test')}
 }
 return {schema,s,pool,channel,done,count,checkout,client,to,pair}
}
