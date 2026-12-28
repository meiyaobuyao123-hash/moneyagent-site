import type {Store} from './store.ts'
import {one} from './store.ts'
export type Message={to:string,type:string,info:Record<string,string>}
export async function deliver(s:Store,send:(msg:Message,key:string)=>Promise<void>){
 return s.transaction(async c=>{
  const row=await one(c,"select * from mail where sent is null and attempts<6 and send_at<=now() order by send_at limit 1 for update skip locked")
  if(!row)return false
  try{
   const msg=JSON.parse(s.v.open('mail/'+row.id,row.payload))
   await send(msg,row.id)
  }catch{
   await c.query("update mail set attempts=attempts+1,send_at=now()+interval '1 minute'*power(2,attempts) where id=$1",[row.id])
   if(row.attempts>=5)await c.query("insert into attention(ref,why) values($1,'邮件发送失败') on conflict do nothing",[row.id])
   return false
  }
  await c.query("update mail set sent=now(),payload='' where id=$1",[row.id])
  return true
 })
}
