export class Grid {
 p=46014
 slots=Array.from({length:21},(_,i)=>i<10?'b':i===10?'':'s')
 open:{side:number,v:number}[]=[]
 profit=0;fee=0;loss=0;dead=false;buy=0;sell=0
 fill(side:number,v:number){
  const last=this.open.at(-1)
  if(side>0)this.buy++;else this.sell++
  this.fee+=v/460*0.00015
  if(last&&last.side!==side){this.open.pop();this.profit+=(v-last.v)*last.side/460}
  else this.open.push({v,side})
 }
 move(to:number){
  const hit:number[]=[]
  if(this.dead||!Number.isFinite(to))return hit
  const down=to<this.p
  for(let j=0;j<21;j++){
   const i=down?20-j:j,v=42000+i*400
   if(down?v<this.p&&v>=to&&this.slots[i]==='b':v>this.p&&v<=to&&this.slots[i]==='s'){
    this.fill(down?1:-1,v);this.slots[i]=''
    if(down?i<20:i>0)this.slots[i+(down?1:-1)]=down?'s':'b'
    hit.push(i)
   }
  }
  this.p=to
  if(to<=41000||to>=51000){
   this.dead=true;this.p=to<=41000?41000:51000
   for(const lot of this.open){this.loss+=(this.p-lot.v)*lot.side/460;this.fee+=this.p/460*.00045}
   this.slots.fill('');this.open=[]
  }
  return hit
 }
 snapshot(){
  const floating=this.dead?this.loss:this.open.reduce((n,x)=>n+(this.p-x.v)*x.side/460,0)
  return {profit:this.profit,floating,fee:this.fee,total:this.profit+floating-this.fee}
 }
}
export const path=(t:number)=>46014+2050*Math.sin(t*.42)+820*Math.sin(t*1.55)+160*Math.sin(t*4.1)
export function ticks(len:number,at:number,mode:'payment'|'renewal'|'scope'){
 const i=Math.max(0,Math.min(len-1,Math.round(at)))
 return Array.from({length:len},(_,j)=>j===i?'n':(mode==='renewal'?j>i:j<i)?'b':'')
}
export function timeLeft(expires:number,now:number){
 const s=Math.max(0,Math.min(900,Math.ceil((expires-now)/1000)))
 return {s,text:[Math.floor(s/60),s%60].map(v=>String(v).padStart(2,'0')).join(':'),marks:ticks(31,Math.ceil(s/30),'payment')}
}
export function remaining(end:string,now:number,len:number){
 if(!end)return null
 const t=/^\d{4}-\d\d-\d\d$/.test(end)?Date.parse(end+'T16:00:00Z'):
  /^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(end)?Date.parse(end.replace(' ','T')+'+08:00'):NaN
 if(!Number.isFinite(t))return null
 const last=new Date(t)
 last.setUTCFullYear(last.getUTCFullYear()-1)
 const days=Math.max(0,Math.ceil((t-now)/86400000)),year=Math.round((t-last.valueOf())/86400000)
 return {days,marks:ticks(len,(1-days/year)*(len-1),'renewal')}
}
