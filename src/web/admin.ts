import {beijingMinute as beijing} from '../public-config.ts'
import {all,api,el,marks,notice,docState} from './client.ts'
import {remaining,ticks} from './grid.ts'
docState()
const page=document.body.dataset.page!,main=el('main')
const text=(s:string,x:any,base:ParentNode=document)=>el(s,base).textContent=x??'—'
const button=(label:string,click:()=>void)=>{
 const b=document.createElement('button');b.type='button';b.className='bt b2';b.textContent=label;b.onclick=click;return b
}
const input=(form:HTMLElement,label:string,name:string,type='text',required=true)=>{
 const l=document.createElement('label'),i=document.createElement('input');l.textContent=label
 i.className='in';i.name=name;i.type=type;i.required=required;l.append(i);form.append(l);return i
}
const row=(base:HTMLElement,...values:(string|HTMLElement)[])=>{
 const line=document.createElement('div');line.className='ac2'
 for(const v of values){if(typeof v==='string'){const s=document.createElement('span');s.textContent=v;line.append(s)}else line.append(v)}
 base.append(line)
}
const names:Record<string,string>={extend:'延长有效期',grant:'确认收款并发放授权',issue:'手动发放授权码',resend:'重新发送授权码',email:'修改邮箱',rotate:'更换授权码',refund:'退款',disable:'停用',restore:'恢复',features:'开关模块',publish:'发布',withdraw:'撤回版本',draft:'保存草稿'}
function operation(action:string,ref?:string,extra:Record<string,any>={}){
 const dialog=document.createElement('dialog'),f=document.createElement('form')
 const h=document.createElement('h2');h.textContent=names[action];f.append(h)
 if(['issue','email'].includes(action))input(f,'邮箱','email','email')
 if(action==='issue')input(f,'收款金额（分，可空）','amount','number',false).min='0'
 if(action==='issue')input(f,'补发时填写已停用的原授权编号，按剩余时长发放','replaces','text',false)
 if(action==='refund'&&extra.manual){
  input(f,'已向用户退款的渠道流水号','refundRef')
  input(f,'已退款金额（分）。此处仅核销，不发送付款请求。','amount','number')
 }
 if(action==='features')for(const k of ['binance','cn_stock','futu'])input(f,k,k,'checkbox',false).checked=extra.features.includes(k)
 if(action==='extend'){
  const days=input(f,'延长天数（不更改绑定设备）','days','number')
  days.min='1';days.max='3650';days.step='1'
 }
 if(action==='grant'){
  input(f,'收款渠道（alipay 或 wechat）','method')
  input(f,'交易单号','txn')
  input(f,'实收金额（分）','amount','number').min='1'
 }
 if(['draft','publish'].includes(action))input(f,'版本号','version').value=extra.version
 input(f,'原因或备注，请勿填写敏感信息','reason')
 input(f,'新的动态验证码','pin').inputMode='numeric'
 const submit=button('确认',()=>{});submit.type='submit';submit.className='bt'
 const error=document.createElement('p');error.setAttribute('role','alert')
 f.append(submit,button('取消',()=>dialog.close()),error)
 f.onsubmit=async ev=>{
  ev.preventDefault();submit.disabled=true
  const data=Object.fromEntries(new FormData(f))
  try{
   const ok=await api('action',{...extra,...data,id:ref,action,...(action==='extend'?{days:Number(data.days)}:{}),amount:data.amount?Number(data.amount):null,features:['binance','cn_stock','futu'].filter(k=>data[k])})
   if(ok.ok)location.reload();else error.textContent='操作未完成，请查看待处理记录。'
  }catch(e){error.textContent=(e as Error).message}finally{submit.disabled=false}
 }
 dialog.append(f);document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal()
}
async function login(){
 const token=location.hash.slice(1)
 history.replaceState(null,'',location.pathname)
 const form=document.createElement('form');form.className='loginform'
 if(token){
  const {secret}=await api('setup',{token})
  const s=document.createElement('p');s.textContent='请添加到动态验证码应用。设置完成后此处不再显示。'
  const value=document.createElement('code');value.textContent=secret
  form.append(s,value)
 }
 input(form,'密码','password','password').minLength=15
 input(form,'动态验证码','pin').inputMode='numeric'
 const go=button(token?'完成设置':'登录',()=>{});go.type='submit';go.className='bt';form.append(go)
 form.onsubmit=async ev=>{ev.preventDefault();try{await api(token?'setup':'login',{token,...Object.fromEntries(new FormData(form))});location.replace('/admin/overview')}catch(e){notice(e)}}
 el('#extras').append(form)
}
function badge(node:HTMLElement,tone:string){
 const colors:Record<string,string[]>={'未激活':['#EAF0FF','#1746C7'],'长期离线':['#FFF4DF','#7A4E00'],'已停用':['#FCEDEC','#A8231E'],withdrawn:['#FCEDEC','#A8231E'],draft:['#EAF0FF','#1746C7']}
 const [bg,fg]=colors[tone]||['#E5F5ED','#07663F']
 node.style.background=bg;node.style.color=fg
}
function lastSeen(date:string,status:string){
 if(status==='refunded')return '已退款'
 if(!date)return '—'
 const t=Date.parse(date),offset=8*3600000
 const days=Math.floor((Date.now()+offset)/86400000)-Math.floor((t+offset)/86400000)
 const clock=new Date(t+offset).toISOString().slice(11,16)
 return days>=2?days+' 天前':(days===1?'昨天 ':'今天 ')+clock
}
function render(d:any){
 const items:any[]=d.items
 if(page==='overview'){
  text('.tt .sub',new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}))
  all('.kp b').forEach((x,i)=>x.textContent=d.stats[i]??'—')
  const daily=d.daily.map((x:any)=>+x.n)
  text('.pn .h3',daily.reduce((n:number,j:number)=>n+j,0))
  const bars=el('.bars');bars.replaceChildren();bars.setAttribute('aria-label','近 30 天每天售出数量')
  for(const n of daily){const i=document.createElement('i');i.style.height=n/Math.max(1,...daily)*100+'%';i.title=String(n);bars.append(i)}
  text('.bars+.lbl span',d.daily[0]?.day)
  const vs=el('.vs'),versions=new Map<string,number>()
  const counts=new Map<string,number>((d.terms??[]).map((x:any)=>[x.label,+x.n]))
  for(const label of ['一年','自定义','7 天','3 天'])versions.set(label,counts.get(label)??0)
  vs.replaceChildren();vs.setAttribute('aria-label','近 30 天按时长统计')
  all('.vl').forEach(n=>n.remove())
  for(const [k,num] of versions){const i=document.createElement('i');i.style.flex=String(num);i.style.background=['#1A56F0','#5F8BF7','#9DBBFF','#CBDAFD'][vs.children.length];vs.append(i)
   const line=document.createElement('div');line.className='vl';const label=document.createElement('span');label.append(i.cloneNode(),k)
   const b=document.createElement('b');b.textContent=num+' 个';line.append(label,b);vs.parentElement!.append(line)}
  const inbox=el('main>section>div');inbox.replaceChildren()
  for(const q of d.attention){
   const b=button(q.label||'查看',()=>location.assign(q.label==='处理'?'/admin/orders':'/admin/audit'))
   b.className='bt mb'+(q.label==='处理'?'':' b2')
   const label=document.createElement('span'),title=document.createElement('b'),desc=document.createElement('span')
   title.className='h4';title.style.fontSize='18px';title.textContent=q.why;desc.className='sub';desc.style.fontSize='16px';desc.textContent=q.info||beijing(q.at)
   label.append(title,document.createElement('br'),desc);row(inbox,label,b)
  }
  if(!d.attention.length)row(inbox,'暂无待处理事项')
 }
 if(page==='list'){
  text('.tt .sub','共 '+d.total+' 个')
  el('.tt button').onclick=()=>operation('issue')
  const tpl=el('tbody tr'),body=el('tbody'),query=el<HTMLInputElement>('main input')
  let start=0,filter='全部'
  const renderList=()=>{
   const found=items.map(item=>({...item,label:item.status!=='active'?'已停用':!item.model?'未激活':Date.parse(item.until.replace(' ','T')+':00+08:00')<=Date.now()?'已到期':Date.now()-Date.parse(item.seen)>20*86400000?'长期离线':'正常'})).filter(item=>(filter==='全部'||item.label===filter)&&[item.suffix,item.mail,item.model,item.orderId].join(' ').toLowerCase().includes(query.value.toLowerCase()))
   body.replaceChildren()
   for(const l of found.slice(start,start+6)){
    const tr=tpl.cloneNode(true) as HTMLElement
    const td=all('td',tr)
    text('b',l.suffix,tr);td[1].textContent=l.mail==='—'?'未注册':l.mail;text('.pill',l.label,tr)
    badge(el('.pill',tr),l.label)
    const days=l.history?.[0]?.days
    td[2].textContent=days===365?'一年':days?days+' 天':'—'
    td[4].textContent=l.model||'—'
    const rk=el('.rk',tr),r=remaining(l.until,Date.now(),rk.children.length)
    if((!l.start||l.start==='—')&&l.status==='active')td[5].textContent='未开始';else if(r){marks(rk,r.marks);text('.mr .sub','还剩 '+r.days+' 天',tr)}else td[5].textContent=l.status==='refunded'||(l.until&&l.until!=='—')?'—':'永久'
    el<HTMLAnchorElement>('a',td[6]).href='/admin/detail?id='+encodeURIComponent(l.id)
    body.append(tr)
   }
   const pager=all('main>div:last-child button')
   pager[0].toggleAttribute('disabled',!start);pager[1].toggleAttribute('disabled',start+6>=found.length)
   pager.forEach((n,i)=>n.onclick=()=>{start+=i?6:-6;renderList()})
  }
  query.oninput=()=>{start=0;renderList()}
  all('.sg button').forEach(b=>b.onclick=()=>{start=0;filter=b.textContent!;all('.sg button').forEach(n=>{n.classList.toggle('on',n===b);n.setAttribute('aria-pressed',String(n===b))});renderList()})
  renderList()
 }
 if(page==='detail'){
  const selected=new URL(location.href).searchParams.get('id')
  const l=items.find(i=>i.id===selected)
  if(!l){main.textContent='没有找到授权，请返回授权列表。';return}
  text('.l2','MA-••••-••••-••••-'+l.suffix);text('.l0',l.status==='active'?(!l.start||l.start==='—'?'未激活':'正常'):'已停用')
  text('.l3 span',l.model||'—');text('.l3 span:last-child',(!l.start||l.start==='—')?'未开始':l.until&&l.until!=='—'?'到期时间 '+l.until:'永久')
  all('dl dd').forEach((x,i)=>x.textContent=[l.mail,l.order,l.version||'—',l.start][i])
  const log=el('.ev');log.replaceChildren()
  for(const e of d.audit.filter((q:any)=>q.ref===l.id)){
   const li=document.createElement('li'),a=document.createElement('b'),b=document.createElement('span')
   a.style.fontWeight='500';a.textContent=names[e.action]||e.action;b.textContent=beijing(e.at)+'　'+(e.who||'后台')
   li.append(a,b);log.append(li)
  }
  const section=el('.dg>section')
  // 不按数组下标分配操作。标题不在明确的列表内时禁止执行。
  const actionsByTitle=new Map([['延长有效期','extend'],['重新发送授权码','resend'],['修改邮箱','email'],['更换授权码','rotate'],['退款并停用','refund']])
  for(const line of all('.ac2',section)){
   const title=el('b',line).textContent?.trim()||'',act=actionsByTitle.get(title)
   const b=el<HTMLButtonElement>('button',line);b.textContent=title
   if(!act){
    b.disabled=true
    el('.sub',line).textContent='没有匹配的操作，请刷新页面。'
    continue
   }
   b.onclick=()=>{
    if(act==='refund'){location.assign('/admin/orders?lic='+encodeURIComponent(l.id));return}
    operation(act,l.id)
   }
  }
  const more=document.createElement('details'),caption=document.createElement('summary')
  caption.textContent='授权状态与模块';more.append(caption)
  for(const a of [l.status==='active'?'disable':'restore','features'])more.append(button(names[a],()=>operation(a,l.id,{features:l.features})))
  section.append(more)
 }
 if(page==='release'){
  const scopes=['self','10','50','all']
  const choices=all('.stp button')
  let which=1
  const latest=d.releases.find((x:any)=>x.scope==='draft')||d.releases[0]
  el<HTMLTextAreaElement>('#note').value=latest?.notes||''
  el<HTMLInputElement>('#sec').checked=!!latest?.security
  text('.g2 h2',latest?.version||'尚无版本')
  text('.g2 .pill',latest?.approved?'更新签名已核验':'等待核验')
  badge(el('.g2 .pill'),latest?.approved?'active':'长期离线')
  choices.forEach((b,i)=>b.onclick=()=>{which=i;choices.forEach((x,j)=>{x.classList.toggle('on',i===j);x.setAttribute('aria-pressed',String(i===j))})
   const rk=el('.rk');marks(rk,ticks(rk.children.length,[0,10,20,40][i],'scope'))})
  const active=scopes.indexOf(latest?.scope)
  choices[active>=0?active:1].click()
  all('.pn button.bt').forEach((b,i)=>b.onclick=()=>operation(i?'draft':'publish',undefined,{version:latest?.version||'',scope:scopes[which],notes:el<HTMLTextAreaElement>('#note').value,security:el<HTMLInputElement>('#sec').checked}))
  const body=el('tbody'),tpl=el('tbody tr');body.replaceChildren()
  for(const r of d.releases.filter((x:any)=>x.scope!=='draft')){
   const tr=tpl.cloneNode(true) as HTMLElement,td=all('td',tr)
   text('b',r.version,tr);text('.pill',({draft:'草稿',self:'仅自己',all:'全部用户',withdrawn:'已撤回'} as any)[r.scope]||r.scope+'%',tr)
   badge(el('.pill',tr),r.scope)
   td[2].textContent=r.installs??'—';td[3].textContent=/^\d{4}-\d\d-\d\d/.test(r.issued)?beijing(r.issued).slice(0,10):'—';td[4].textContent=r.feedback??'—'
   const view=button('查看',()=>{
    const dlg=document.createElement('dialog'),h=document.createElement('h2'),p=document.createElement('p')
    h.textContent=r.version;p.textContent=r.notes||'暂无更新说明';dlg.append(h,p)
    if(r.scope!=='withdrawn')dlg.append(button('撤回版本',()=>{dlg.close();operation('withdraw',undefined,{version:r.version})}))
    dlg.append(button('关闭',()=>dlg.close()));dlg.onclose=()=>dlg.remove();document.body.append(dlg);dlg.showModal()
   })
   view.className='release-view';td[5].replaceChildren(view)
   body.append(tr)
  }
 }
 if(page==='orders'){
  const lic=new URL(location.href).searchParams.get('lic')
  const table=document.createElement('table'),head=table.createTHead().insertRow()
  table.className='order-grid'
  for(const k of ['创建时间（北京）','订单号','渠道单号','状态','金额','操作']){
   const th=document.createElement('th');th.textContent=k;head.append(th)
  }
  const tbody=table.createTBody()
  for(const o of d.orders.filter((o:any)=>!lic||o.lic===lic)){
   const tr=tbody.insertRow()
   for(const value of [beijing(o.created),o.id+(o.renew?'（续费）':''),o.txn||'—',({pending:'待付款',issued:'已发码',refunded:'已退款',expired:'已过期',review:'待人工处理',paid:'已付款'} as Record<string,string>)[o.state]||o.state,'¥'+(o.amount/100).toFixed(2)])tr.insertCell().textContent=value
   tr.insertCell().append(o.channel==='manual'&&o.state==='pending'?button('确认收款并发放授权',()=>operation('grant',o.id)):o.state==='issued'&&o.refund_request?button(o.channel==='manual'?'核销已退款':'退款',()=>operation('refund',o.id,{manual:o.channel==='manual'})):'')
  }
  if(tbody.rows.length)el('#extras').append(table)
  else el('#extras').textContent='没有匹配的订单。'

 }
 if(page==='audit')for(const a of d.audit)row(el('#extras'),beijing(a.at),names[a.action]||a.action,a.reason)
 if(d.dynamic&&page==='settings')sales().catch(notice)
 if(page==='settings')row(el('#extras'),'闲置 30 分钟后自动退出',button('退出登录',async()=>{await api('logout',{});location.replace('/admin/adminlogin')}))
}
if(page==='adminlogin')login().catch(notice)
else api('dashboard').then(d=>{render(d);main.hidden=false;if(d.experience)trial()}).catch(e=>{if(e.message.includes('登录'))location.replace('/admin/adminlogin');else notice(e)})

