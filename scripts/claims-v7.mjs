// Local preview only. Map marketing statements to the evidence that can substantiate them.
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {load} from 'cheerio'
import assert from 'node:assert/strict'
const dir=readFileSync('.build/v71/current','utf8').trim()
const pages=['index','purchase','success','login','recover','licenses','download','terms','privacy','refund','risk','contact','404','mail','activate','500','maintenance']
const map=[
 [/实盘|自动下单|真实资金|投入资金|自动执行|撤单|挂出止损|关机|断网.*保护|交易所.*止损|实际交易/,9,'core/strategy/paper.ts','只核对模拟成交。改成“策略在本机模拟执行，未向交易所发单”。不可承诺断网保护。'],
 [/升级|备份|自动更新|恢复旧版|回退|软件内更新/,22,'desktop/license/recovery.mjs','改成“软件内更新尚未开放”。临时替身的恢复不能支持正式更新承诺。'],
 [/本机|只存|上传|留在|密钥|凭证|隐私|收集|传输|不读取|钥匙串|IP 地址|API Key|第三方/,13,'desktop/src-tauri/src/trading.rs、desktop/license/License.swift','按连接、模型、授权三条数据路径分别说明。页面不能证明存储、泄露防护或联网范围。'],
 [/分析.*风险|交易时间|NYSE|Nasdaq|纳斯达克|美国主要交易所|交易时段|政策|费率为负|RSI|长短期/,1,'desktop/frontend/main.ts','外部市场陈述和研判均未实证。去掉具体时效保证，案例标明假设日期与来源。'],
 [/目标|复核|回撤|配置方案|调仓|定期|全流程|个人的 Agent|智能体/,1,'core/strategy/preview.ts','把示例和可自动复核的功能分开。无法证明时改为“可讨论目标和草拟方案”。'],
 [/提现|交易权限|交易所连接|添加交易所|接入交易所|币安|OKX|Hyperliquid|连接交易所/,12,'ui/src/index.tsx、desktop/src-tauri/src/trading.rs','按支持的市场和只读权限列出，不承诺全部账户。'],
 [/盯盘|信号|通知|提醒|满足条件/,6,'core/strategy/watch.ts','说明只在程序正常运行并能取数时检测。不能保证推送和触发价。'],
 [/回测|模拟盘|模拟交易|模拟运行|演练|模拟成交/,9,'core/strategy/paper.ts、core/strategy/replay.ts','标明是模拟撮合，历史结果不代表未来。'],
 [/网格|定投|分批|补仓|移动止损|止损|平仓|手续费|仓位|成交|策略|参数|盈亏|价格|收益|挂单/,5,'core/strategy/paper.ts、ui/src/strategy.tsx','保留算法示意，注明模拟范围。页面不能证明同价成交、延时、收益或实盘支持。'],
 [/资产|账户总|估值|持仓/,11,'ui/src/index.tsx','说明报价、估算口径和缺项情况。截图的金额仅是示例。'],
 [/记录|判断|盈亏曲线|复盘/,10,'core/strategy/journal.ts、ui/src/paper.tsx','区分用户判断和模拟成交，不宣称每次预测可自动复核。'],
 [/额度|限额|风控|最坏损失/,14,'core/strategy/validate.ts','改为模拟参数校验，不能保证真实亏损上限。'],
 [/授权|激活|设备|续费|期限|到期|换机|电脑|台 Mac|购买后|有效期/,16,'desktop/frontend/entitlement.ts、src/terms.ts','说明预览不发码、不能激活，正式设备存储待验，期限以服务器为准。'],
 [/登录|邮箱|验证码|注册|找回|付款|支付|天数|订单|退[款费]|售价|发码|价格表/,0,'src/users.ts、src/store.ts、src/terms.ts','展示计算或账户流程，说明未开通真实收款和邮件。'],
 [/下载|安装|苹果|macOS|芯片|Apple|版本/,17,'desktop/scripts/build.py','只写实际验证的构建平台。暂不承诺开放下载或通过苹果公证。'],
 [/行情|实时|K 线|趋势|资金费|信号|新闻|研判|市场|合约|现货|永续|费率|数据/,1,'core/strategy/feed.ts','列出已验证的数据源和市场，示例不代表实时行情。'],
 [/聊天|对话|问答|模型|DeepSeek|AI|Agent/,1,'desktop/frontend/main.ts','明确模型需用户自行配置，演示对话未调用真实模型。']
]
const rows=[],counts=[]
function build(key,idx,lines) {
 const seen=new Set()
 const add=(txt,extra=false)=>{
  let s=txt.replace(/\s+/gu,' ').trim()
  if(!/[\u4e00-\u9fff]/u.test(s)||seen.has(s))return
  seen.add(s)
  const item=map.find(([rx])=>rx.test(s))
  const legal=['privacy','terms','risk','refund'].includes(key)
  const [,id,path,advice]=item||[null,0,'官网 '+key,'先按界面标签或示例说明保留。若对外承诺具体能力，补足实测后发布。']
  const page=String(idx+1).padStart(2,'0')
  const client=id?'客户端_'+String(id).padStart(2,'0')+'-1440':''
  const web='官网_'+page+'-1440'
  const evidence='[官网](./'+web+'.webp)'+(client?' · [客户端](./'+client+'.webp)':'')
  rows.push('|'+[key+(extra?' 交互':'')+' '+seen.size,s.replaceAll('|','&#124;'),path+' '+evidence,'未做',legal?'仅为条款草稿，交专业人员核对后再发布。':advice].join('|')+'|')
 }
 for(const line of lines)add(line)
 if(key==='index'){
  const t=readFileSync('src/web/home.ts','utf8')
  for(const match of t.matchAll(/['"]([^'"\n]{3,75})['"]/g)){
   if(/止损|平仓|运行中|运行|成交|收益|手续费|价格/.test(match[1]))add(match[1],true)
  }
 }
 counts.push([key,seen.size])
}
for(const [i,key] of pages.entries()){
 const file=dir+'/'+key+'.html'
 assert.ok(existsSync(file),key)
 const $=load(readFileSync(file,'utf8'))
 $('style,script,nav,footer,noscript').remove()
 const strings=[]
 $('main,body *').each((j,e)=>{
  const x=$(e)
  if(!x.children().length||x.is('p,li,dd,dt,label,td,summary,h1,h2,h3,h4,button,blockquote'))strings.push(x.text())
  else for(const n of x.contents().toArray())if(n.type==='text')strings.push($(n).text())
  for(const a of ['aria-label','title','alt'])if(x.attr(a))strings.push(x.attr(a))
 })
 build(key,i,strings.flatMap(s=>s.split(/(?<=[。？！])/u)))
}
const md=['# V7.1 预览文案与客户端证据','','先核对首页宣传和交易能力。策略图采用合成报价，尚不能宣传自动实盘下单、离线保单、确定的损失上限、真实成交时效或任何收益保证。软件内自动恢复只演练了独立替身。当前公开语句保留设计原文。','','下表覆盖预览构建中 17 个页面的中文文本、辅助说明和首页交互提示。相同页面重复行合并。菜单、页脚、纯数字与脚本生成的完整动态结果未计入。每个匹配只列第一个相关模块和场景，链接指向本目录设计与程序对照图。没有同一功能图的只列网站。core 和 ui 在共享仓库 packages 下。','','脚本用词语匹配建立待核对索引，短标签也会命中，不能证明该功能已实现。状态表示整句话在已安装客户端上的核验，不能将模拟图当成承诺。建议不改动网站正文。','',counts.map(([k,n])=>k+' '+n).join('，')+'。共 '+rows.length+' 条。','','|出处|逐句文本|相关代码与图|已安装实证|建议|','|---|---|---|---|---|',...rows,''].join('\n')
writeFileSync('.build/v71/文案核对.md',md)
console.log(counts.length,rows.length)
