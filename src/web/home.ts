import {Grid,path} from './grid.ts'
export function home(){
 const sim=document.querySelector<HTMLElement>('.sm2')!,range=sim.querySelector('input')!,app=document.querySelector<HTMLElement>('.app')!,type=app.querySelector('.ty')!
 const fields:Record<string,HTMLElement>={}
 sim.querySelectorAll<HTMLElement>('[data-f]').forEach(x=>fields[x.dataset.f!]=x)
 const lines=Array.from(sim.querySelectorAll<HTMLElement>('[data-i]'))
 let grid=new Grid(),auto=true,gt=15,elapsed=0
 const money=(n:number)=>(n<-.004?'−':'+')+Math.abs(n).toFixed(2)
 function draw(hit:number[]=[]){
  const g=grid,x=g.snapshot()
  const values={p:Math.round(g.p).toLocaleString('en-US'),n:g.buy+' / '+g.sell+' 次',g:money(x.profit),f:'−'+x.fee.toFixed(2),l:g.dead?'止损亏损':'浮动盈亏',u:money(x.floating),a:money(x.total),t:g.dead?'触发止损，已全部平仓，策略停止':g.p<42000?'价格跌出区间，等待回到区间或触发止损':g.p>50000?'价格涨出区间，等待回到区间或触发止损':'价格在区间内，网格正常运行'}
  for(const [k,v] of Object.entries(values))if(fields[k].textContent!==v)fields[k].textContent=v
  fields.d.style.left=(g.p-40600)/108+'%'
  sim.dataset.d=g.dead?'1':'0'
  range.value=String(g.p)
  lines.forEach((x,i)=>{if(x.dataset.o!==g.slots[i])x.className=x.dataset.o=g.slots[i];if(hit.includes(i))x.classList.add('hit')})
 }
 for(let t=0;t<15;t+=.1)grid.move(path(t))
 draw()
 range.addEventListener('pointerdown',()=>auto=false)
 range.oninput=()=>{auto=false;draw(grid.move(+range.value))}
 sim.querySelector<HTMLButtonElement>('[data-act=again]')!.onclick=()=>{auto=false;grid=new Grid();draw();range.focus()}
 const reduce=matchMedia('(prefers-reduced-motion:reduce)'),visible=new Set<Element>()
 const observer=new IntersectionObserver(entries=>entries.forEach(e=>e.isIntersecting?visible.add(e.target):visible.delete(e.target)))
 observer.observe(sim);observer.observe(app)
 const line='BTC 最近一直在 42000 到 50000 之间震荡，用 1000u 开个网格'
 function typeText(t:number){
  const stage=t<5?'2':t<11?'3':t<15.6?'1':'2',n=stage==='1'?Math.floor((t-11.8)/.07):0
  if(app.dataset.s!==stage)app.dataset.s=stage
  const value=n>0?line.slice(0,n):'输入问题或交易想法'
  if(type.textContent!==value)type.textContent=value
  type.classList.toggle('on',n>0)
 }
 reduce.addEventListener('change',()=>{if(reduce.matches)typeText(0)})
 setInterval(()=>{
  if(reduce.matches||document.hidden)return
  if(visible.has(app)){elapsed=(elapsed+.05)%17;typeText(elapsed)}
  if(auto&&visible.has(sim)){gt+=.022;if(gt>60){gt=0;grid=new Grid()}draw(grid.move(path(gt)))}
 },50)
}
