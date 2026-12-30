import {el,all,field,action,notice,api,copy,docState} from './client.ts'
import {timeLeft} from './grid.ts'
import {home} from './home.ts'
import {priceFor,bj} from '../terms.ts'
docState()
const page=document.body.dataset.page
const input=(s:string)=>el<HTMLInputElement>(s)
const show=(...views:string[])=>all('[data-view]').forEach(n=>n.hidden=!views.includes(n.dataset.view!))
const select=(selector:string,i:number)=>all(selector).forEach((n,j)=>{
 const on=(n.dataset.index?Number(n.dataset.index):j)===i
 n.setAttribute('aria-pressed',String(on));n.classList.toggle('on',on)
})
let code='',saved=false
const enter=(id:string,act:string)=>input(id).onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)el('[data-act="'+act+'"]').click()}
if(page==='index')home()
async function purchase(){
 const conf=await api('init')
 let i=3,mac=0,pay=0,mode=location.hash==='#renew'?'renew':'buy',step='isForm',token=0,receipt:any,quote:any
 const custom=input('#dn'),slide=input('[type=range]'),box=input('#ok'),rc=input('#rc')
 custom.value=slide.value='30'
 const days=()=>[3,7,Number(custom.value),365][i]
 const draw=async()=>{
  const n=days(),valid=i!==2||Number.isInteger(n)&&n>=8&&n<=359
  const kind=i===3?'year':i===2?'custom':'short'
  quote=null;const mark=++token
  show(step,mode==='buy'?'isNew':'isRenew',i===2?'isCustom':'')
  select('[data-option=plans]',i);select('[data-option=macs]',mac);select('[data-option=pays]',pay)
  for(const a of ['buy','renew']){const b=el('[data-act='+(a==='buy'?'toNew':'toRenew')+']');b.classList.toggle('on',mode===a);b.setAttribute('aria-pressed',String(mode===a))}
  for(const b of all('[data-option=plans]')){
   const j=Number(b.dataset.index),d=[3,7,valid?Number(custom.value):30,365][j]
   b.hidden=!conf.plans.includes(['short','short','custom','year'][j])
   const cost=priceFor(d,conf.price)/100
   field('p.price',String(cost),b);field('p.per',(j===2?d+' 天，':'')+'日均 '+(cost/d).toFixed(2)+' 元',b)
  }
  field('err','')
  if(!valid){field('tip','请输入 8 至 359 之间的天数。短期使用可选择 3 天或 7 天，360 天起按一年计价。');return}
  const amount=priceFor(n,conf.price)/100
  field('tip',n+' 天 '+amount+' 元'+(n>=204?'，再加 '+(conf.price/100-amount)+' 元可升级为一年。':'。'))
  field('len',i===3?'一年':n+' 天');field('per',(amount/n).toFixed(2));field('sum',String(amount))
  field('payText',conf.manual?'提交订单':'支付 '+amount+' 元');field('payName',pay?'微信支付':'支付宝')
  field('start',mode==='renew'?'原有效期后顺延':'首次激活时');field('cardL',mode==='renew'?'续费':'新购')
  const q=await api('quote',{kind,days:n})
  if(mark===token&&q.amount===amount*100)quote=q
 }
 for(const group of ['plans','macs','pays'])all('[data-option='+group+']').forEach(n=>n.onclick=()=>{
  const j=Number(n.dataset.index);if(group==='plans')i=j;else if(group==='macs')mac=j;else pay=j
  draw().catch(notice)
 })
 for(const n of [custom,slide])n.oninput=()=>{if(n===slide)custom.value=n.value;else slide.value=n.value;draw().catch(notice)}
 action('toNew',()=>{mode='buy';return draw()});action('toRenew',()=>{mode='renew';return draw()})
 rc.onchange=async()=>{try{const x=await api('renew-info',{code:rc.value});field('codeTip','尾号 '+x.suffix+' · '+x.until)}catch(e){notice(e)}}
 const watch=async()=>{
  const r=await api('receipt')
  if(r.state==='issued'&&r.code){location.replace('/success');return}
  if(conf.manual){field('number',r.id);field('contact',receipt?.contact||'')}
  if(step!=='isScan')return
  const clock=timeLeft(r.expires,Date.now())
  field('countdown',clock.text)
  const scale=el('[data-view=isScan] .rk')
  if(scale){scale.setAttribute('aria-hidden','true');Array.from(scale.children).forEach((n,i)=>n.className=clock.marks[i]||'')}
  if(!conf.manual&&Date.now()>=r.expires){step='isLate';await draw();return}
  setTimeout(()=>watch().catch(notice),2000)
 }
 action('go',async()=>{
  if(!box.checked||mac!==0||!quote){field('err',mac?'MoneyAgent 暂不支持 Intel 芯片，请勿购买。':'请核对时长，阅读并勾选协议。');return}
  try{receipt=await api('orders',{mode,chip:'apple',consent:true,kind:quote.kind,days:quote.days,quote:quote.quote,...mode==='renew'?{code:rc.value}:{}})}
  catch(e){await draw();throw e}
  step='isScan';await draw();await watch()
 })
 action('paid',async()=>{if(conf.mock)await api('simulate',{});await watch()})
 action('back',()=>{step='isForm';return draw()})
 if(conf.mock){all('[data-act=paid]').forEach(n=>n.textContent='模拟付款');field('scanTip','仅限本机体验，不会真实扣款。')}
 await draw()
 if(!location.hash)try{const r=await api('receipt');if(r.code)location.replace('/success');else if(r.state==='pending'){step='isScan';await draw();await watch()}}catch{}
}
if(page==='purchase')purchase().catch(notice)
if(page==='login'||page==='success'){
 show('a')
 const email=input('#em'),pin=input('#otp')
 if(page==='success'){
  api('receipt').then(r=>{
   if(!r.code)throw Error('尚未收到付款，请核对订单。')
   code=r.code;field('code',code);field('copyText','复制');field('order',r.id)
   field('paid','付款成功，'+r.amount/100+' 元，'+(r.days===365?'一年':r.days+' 天'))
   field('deadline',r.deadline);el('main').hidden=false
  }).catch(notice)
  addEventListener('beforeunload',e=>{if(code&&!saved){e.preventDefault();e.returnValue=true}})
 }
 email.oninput=()=>notice(/@(gmial|gmai|gamil)\.com$/i.test(email.value)?'邮箱域名可能有误，请核对。':'')
 const send=async()=>{
  await api('pin',{email:email.value});field('mail',email.value);show('b');pin.focus()
  const b=el<HTMLButtonElement>('[data-act=resend]');if(b){b.disabled=true;setTimeout(()=>b.disabled=false,60000)}
 }
 const login=async()=>{
  await api('login',{email:email.value,pin:pin.value})
  if(!code){location.assign('/licenses');return}
  await api('save',{code});saved=true;show('c')
 }
 for(const a of ['send','next','resend'])action(a,send)
 action('save',login)
 for(const a of ['prev','back'])action(a,()=>show('a'))
 enter('#em',page==='login'?'next':'send')
 pin.oninput=()=>{
  all('[data-field="c.t"]').forEach((n,i)=>n.textContent=pin.value[i]||'')
  if(page==='login'&&/^\d{6}$/.test(pin.value))login().catch(notice)
 }
 action('skip',()=>{field('skipT','暂不注册');field('skipD','请妥善保存授权码。');show('d')})
}
if(page==='recover'){
 show('a');let method='alipay'
 const channel=(m:string)=>{method=m;select('[data-act=ali],[data-act=wx]',m==='alipay'?0:1);field('where',m==='alipay'?'支付宝交易号':'微信支付交易单号')}
 channel(method);action('ali',()=>channel('alipay'));action('wx',()=>channel('wechat'))
 action('find',async()=>{
  const res=await api('recover',{method,txn:input('#no').value,amount:Math.round(Number(input('#amt').value)*100)})
  code=res.code;field('code',code);field('copyText','复制');show('b')
 })
 action('again',()=>{code='';field('code','');show('a')})
}
action('copy',async()=>{await navigator.clipboard.writeText(code);saved=true;notice('已复制')})
if(page==='activate'){
 const fragment=location.hash.slice(1);history.replaceState(null,'',location.pathname)
 if(/^MA-([A-Z0-9]{4}-){3}[A-Z0-9]{4}$/.test(fragment))el('#open').onclick=()=>location.assign('moneyagent://activate#'+fragment)
}
if(page==='licenses'){
 action('saveCode',async()=>{await api('save',{code:input('#saveCode').value});location.reload()})
 action('logout',async()=>{await api('logout',{});location.replace('/login')})
 api('licenses').then(({items})=>{
  for(const l of items){
   const card=document.createElement('article');card.className='license-item'
   const row=(s:string)=>{const p=document.createElement('p');p.textContent=s;card.append(p);return p}
   const button=(text:string,f:()=>Promise<void>)=>{const b=document.createElement('button');b.textContent=text;b.onclick=()=>f().catch(notice);card.append(b)}
   const suffix='尾号 '+l.suffix,number=row(suffix)
   row('绑定设备 '+(l.model||'未激活')+' · 激活 '+l.start+' · 到期 '+l.until)
   row('上次核对 '+l.seen+' · 当前版本 '+(l.version||'—'))
   button('显示授权码',async()=>{number.textContent=number.textContent===suffix?(await api('reveal',{lic:l.id})).code:suffix})
   button('续费',async()=>location.assign('/purchase#renew'))
   button('下载安装包',async()=>location.assign('/download'))
   for(const order of l.history){
    row(bj(Date.parse(order.paid))+' · '+order.days+' 天 · '+order.amount/100+' 元')
    if(order.state==='issued')button('申请退款',async()=>{
     const txn=prompt('请输入付款时的交易单号')
     if(txn){await api('refund',{order:order.id,txn});notice('申请已提交，请等待审核。')}
    })
   }
   el('#cards').append(card)
  }
 }).catch(()=>location.replace('/login'))
}
