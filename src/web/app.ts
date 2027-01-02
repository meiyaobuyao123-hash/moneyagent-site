import {el,all,field,action,notice,api,copy,docState} from './client.ts'
import {timeLeft} from './grid.ts'
import {beijingMinute} from '../public-config.ts'
import {home} from './home.ts'
import {priceFor,bj,refundable,DAY} from '../terms.ts'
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
if(location.hash.startsWith('#experience=')){
 const value=location.hash.slice(12)
 history.replaceState(null,'',location.pathname)
 api('experience',{value}).then(()=>location.replace('/purchase?days=7')).catch(notice)
}else api('init').then(conf=>{
 if(conf.selling===undefined)return
 for(const k of ['company','filing','contact'])for(const e of all('[data-cfg="'+k+'"]'))e.textContent=conf[k]||(k==='contact'?'请使用本站留言表单':'')
 if(conf.trial){
  const badge=document.createElement('div');badge.textContent='体验状态，不会扣款'
  badge.style.cssText='position:sticky;top:0;z-index:999;background:#fff6d4;padding:10px;text-align:center;color:#593800'
  document.body.prepend(badge)
 }
 if(!conf.login&&(page==='login'||page==='success')){
  for(const e of all('[data-act=next],[data-act=send],[data-act=resend],[data-act=save]'))e.setAttribute('disabled','')
  const note=document.createElement('p');note.className='login-hint';note.textContent='登录暂未开放，可凭授权码激活。';el('#em')?.parentElement?.before(note)
 }
 if(page==='recover'&&conf.trial){
  field('where','请填写体验付款后显示的交易单号及金额。')
  for(const e of all('[data-act=ali],[data-act=wx]'))e.hidden=true
 }
}).catch(notice)
if(page==='index'){
 home()
 const note=document.querySelector('[data-release-note]')
 if(note)api('public-release').then(r=>{
  const [major,minor,patch]=String(r?.version).split('.').map(Number)
  if(!r?.hash||!(major>0||minor>=16))return
  if(major>0||minor>17||minor===17&&patch>=2)note.remove()
  else if(minor===17)note.textContent='实盘的网格和补仓还不能使用，将在 0.17.2 修复。请先用平台模拟。'
  else note.textContent='默认使用平台模拟。实盘需本人开通、设置限额、试单并逐项确认。资产规划将在后续版本提供。'
 }).catch(()=>{})
}
if(page==='download')api('public-release').then(r=>{
 if(!r||!r.version||!r.hash)return
 for(const attr of ['size','date','os','hash'])if(r[attr])for(const n of all('[data-cfg="'+attr+'"]'))n.textContent=r[attr]
 for(const n of all('.sp4 dd:first-of-type,.up .v1').filter(el=>el.matches('.v1')||el.closest('div')?.querySelector('dt')?.textContent==='版本'))n.textContent=r.version
 for(const a of all('a[data-installer]')){a.textContent='下载 '+r.version;a.removeAttribute('aria-disabled');a.setAttribute('href','/api/download')}
 const title=document.createElement('b')
 title.textContent=r.notes||'本次未提供更新说明。'
 const item=document.createElement('li');item.append(title)
 el('.up ul').replaceChildren(item)
}).catch(()=>{})
async function purchase(){
 const conf=await api('init')
 if(conf.selling!==undefined)for(const e of all('[data-act=go]'))e.toggleAttribute('disabled',!conf.selling)
 if(conf.trial)for(const e of all('[data-act=paid]'))e.hidden=false
 let i=3,mac=0,pay=0,mode=location.hash==='#renew'?'renew':'buy',step='isForm',token=0,receipt:any,quote:any
 const custom=input('#dn'),slide=input('[type=range]'),box=input('#ok'),rc=input('#rc')
 const channelNames=['alipay','wechat']
 const visible=(conf.channels??[]) as string[]
 if(visible.length){
  pay=channelNames.indexOf(visible[0])
  all('[data-option=pays]').forEach((n,i)=>{
   n.closest('section')?.removeAttribute('hidden')
   n.hidden=!visible.includes(channelNames[i])
   if(n.hidden)n.style.display='none'
  })
 }
 const allowed=[3,7,...Array.from({length:352},(_,i)=>i+8),365]
 const ruler=el('.day-ruler')
 const yearOnly=conf.plans.length===1&&conf.plans[0]==='year'
 el('[data-custom]').hidden=!conf.plans.includes('custom')
 for(const item of all('.day-ruler,.ruler-labels'))item.hidden=yearOnly
 slide.disabled=yearOnly
 const choose=(d:number)=>{
  i=d===3?0:d===7?1:d>=360&&d<=365?3:2
  if(i===2)custom.value=String(d)
 }
 custom.value='365'
 const days=()=>[3,7,Number(custom.value),365][i]
 const draw=async()=>{
  const n=days(),valid=i!==2||Number.isInteger(n)&&n>=8&&n<=359
  const kind=i===3?'year':i===2?'custom':'short'
  quote=null;const mark=++token
  show(step,mode==='buy'?'isNew':'isRenew',i===2?'isCustom':'')
  select('[data-option=macs]',mac);select('[data-option=pays]',pay)
  for(const a of ['buy','renew']){const b=el('[data-act='+(a==='buy'?'toNew':'toRenew')+']');b.classList.toggle('on',mode===a);b.setAttribute('aria-pressed',String(mode===a))}
  for(const b of all('[data-option=plans]')){
   const j=Number(b.dataset.index),d=Number(b.dataset.days)
   const enabled=conf.plans.includes(['short','short','custom','year'][j])
   b.toggleAttribute('disabled',!enabled);b.classList.toggle('on',d===n);b.setAttribute('aria-pressed',String(d===n))
   if(!enabled){field('p.price','暂未开放',b);continue}
   const cost=priceFor(d,conf.price)/100
   field('p.price',cost+' 元',b);field('p.per',j===2?d+' 天，日均 '+(cost/d).toFixed(2):'日均 '+(cost/d).toFixed(2)+' 元',b)
  }
  field('err','')
  if(!valid){field('tip','请输入 8 至 359 之间的天数。短期使用可选择 3 天或 7 天，360 天起按一年计价。');return}
  if(document.activeElement!==custom)custom.value=String(n)
  slide.value=String(allowed.indexOf(n));slide.setAttribute('aria-valuetext',n+' 天')
  const pivot=Math.round(80*Number(slide.value)/354)
  all('i',ruler).forEach((e,index)=>{
   e.className=index===pivot?'current':index<pivot?'done':''
   e.style.height=(23+77*Math.pow(1-index/80,3))+'%'
  })
  const amount=priceFor(n,conf.price)/100
  field('tip',n+' 天 '+amount+' 元'+(n>=204&&n<365&&conf.price/100>amount?'，再加 '+(conf.price/100-amount)+' 元可升级为一年。':'。'))
  field('len',i===3?'一年':n+' 天');field('per',(amount/n).toFixed(2));field('sum',String(amount))
  field('payText',conf.selling===false?'暂未开售':conf.trial?'提交体验订单':conf.manual?'提交订单':'支付 '+amount+' 元');field('payName',pay?'微信支付':'支付宝')
  field('start',mode==='renew'?'原有效期后顺延':'首次激活时');field('cardL',mode==='renew'?'续费':'付款后生成');field('cardCode','MA-****-****-****-****')
  const q=await api('quote',{kind,days:n})
  if(mark!==token)return
  if(q.amount===Math.round(amount*100)){quote=q;field('sum',String(q.amount/100))}
  else{
   const updated=await api('init')
   if(mark!==token)return
   box.checked=false
   if(updated.price!==conf.price){conf.price=updated.price;await draw()}
   field('err','价格已变，请重新核对并勾选协议。')
  }
 }
 for(const group of ['plans','macs','pays'])all('[data-option='+group+']').forEach(n=>n.onclick=()=>{
  const j=Number(n.dataset.index);if(group==='plans')choose(Number(n.dataset.days));else if(group==='macs')mac=j;else pay=j
  draw().catch(notice)
 })
 const pick=(n:number)=>{choose(n);box.checked=false;draw().catch(notice)}
 slide.oninput=()=>pick(allowed[Number(slide.value)])
 custom.oninput=()=>pick(Number(custom.value))
 custom.onblur=()=>{if(i===3)custom.value='365'}
 all('[data-step]').forEach(b=>b.onclick=()=>pick(allowed[Math.min(354,Math.max(0,Number(slide.value)+Number(b.dataset.step)))]))

 action('toNew',()=>{mode='buy';return draw()});action('toRenew',()=>{mode='renew';return draw()})
 rc.onchange=async()=>{try{const x=await api('renew-info',{code:rc.value});field('codeTip','尾号 '+x.suffix+' · '+x.until)}catch(e){notice(e)}}
 const confirmReceipt=(r:{number?:string;id?:string;contact?:string;qr?:string})=>{
  if(r.qr?.startsWith('data:image/gif;base64,')){
   const pane=el('[data-view=isScan] .qr')
   if(pane&&pane.querySelector('img')?.getAttribute('src')!==r.qr){
    pane.querySelector('img')?.remove()
    const image=document.createElement('img')
    image.alt='请扫码支付，订单十五分钟有效';image.src=r.qr
    pane.prepend(image)
   }
   field('number',r.number??r.id??'')
   field('contact','请扫码支付，订单十五分钟有效。支付完成后自动发放授权码。')
   return
  }
  if(!conf.manual&&!conf.trial)return
  field('number',r.number??r.id??'')
  field('contact',conf.trial?'体验状态，不会扣款':('请联系客服核对付款 '+(r.contact??'')))
 }
 const watch=async()=>{
  const r=await api('receipt')
  if(r.state==='issued'&&r.code){location.replace('/success');return}
  if(step!=='isScan')return
  confirmReceipt(r)
  const clock=timeLeft(r.expires,Date.now())
  field('countdown',clock.text)
  const scale=el('[data-view=isScan] .rk')
  if(scale){scale.setAttribute('aria-hidden','true');Array.from(scale.children).forEach((n,i)=>n.className=clock.marks[i]||'')}
  if(!conf.manual&&Date.now()>=r.expires){step='isLate';await draw();return}
  setTimeout(()=>watch().catch(notice),2000)
 }
 action('go',async()=>{
  if(!box.checked||mac!==0||!quote){field('err',mac?'MoneyAgent 暂不支持 Intel 芯片，请勿购买。':'请核对时长，阅读并勾选协议。');return}
  try{receipt=await api('orders',{mode,...visible.length?{channel:channelNames[pay]}:{},chip:'apple',consent:true,kind:quote.kind,days:quote.days,quote:quote.quote,...mode==='renew'?{code:rc.value}:{}})}
  catch(e){box.checked=false;await draw();throw e}
  confirmReceipt(receipt)
  step='isScan';await draw();await watch()
 })
 action('paid',async()=>{if(conf.mock||conf.trial)await api('simulate',{});await watch()})
 action('back',()=>{step='isForm';return draw()})
 if(conf.mock){all('[data-act=paid]').forEach(n=>n.textContent='模拟付款');field('scanTip','仅限本机体验，不会真实扣款。')}
 const requested=Number(new URLSearchParams(location.search).get('days'))
 if(!yearOnly&&allowed.includes(requested)&&conf.plans.includes(requested===365?'year':requested<8?'short':'custom'))choose(requested)
 await draw()
 if(!location.hash&&!location.search)try{const r=await api('receipt');if(r.state==='pending'){confirmReceipt(r);step='isScan';await draw();await watch()}}catch{}
}
if(page==='purchase')purchase().catch(notice)
if(page==='login')api('licenses').then(()=>location.replace('/licenses')).catch(()=>{})
if(page==='login'||page==='success'){
 show('a')
 const email=input('#em'),pin=input('#otp')
 if(page==='success'){
  api('receipt').then(r=>{
   if(!r.code)throw Error('尚未收到付款，请核对订单。')
   if(r.trialTxn){const p=document.createElement('p');p.textContent='体验交易单号（用于找回和退款） '+r.trialTxn;el('main h1').after(p)}
   code=r.code;field('code',code);field('copyText','复制');field('order',r.id)
   field('paid','付款成功，'+r.amount/100+' 元，'+(r.days===365?'一年':r.days+' 天'))
   const activate=el<HTMLAnchorElement>('main a[href="/activate"]')
   if(r.renew){
    saved=true
    el('main h1').textContent='续费成功'
    el('main .lead').textContent='授权码尾号 '+code.slice(-4)+'，新的到期时间为 '+r.until+'。'
    el('main .cb').hidden=true
    el('[data-field=deadline]').parentElement!.textContent='订单号 '+r.id
    activate.href='/licenses';activate.textContent='我的授权'
   }else{
    field('deadline',r.deadline)
    if(/^MA-([A-Z0-9]{4}-){3}[A-Z0-9]{4}$/.test(code))activate.href='/activate#'+code
   }
   el('main').hidden=false
  }).catch(notice)
  addEventListener('beforeunload',e=>{if(code&&!saved){e.preventDefault();e.returnValue=true}})
 }
 email.oninput=()=>notice(/@(gmial|gmai|gamil)\.com$/i.test(email.value)?'邮箱域名可能有误，请核对。':'')
 const send=async()=>{
  const r=await api('pin',{email:email.value})
  if(!r.ok){notice('本次未发送，请等 '+r.waitSeconds+' 秒再试。');return}
  if(r.trialPin)notice('体验验证码 '+r.trialPin)
  field('mail',email.value);show('b');pin.focus()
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
 const channel=(m:string)=>{method=m;select('[data-act=ali],[data-act=wx]',m==='alipay'?0:1);const wx=m==='wechat'
 field('where',wx?'微信 → 我 → 服务 → 钱包 → 账单，打开这笔付款，复制“交易单号”。':'支付宝 → 我的 → 账单，打开这笔付款，复制“订单号”。')
 field('bill',wx?'微信支付账单':'支付宝账单');field('field',wx?'交易单号':'订单号');field('cap',wx?'示意图 · 使用微信支付账单中标蓝的交易单号。':'示意图 · 使用支付宝账单中标蓝的订单号。')}
 channel(method);action('ali',()=>channel('alipay'));action('wx',()=>channel('wechat'))
 action('find',async()=>{
  const res=await api('recover',{method:(await api('init')).trial?'trial':method,txn:input('#no').value,amount:Math.round(Number(input('#amt').value)*100)})
  code=res.code;field('code',code);field('copyText','复制');show('b')
 })
 action('again',()=>{code='';field('code','');show('a')})
}
action('copy',async()=>{await navigator.clipboard.writeText(code);saved=true;field('copyText','已复制');notice('已复制')})
if(page==='activate'){
 const fragment=location.hash.slice(1);history.replaceState(null,'',location.pathname)
 if(/^MA-([A-Z0-9]{4}-){3}[A-Z0-9]{4}$/.test(fragment))el('#open').onclick=()=>location.assign('moneyagent://activate#'+fragment.slice(3).replaceAll('-',''))
}
if(page==='licenses'){
 action('saveCode',async()=>{await api('save',{code:input('#saveCode').value});location.reload()})
 action('logout',async()=>{await api('logout',{});location.replace('/login')})
 api('licenses').then(({items,mail})=>{
  field('mail',mail||'')
  const add=(parent:HTMLElement,tag:string,cls='',text='')=>{
   const n=document.createElement(tag);n.className=cls;n.textContent=text;parent.append(n);return n
  }
  if(!items.length)add(el('#cards'),'p','sub','还没有保存的授权码，请在下方添加。')
  for(const l of items){
   const card=add(el('#cards'),'article','license-item lg3'),left=add(card,'div','lgl')
   const button=(parent:HTMLElement,text:string,f:()=>Promise<void>,cls='bt')=>{
    const b=add(parent,'button',cls,text);b.onclick=()=>f().catch(notice);return b
   }
   const parsed=(v:string)=>v&&v!=='—'?Date.parse(v.replace(' ','T')+(v.length===10?'T00:00':'')+'+08:00'):NaN
   const start=parsed(l.start),end=parsed(l.until),now=Date.now()
   const remaining=Math.max(0,Math.ceil((end-now)/86400000))
   const state=l.status!=='active'?'已停用':!Number.isFinite(start)?'未激活':!Number.isFinite(end)?'永久':remaining?'使用中':'已到期'
   if(state==='已到期'&&items.length>1){
    const short=document.createElement('section');short.className='cd ol'
    const col=(a:string,b:string,strong=false)=>{const block=add(short,'div')
     add(block,strong?'b':'span','',a);add(block,'span','sub sm',b)}
    const order=l.history.at(-1)
    col('尾号 '+l.suffix,order?order.days+' 天，'+order.amount/100+' 元':'',true)
    col(l.model||'—','绑定设备');col(state,l.until)
    button(short,'续费',async()=>location.assign('/purchase#renew'),'bt b2')
    card.replaceWith(short);continue
   }
   const progress=end>start?Math.max(0,Math.min(1,(now-start)/(end-start))):0
   const ruler=(parent:HTMLElement,cls:string,n:number)=>{
    const strip=add(parent,'div',cls);strip.setAttribute('aria-hidden','true')
    const at=cls==="rk"?Math.min(n-2,2*Math.round((n/2-1)*progress)):Math.round((n-1)*progress)
    for(let i=0;i<n;i++)add(strip,'i',i===at?'n':cls==='rk'?(i>at?'b':''):i<at?'b':'')
   }
   const box=add(add(left,'div','lc'),'div','lx'),head=add(box,'div','l1')
   add(head,'span','','MoneyAgent');add(head,'span','l0',state)
   ruler(box,'lt',41)
   const foot=add(box,'div'),masked='MA-****-****-****-'+l.suffix
   const number=add(foot,'p','m l2',masked),labels=add(foot,'div','l3')
   add(labels,'span','',l.model||'尚未绑定');add(labels,'span','',end?l.until.slice(0,10)+' 到期':state)
   const eye=button(left,'显示授权码',async()=>{
    number.textContent=number.textContent===masked?(await api('reveal',{lic:l.id})).code:masked
    eye.textContent=number.textContent===masked?'显示授权码':'隐藏授权码'
   },'bt b2')
   button(left,'下载安装包',async()=>location.assign('/download'),'bt b2')
   const right=add(card,'div','box'),period=add(right,'section','cd pe'),line=add(period,'div','term-row')
   add(line,'p','big2',state==='使用中'?'剩余 '+remaining+' 天':state)
   button(line,'续费',async()=>location.assign('/purchase#renew'))
   ruler(period,'rk',60)
   const dates=add(period,'div','lbl')
   add(dates,'span','',start?l.start.slice(0,10)+' 激活':'尚未激活');add(dates,'span','',end?l.until+' 到期':state)
   const details=add(add(right,'section','cd'),'dl')
   const row=(title:string,value:string)=>{
    const pair=add(details,'div','rw');add(pair,'dt','',title);add(pair,'dd','',value||'—');return pair
   }
   row('绑定设备',l.model);row('上次核对',beijingMinute(l.seen));row('当前版本',l.version)
   for(const order of l.history){
    const detail=row('购买',(order.days===365?'一年':order.days+' 天')+'，'+order.amount/100+' 元，'+(order.paid?bj(Date.parse(order.paid)).slice(0,10):'待核对'))
    if(order.state==='issued')button(detail,'申请退款',async()=>{
     const txn=prompt('请输入付款时的交易单号')
     if(txn){await api('refund',{order:order.id,txn});notice('申请已提交，请等待审核。')}
    },'lk')
   }
  }
 }).catch(()=>location.replace('/login'))
}

if(page==='refund'){
 const slider=input('#ud'),annual=Number(slider.dataset.price)
 let days=365
 const update=()=>{
  const used=Number(slider.value),amount=priceFor(days,annual)
  const cents=refundable({days,amount,annual},0,used*DAY)
  slider.style.setProperty('--p',used/30*100+'%')
  el('#usedDays').textContent=String(used)
  el('#estimate').textContent=String(cents/100)
  el('#estimateWhy').textContent='支付 '+amount/100+' 元，扣除 '+(amount-cents)/100+' 元。'+(used<3?'不足 3 天按 3 天计算。':'')
  all('[data-refund-days]').forEach(n=>{const on=Number(n.dataset.refundDays)===days;n.classList.toggle('on',on);n.setAttribute('aria-pressed',String(on))})
 }
 all('[data-refund-days]').forEach(b=>b.onclick=()=>{days=Number(b.dataset.refundDays);update()})
 slider.oninput=update;update()
}
if(page==='contact'&&document.querySelector('.contact-form')){
 const choices=all('.fm7 .s7 button')
 let topic=0
 choices.forEach((e,i)=>e.onclick=()=>{topic=i;select('.fm7 .s7 button',i)})
 select('.fm7 .s7 button',topic)
 action('contact',async()=>{
  if(!input('#q2').reportValidity())return
  await api('support',{topic,mail:input('#q2').value,order:input('#q3').value.trim(),message:input('#q4').value})
  input('#q4').value='';notice('问题已提交，请留意邮箱。')
 })
}
