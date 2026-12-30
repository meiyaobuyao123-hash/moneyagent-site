import {readFileSync,writeFileSync} from 'node:fs'
import {PNG} from 'pngjs'
const out=['# V3.2 视觉复核','','底图在本机 Chrome 重绘，开启减少动态效果。半透明叠图用于看位置，差异图红点表示 pixelmatch 在阈值 0.1 下的差异。按页面每 240 像素高一段检查，末段按实际高度。列中数字均为百分比。此分区检测不替代每个小控件的检查。','','|页面与宽度|实图|叠图|差异图|整页|最差段|超过 2% 的起始纵坐标|','|---|---|---|---|---:|---:|---|']
let cases=0,high=0
for(const group of ['site','admin']){
 const dir='comparison/'+group+'/'
 const read=f=>readFileSync('docs/reports/'+dir+f)
 for(const {key,w,pct} of JSON.parse(read('checks.json'))){
  if(pct===undefined)continue
  const stem=key+'-'+w+'-',im=PNG.sync.read(read(stem+'diff.png'))
  const diff=[],flags=[]
  let total=0
  for(let y=0;y<im.height;y+=240){
   const a=y*im.width,b=Math.min(im.height,y+240)*im.width
   let n=0
   for(let i=4*a;i<4*b;i+=4)if(im.data[i]===255&&im.data[i+1]===0&&im.data[i+2]===0)n++
   total+=n
   const p=100*n/(b-a)
   diff.push(p)
   if(p>2)flags.push(y)
  }
  if(Math.abs(pct-100*total/(im.width*im.height))>.0001)throw Error(stem)
  out.push('|'+[key+' '+w,...['actual','overlay','diff'].map(t=>'[图]('+dir+stem+t+'.png)'),pct,Math.max(...diff).toFixed(3),flags.join('、')||'—'].join('|')+'|')
  cases++
  if(flags.length)high++
 }
}
console.log({cases,high})
out.push('','## 修订和未消除的差异','','- 首轮有 6 组超过局部阈值。授权列表已按状态改色、按北京时间表示核对时间，并区分退款与永久授权。版本页把待发草稿与已发布历史分开，保留逐条查看和撤回。四组对应的最差段均已降到 2% 以下。','- 付款成功页 390 宽，自 y=480 起的黑卡片区域差异 2.208%。对比用不可用的遮罩字串，字宽、折行不同。不把完整授权码写进截图。','- 后台概览 390 宽，自 y=960 起的待处理区域差异 2.156%。旧稿中的操作次数按过去一年统计，不能用稿中的自然年文案，导致多行。两处均保留差异证据。','- 私有测试样例与占位信息只用于对比。邮件稿按 640 原宽，另检 768、1920。没有单独的邮件手机稿。未做 C1 至 C6 的五页，桌面端输入进度、30 天离线刻度和静态状态不属于此次页面。','- 768 和 1920 检查滚动宽度和主要文字溢出，没有发现横向溢出，未对每个文案两两做遮挡检测。')
out.push('','## 本次两处复核','',
 '|页面和宽度|区域和未改动的差异率|设计|实现|叠图|单独复核|',
 '|---|---|---|---|---|---|',
 '|付款成功 390|y=480…719，2.208%|[设计，码已遮挡](comparison/site/success-390-design.png)|[实现](comparison/site/success-390-actual.png)|[同遮挡叠图](comparison/site/success-390-matched-overlay.png)|采用相同遮罩后 0%，原始差异保留在表格和 checks.json|',
 '|后台概览 390|y=960…1199，2.156%|[设计](comparison/admin/overview-390-design.png)|[实现](comparison/admin/overview-390-actual.png)|[原叠图](comparison/admin/overview-390-overlay.png)|[统一统计期后叠图](comparison/admin/overview-390-matched-overlay.png)，0.7564%|',
 '','两处原始阈值均记失败。替换文本只发生在第二次内存中的设计页，未动稿件或页面代码。删遮罩会把整段示例码写入材料，改回“今年”则与滚动 365 天的计算不符。保留原标准，待设计稿明确等宽遮罩和统计期。')
writeFileSync('docs/reports/视觉复核.md',out.join('\n')+'\n')
