import {priceFor,rules} from '../src/terms.ts'
declare function notice(text:string):void
const sampleTime=Date.now(),iso=(offset=0)=>new Date(sampleTime+offset*86400000).toISOString(),day=(i=0)=>new Date(sampleTime+i*86400000+28800000).toISOString().slice(0,10)
const sample={id:'preview',status:'active',suffix:'示例',mail:'demo@example.invalid',model:'MacBook Pro',version:'0.13.0',order:'DEMO-01',orderId:'DEMO-01',seen:iso(),start:day(-32),until:day(333)+' 12:00',features:[],history:[{id:'DEMO-01',days:365,paid:iso(-32),amount:rules.annual,state:'issued'}]}
const d=Number(new URL(location.href).searchParams.get('days'))
const days=Number.isInteger(d)&&(d===3||d===7||d>=8&&d<=359)?d:365
const receipt={state:'issued',code:'MA-••••-••••-••••-示例',mail:sample.mail,until:sample.until,id:sample.order,days,amount:priceFor(days),deadline:day(365)}
const demoData={mail:sample.mail,items:[sample,{...sample,id:'demo2',suffix:'备用',model:'',order:'DEMO-02',start:'—',until:'—',history:[]}],total:2,stats:[1,2,1,1],daily:Array.from({length:30},(_,i)=>({day:day(i-29),n:i%5===0||i===29?1:0})),terms:[{label:'一年',n:1}],versions:[{version:sample.version,n:1}],attention:[],orders:[{id:sample.order,created:iso(),mail:sample.mail,state:'pending',channel:'manual',amount:rules.annual,lic:sample.id}],audit:[{ref:sample.id,action:'issue',at:iso(),reason:'示例记录',who:'演示'}],releases:[{version:sample.version,notes:'版本预览',scope:'self',installs:1,issued:iso(),feedback:0}]}
let paid=false,expires=0
export async function api(name:string,form:any={}):Promise<any>{
 switch(name){
 case 'init':return {mock:true,plans:['year','custom','short'],price:rules.annual}
 case 'quote':return {...form,amount:priceFor(form.days),quote:'demo'}
 case 'orders':expires=Date.now()+900000;return {expires,amount:priceFor(form.days)}
 case 'simulate':paid=true;return {}
 case 'receipt':return document.body.dataset.page==='success'||paid?receipt:{state:expires?'pending':'none',expires}
 case 'renew-info':return sample
 case 'licenses':if(document.body.dataset.page==='login')throw Error('预览登录');return demoData
 case 'reveal':case 'recover':return receipt
 case 'dashboard':return demoData
 case 'pin':return {ok:true}
 case 'public-release':return null
 case 'save':case 'login':case 'logout':case 'refund':return {}
 default:throw Error('仅供预览，不会执行实际操作。')
 }
}
export function copy(){notice('预览版没有可用的授权码。')}
