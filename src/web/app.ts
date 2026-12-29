import {beijing} from '../public-config.ts'
import {el,all,field,action,notice,api,copy,marks,docState} from './client.ts'
import {remaining,timeLeft} from './grid.ts'
import {home} from './home.ts'
docState()
const page=document.body.dataset.page
const show=(key:string)=>all('[data-view]').forEach(n=>n.hidden=n.dataset.view!==key)
const typo=(s:string)=>/@(gmial|gmai|gamil)\.com$/i.test(s)
const enter=(id:string,act:string)=>el(id).onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)el('[data-act="'+act+'"]').click()}
if(page==='index')home()
if(page==='purchase'){
 const mail=el<HTMLInputElement>('#mail'),box=el<HTMLInputElement>('#ok')
 const select=(key:string)=>el('[data-option="'+key+'"][aria-pressed=true]').dataset.index
 const err=(m:string)=>el('[data-error]').textContent=m
 mail.oninput=()=>err(typo(mail.value)?'邮箱域名可能有误，请核对。':'')
 all('[data-option]').forEach(b=>b.onclick=()=>{
  for(const a of all('[data-option="'+b.dataset.option+'"]')){a.classList.toggle('on',a===b);a.setAttribute('aria-pressed',String(a===b))}
  err(select('macs')==='1'?'MoneyAgent 暂不支持 Intel 芯片，请先不要购买。':'')
 })
 let timer=0,run=0
 const stop=()=>{clearInterval(timer);run++}
 async function check(){
  const x=await api('receipt')
  if(x.state==='issued')location.assign('/success')
  else if(x.state==='expired'){stop();show('isLate')}
  else if(x.state==='review'){stop();notice('付款信息需要人工核对，请联系客服。')}
  return x
 }
 const renew=sessionStorage.getItem('renew')
 if(renew){
  mail.required=false;mail.closest('section')!.hidden=true
  all('[data-cfg=price]').forEach(x=>x.textContent='续费价待定')
  api('init').then(x=>all('[data-cfg=price]').forEach(n=>n.textContent='¥'+(x.renewal/100).toFixed(2))).catch(notice)
 }
 action('go',async()=>{
  if(/MicroMessenger/i.test(navigator.userAgent))return err('请在浏览器中打开。')
  if(innerWidth<=640&&!el('[data-view=manual]')){
   err('请在电脑上打开付款')
   if(!el('#copy-link')){const b=document.createElement('button');b.className='bt b2';b.id='copy-link';b.textContent='复制链接';b.onclick=()=>copy(location.origin+'/purchase');el('[data-error]').after(b)}
   return
  }
  if(select('macs')==='1')return err('MoneyAgent 暂不支持 Intel 芯片，请先不要购买。')
  if(!renew&&(!mail.value.trim()||!mail.checkValidity())){mail.focus();return err('邮箱格式不正确。')}
  if(!box.checked){box.focus();return err('请先阅读并勾选协议。')}
  const cfg=await api('init')
  if(!cfg.mock&&!(cfg.manual&&el('[data-view=manual]')))return err('当前无法付款，请稍后再试。')
  const order=await api(renew?'renew':'orders',{email:renew?undefined:mail.value,lic:renew||undefined,chip:'apple',consent:true})
  stop()
  if(cfg.manual){
   sessionStorage.removeItem('renew')
   field('number',order.number);field('contact',order.contact)
   show('manual');el('[data-view=manual] h2').focus()
   return
  }
  show('isScan');field('payment',select('pays')==='0'?'支付宝':'微信支付')
  all('[data-cfg=price]').forEach(n=>n.textContent='¥'+(order.amount/100).toFixed(2))
  el('.qr h2').textContent='模拟付款'
  el('[data-qr]').replaceChildren()
  const demo=document.createElement('button');demo.className='bt';demo.textContent='模拟成功，不扣款';demo.onclick=async()=>{demo.disabled=true;try{await api('simulate',{});await check()}catch(e){notice(e);demo.disabled=false}}
  el('[data-qr]').append(demo);demo.focus()
  const current=run
  let busy=false
  const tick=()=>{
   const t=timeLeft(order.expires,Date.now())
   el('[data-counter]').textContent=t.text
   marks(el('.qt .rk'),t.marks)
   if(!t.s){stop();show('isLate')}
   else if(t.s%3===0&&!busy&&current===run){busy=true;check().catch(notice).finally(()=>busy=false)}
  }
  timer=window.setInterval(tick,1000);tick()
 })
 action('back',()=>{stop();show('isForm')});action('paid',async()=>{if((await check()).state==='pending')notice('还没有收到付款结果，请稍后再试。')})
}
if(page==='success'){
 el('main').hidden=true
 api('receipt').then(x=>{
  if(!x.code)throw Error('暂未发码，请到“我的授权”查看。')
  sessionStorage.removeItem('renew')
  field('code',x.code);field('mail',x.mail);field('until',x.until||'永久')
  all('[data-cfg=order]').forEach(n=>n.textContent=x.id)
  el<HTMLAnchorElement>('[data-direct]').href='/activate#'+encodeURIComponent(x.code)
  action('resend-receipt',async()=>{await api('receipt/resend',{});notice('已安排重新发送，请查看购买时填写的邮箱。')})
  action('copy',()=>copy(x.code));el('main').hidden=false
 }).catch(()=>{location.replace('/login')})
}
if(page==='activate'){
 const raw=location.hash.substring(1)
 history.replaceState(null,'','/activate')
 el('#open').setAttribute('href',/^MA-(?:[A-Z0-9]{4}-){3}[A-Z0-9]{4}$/.test(raw)?'moneyagent://activate#'+raw:'moneyagent://activate')
}
if(page==='login'){
 const em=el<HTMLInputElement>('#em'),pin=el<HTMLInputElement>('#otp'),again=el<HTMLButtonElement>('[data-act=resend]')
 let timer=0
 async function send(){
  if(!em.value||!em.checkValidity())return notice('邮箱格式不正确。')
  await api('pin',{email:em.value})
  show('b');pin.value='';pin.focus();draw()
  let seconds=60;clearInterval(timer)
  again.disabled=true
  const update=()=>{again.textContent=seconds?seconds+' 秒后可以重新发送。':'重新发送';if(!seconds){again.disabled=false;clearInterval(timer)}}
  timer=window.setInterval(()=>{seconds--;update()},1000);update()
 }
 const draw=()=>{pin.value=pin.value.replace(/\D/g,'');all('.os i').forEach((x,i)=>{x.textContent=pin.value[i]||'';x.className=i<pin.value.length?'f':i===pin.value.length?'cur':''})}
 pin.oninput=draw;enter('#em','next');enter('#otp','signin')
 action('next',send);action('resend',send);action('prev',()=>{show('a');em.focus()})
 action('signin',async()=>{await api('login',{email:em.value,pin:pin.value});location.replace('/licenses')})
}
if(page==='licenses'){
 action('logout',async()=>{await api('logout',{});sessionStorage.removeItem('renew');location.replace('/login')})
 api('licenses').then(({items,mail})=>{
  field('mail',mail)
  if(!items.length)el('#empty').textContent='这个邮箱还没有授权。'
  const tpl=el('.lg3')
  for(const item of items){
   const card=tpl.cloneNode(true) as HTMLElement
   card.hidden=false;el('#empty').before(card)
   const masked='MA-••••-••••-••••-'+item.suffix
   for(const [k,v] of Object.entries({code:masked,until:item.until||'永久',model:item.model||'未绑定',seen:beijing(item.seen)||'—',version:item.version||'—',left:String(item.left),start:item.start}))field(k,v,card)
   el('.l0',card).textContent=item.status!=='active'?'已停用':item.model?'使用中':'未激活'
   let shown=false
   action('eye',async n=>{const x=shown?masked:(await api('reveal',{lic:item.id})).code;field('code',x,card);shown=!shown;n.textContent=shown?'隐藏授权码':'显示授权码'},card)
   const rk=el('.pe .rk',card),r=remaining(item.until,Date.now(),rk.children.length)
   if(r){marks(rk,r.marks);field('days',String(r.days),card)}else el('.pe',card).hidden=true
   const ask=el('[data-view=asking]',card),btn=el('[data-act=ask]',card)
   if(!item.model)btn.hidden=true
   action('ask',()=>{ask.hidden=false;el('[data-act=no]',ask).focus()},card)
   action('no',()=>{ask.hidden=true;btn.focus()},card)
   action('unbind',async()=>{await api('unbind-web',{lic:item.id});location.reload()},card)
   action('renew',()=>{sessionStorage.setItem('renew',item.id);location.assign('/purchase')},card)
   if(item.status!=='active')el('[data-act=renew]',card).hidden=true
   const order=el('section:last-of-type dd',card)
   if(order)order.textContent=item.order||'—'
  }
  tpl.remove()
 }).catch(()=>location.replace('/login'))
}
