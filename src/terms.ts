// 所有金额单位均为分。程序时刻为 Unix 毫秒，日历年按 UTC+8 计算。
export const rules = {
 annual: 20000, short: [3,7], customMin:8, customMax:359, year:365,
 activationYears:1, refundDays:30, minimumDays:3, agreement:'20261230',
 production:['short','custom','year'], features:['binance','cn_stock','futu'] as string[], reminders:[30,7,1]
}
export const DAY=86400000
export type Plan = {kind:'short'|'custom'|'year',days:number}
export function plan(kind:unknown,days:unknown):Plan {
 if(typeof days==='number' && Number.isInteger(days)){
  if(kind==='short' && rules.short.includes(days))return {kind,days}
  if(kind==='year'&&days===365 || kind==='custom'&&days>rules.customMax&&days<=365)return {kind:'year',days:365}
  if(kind==='custom'&&days>=rules.customMin&&days<=rules.customMax)return {kind,days}
 }
 throw new RangeError('请选择 3 天、7 天、8 至 359 天或一年。')
}
export function priceFor(days:number,annual:number=rules.annual){
 if(!Number.isSafeInteger(days)||days<3||days>365||!Number.isSafeInteger(annual)||annual<100||annual%100)throw RangeError('价格或时长无效')
 return days>rules.customMax?annual:Math.round(annual/100*Math.sqrt(days/365))*100
}
export function anniversary(ms:number){
 const d=new Date(ms+28800000),month=d.getUTCMonth()
 d.setUTCFullYear(d.getUTCFullYear()+rules.activationYears)
 if(month!==d.getUTCMonth())d.setUTCDate(0)
 return +d-28800000
}
export const endTime=(start:number,days:number)=>days===rules.year?anniversary(start):start+days*DAY
export function periods(start:number,orders:{paid:Date,days:number,id:string,remaining_ms?:string|null}[]){
 let end=start
 return orders.map(o=>{
  const from=Math.max(end,+o.paid)
  end=o.remaining_ms?from+Number(o.remaining_ms):endTime(from,o.days)
  return {id:o.id,from,end}
 })
}
export function refundable(o:{days:number,amount:number,annual:number},from:number|null,now:number){
 if(from===null||now<from)return o.amount
 if(rules.short.includes(o.days)||now-from>rules.refundDays*DAY)return 0
 return Math.max(0,o.amount-priceFor(Math.max(rules.minimumDays,Math.ceil((now-from)/DAY)),o.annual))
}
export const due=(start:number,end:number,now:number)=>rules.reminders.filter(n=>end-start>n*DAY&&now<end&&Math.ceil((end-now)/DAY)===n)
export function bj(t:number|Date|null|'infinity'){return t==='infinity'||Number(t)===Infinity?'永久':t===null?'—':new Date(+t+28800000).toISOString().slice(0,16).replace('T',' ')}
