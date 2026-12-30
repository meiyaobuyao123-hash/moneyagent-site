export const el=<T extends HTMLElement=HTMLElement>(selector:string,base:ParentNode=document)=>base.querySelector<T>(selector)!
export const all=(selector:string,base:ParentNode=document)=>Array.from(base.querySelectorAll<HTMLElement>(selector))
export const field=(k:string,v:string,base:ParentNode=document)=>all('[data-field="'+k+'"]',base).forEach(n=>n.textContent=v)
export const action=(k:string,fn:(e:HTMLElement)=>unknown,base:ParentNode=document)=>all('[data-act="'+k+'"]',base).forEach(n=>n.onclick=async ev=>{
 ev.preventDefault()
 if(n.dataset.busy)return
 n.dataset.busy='1'
 try{await fn(n)}catch(e){notice(e)}finally{delete n.dataset.busy}
})
export function notice(e:unknown){
 const msg=el('#status')
 msg.textContent=e instanceof Error?e.message:String(e)
}
export function marks(node:HTMLElement,values:string[]){
 node.setAttribute('aria-hidden','true')
 if(node.children.length!==values.length)node.replaceChildren(...values.map(()=>document.createElement('i')))
 values.forEach((v,i)=>node.children[i].className=v)
}
export async function api(path:string,form?:object){
 const prefix=location.pathname.startsWith('/admin/')?'/admin/api/':'/api/'
 const read=async(r:Response)=>{
  const body=await r.json()
  if(!r.ok)throw new Error(body.error||'请求失败，请刷新页面重试。')
  return body
 }
 try{
  const csrf=form?(await read(await fetch(prefix+'init',{cache:'no-store'}))).csrf:''
  const h:Record<string,string>={}
  const current=sessionStorage.getItem('checkout-number')
  if(current&&['receipt','simulate'].includes(path))h['X-Order-Id']=current
  const r=await fetch(prefix+path,form?{method:'POST',headers:{...h,'Content-Type':'application/json','X-CSRF':csrf},body:JSON.stringify(form)}:{cache:'no-store',headers:h})
  const out=await read(r)
  if(path==='orders'&&out.number)sessionStorage.setItem('checkout-number',out.number)
  return out
 }catch(e){if(e instanceof TypeError||e instanceof SyntaxError)throw Error('无法连接服务，请检查网络后重试。');throw e}
}
export function copy(t:string){return navigator.clipboard.writeText(t).then(()=>notice('已复制'),()=>notice('复制失败，请手动选择并复制。'))}
export function docState(){
 for(const n of all('details.menu'))n.addEventListener('keydown',e=>{if(e.key==='Escape'){n.removeAttribute('open');el('summary',n).focus()}})
 const update=()=>document.documentElement.toggleAttribute('data-hidden',document.hidden)
 document.addEventListener('visibilitychange',update);update()
 const io=new IntersectionObserver(entries=>entries.forEach(x=>x.target.classList.toggle('idle',!x.isIntersecting)))
 all('.dr2,.ot').forEach(n=>io.observe(n))
}