function trial(){
 const card=document.createElement('section'),output=document.createElement('pre')
 const title=document.createElement('h2');title.textContent='本机体验面板'
 card.append(title)
 for(const [cmd,name] of [['expire','年卡 5 分钟后到期'],['restore','恢复年卡时长'],['mail','查看模拟收件箱']]){
  card.append(button(name,async()=>{
   try{const result=await api('trial',{action:cmd})
    output.textContent=result.messages?.map((m:any)=>[m.type,m.to,...Object.values(m.fields)].join('　')).join('\n')??'已完成，请在客户端立即核对。'
   }catch(e){notice(e)}
  }))
 }
 card.append(output);main.prepend(card)
}

async function sales(){
 const state=await api('sales'),root=el('#extras')
 const heading=(label:string)=>{const h=document.createElement('h2');h.textContent=label;h.className='h3';root.append(h)}
 heading('销售设置')
 const fields=document.createElement('form')
 fields.onsubmit=e=>e.preventDefault()
 for(const [key,label] of Object.entries({company:'主体名称',contact:'客服邮箱',filing:'备案号（可不填）'})){
  input(fields,label,key,'text',false).value=state[key]
 }
 const manual=input(fields,'人工核对收款','manual','checkbox',false);manual.checked=state.manual
 const otp=input(fields,'动态验证码','pin')
 otp.inputMode='numeric';otp.autocomplete='one-time-code'
 const link=document.createElement('output')
 const submit=(command:string,extra:()=>object=()=>({}))=>async()=>{
  try{
   const r=await api('sales',{command,pin:otp.value,...extra()})
   if(r.link)link.textContent=r.link
   else location.reload()
  }catch(error){notice(error)}finally{otp.value=''}
 }
 root.append(fields)
 row(root,button('保存销售设置',submit('details',()=>({company:fields.elements.namedItem('company') instanceof HTMLInputElement?(fields.elements.namedItem('company') as HTMLInputElement).value:'',contact:(fields.elements.namedItem('contact') as HTMLInputElement).value,filing:(fields.elements.namedItem('filing') as HTMLInputElement).value,manual:manual.checked}))),
  button(state.selling?'暂停销售':'开始销售',submit(state.selling?'pause':'start')))
 for(const [method,label,names] of [
  ['alipay','支付宝',{appid:'应用编号',seller:'卖家编号',privateKey:'应用私钥（PEM）',publicKey:'支付宝公钥（PEM）'}],
  ['wechat','微信支付',{mchid:'商户号',appid:'应用编号',serial:'商户证书序列号',keyid:'微信支付公钥编号',privateKey:'商户私钥（PEM）',publicKey:'微信支付公钥（PEM）',v3:'APIv3 密钥'}]
 ] as const){
  heading(label)
  const block=document.createElement('form')
  block.autocomplete='off';block.onsubmit=e=>e.preventDefault()
  const values=Object.entries(names).map(([id,title])=>{
   const field=input(block,title,id,id==='privateKey'||id==='v3'?'password':'text')
   field.autocomplete='off'
   if(id.endsWith('Key'))field.onpaste=e=>{
    const pem=e.clipboardData?.getData('text/plain')
    if(pem){e.preventDefault();field.value=pem.replace(/\r?\n/g,'\\n')}
   }
   return field
  })
  row(root,state.channels?.includes(method)?'已验证，凭据不回显':'未配置')
  root.append(block)
  row(root,button('验证并保存'+label,async()=>{
   try{await submit('payment',()=>({method,config:Object.fromEntries(values.map(x=>[x.name,x.value.replaceAll('\\n','\n')]))}))()}
   finally{for(const field of values)field.value=''}
  }))
 }
 heading('发信邮箱')
 row(root,state.login?'已填写':'尚未填写',beijing(state.modified))
 const smtp=document.createElement('form');smtp.onsubmit=e=>e.preventDefault()
 for(const [key,label] of Object.entries({host:'服务器（端口 465）',user:'账号',password:'密码',from:'发件邮箱'})){
  input(smtp,label,key,key==='password'?'password':'text').autocomplete='off'
 }
 root.append(smtp)
 row(root,button('发送测试邮件并保存',submit('smtp',()=>Object.fromEntries(new FormData(smtp)))))
 heading('体验购买')
 row(root,button('生成一次性链接',submit('invite')),button('停用全部体验授权',submit('revoke')))
 root.append(link)
 heading('客服消息')
 for(const m of state.messages)row(root,m.at,m.body)
}
