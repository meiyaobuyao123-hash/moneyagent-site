import {readFileSync,writeFileSync} from 'node:fs'
import {load} from 'cheerio'
const lines=['# 预览稿文案与产品能力','','开工包要求保留原文，同时禁止无产品依据的承诺。此处冻结 V3.2 预览稿，不向公众发布。销售页不得把设计稿当成已上线能力。未核准文案时构建拦截。模拟页面、程序内实测与未来能力分列，给出的替换句仅供审核。','','产品证据位于整体仓库 codex/binance 的 f18acb8。下列编号指 docs/reports/ui-0.10.0/native/ 下的同名 PNG，均为合成数据。0.11.0 新增行情见 ui-0.11.0/mac/27-normal-1440.png 及对应报告，应用内新行情进程仍禁网。没有从生产应用取图。','','|位置|稿内句子或标题|对应位置和证据|结果|建议改法（未改页面）|','|---|---|---|---|---|']
const identify=t=>{
 if(/图文说明/.test(t))return '未验图文说明。24-1440 只有合成的授权引导'
 if(/止损.*交易所|真实资金|实盘|挂单|下单|止损.*平仓|关机/.test(t))return '仅模拟。01-1440 草稿、03-1440 策略和 08-1440 模拟成交不能证明实盘'
 if(/不给|任何 Key|不包括|钥匙串|不会上传|发给 DeepSeek|服务器|保存在|设备码|IP|API Key|交易所 Key/.test(t))return '14-1440 为设置截图，仍需数据流核查，截图不能证明隔离或留存期'
 if(/备份|升级|公证|版本|签名/.test(t))return 'step-0.10.0.md 有合成迁移与退回。C4 和 C5 尚未演练正式更新'
 if(/Windows|芯片|macOS|Mac 版|Mac 安装/.test(t))return 'step-0.11.0-binance.md 有 Mac 打包记录，尚无正式签名分发'
 if(/观察|模拟盘|现货|永续|网格|定投|补仓|分批|止损|策略|启动/.test(t))return '01-1440 网格草稿、04-1440 策略详情、15-1440 单一模拟卡。多策略与现货及永续分别待验'
 if(/授权|付款|退款|支付|买断|邮箱|激活|核对|电脑/.test(t))return '官网模拟流程见 W4、W5，客户端 C2 未接，收款条款未确认'
 if(/行情|交易|持仓|费率|价格|提醒|强平|判断/.test(t))return '05-1440 提醒、09-1440 判断、25-1440 只读资产，示例数值不能视作实时数据'
 return '待发布核验，预览页面见视觉复核.md'
}
function proposal(t){
 if(/图文说明|引导/.test(t))return '改成“按设置页提示填写”，图文帮助完成前不写已内置教程。'
 if(/实盘|真实|小额|放到交易所|挂到交易所|挂单|下单|止损|止盈|关机|平仓/.test(t))return '改成“示例仅演示模拟盘，未向交易所发单”。不承诺离线保护。'
 if(/API|Key|钥匙串|隐私|上传|IP|留存/.test(t))return '限定为“交易所只读连接由本机管理”，删除未单独验证的绝对承诺。'
 if(/升级|备份|更新|签名|公证/.test(t))return '改成“升级前请备份数据”，自动恢复和签名待正式版复验。'
 if(/模拟盘|永续|现货|策略|网格|分批|补仓|定投|格数/.test(t))return '改成“可在模拟盘预览策略”，分市场列出已经实测的品种和策略。'
 if(/交易|行情|价格|提醒|强平|判断|收益|盈亏|持仓|成交/.test(t))return '标为示例，说明来源与时间，行情访问受限时不承诺实时更新。'
 if(/付款|支付|授权|买断|激活|订单|费用|退款|邮箱|换电脑/.test(t))return '区分预览和正式版，未接支付时只写“提交订单，联系客服确认”。客户端授权待接入。'
 if(/芯片|系统|Windows|Mac|下载|安装/.test(t))return '列出已经实测的构建平台，正式安装和系统允许步骤等签名版核验。'
 return '仅作为页面示例保留，功能承诺发布前由产品负责人确认，无法复现则删除。'
}
const pageIndex=new Map()
const normalize=s=>s.replace(/\s+/gu,'')
const keys=['index','purchase','success','mail','login','licenses','download']
const reference=(key,t,num)=>{
 if(key==='index'&&num>=42&&num<=56){
  const seq=Math.floor((num-42)/3)
  return ['定投 recurring · 15-4','移动止损 trailing · 15-3','补仓 dca · 15-5','盯盘 watch · 15','分批 twap · 15-2'][seq]+'-1440。strategy.tsx / paper.ts / watch.ts。图示为隔离模拟，不能证明原句的金额、时间或成交效果'
 }
 if(/定投示意|移动止损示意|补仓示意|盯盘示意|分批买入示意/.test(t))return reference('index','',/定投/.test(t)?42:/移动/.test(t)?45:/补仓/.test(t)?48:/盯盘/.test(t)?51:54)
 if(/图文说明/.test(t))return '22、23-1440 为账户连接入口，24-1440 为基金授权。没有完整的模型与交易所教程截图'
 if(/不包括任何 Key|钥匙串|下单、查持仓|交易所 Key|Key 存在/.test(t))
  return '14、22、23-1440。只读连接见 integrations/broker.ts、native/exchange-helper.swift。不能证明用户手输内容不会包含凭据，也没有实盘执行证据'
 if(/升级前|升级|备份/.test(t))return 'desktop/scripts/test-upgrade.py 是测试工具，未找到正式自动备份界面'
 if(key==='index'&&num>=8&&num<=21)
  return '01-1440。strategy.tsx 的 Drafts 展示字段来源，strategy/validate.ts 校验参数。具体示例及任意修改未验'
 if(key==='index'&&num>=23&&num<=39)
  return '网页 src/web/grid.ts 为演示，04、08-1440 为模拟盘详情与成交。图内收益只对应演示'
 if(/判断|未到期/.test(t))return '09-1440。paper.tsx 与 strategy/journal.ts，合成记录不能确认示例中的统计数字'
 if(/持仓|强平|现价|费率/.test(t)&&key==='index'&&num<70)return '25-1440。integrations/holdings.ts 和 market/catalog/quotes.ts 数据路径。无相同时间与价位的真实结果截图'
 if(/挂单|下单|交易所的订单|实盘|持仓|平仓|补单/.test(t))return identify(t)
 if(/授权|激活|买断|付款|二维码|支付|解绑|退款|邮箱|续费|购买/.test(t)){
   return '官网 src/web/app.ts、store.ts、users.ts。见同页预览，支付仅合成，正式仅人工发码。未找到客户端激活或停用联动截图'
 }
 if(/草稿|最大仓位|本金上限|继续修改|确认启动|输入问题/.test(t))return '01、03-1440。strategy.tsx 中 Drafts 展示模拟草稿和确认，未见同参实盘'
 if(key==='index'&&/下单|行情正常|买入|网格|卖出|模拟/.test(t))return '01、04、08-1440。strategy/preview.ts、strategy/paper.ts 只支持模拟，不能证明实盘或延时'
 return identify(t)
}
const row=(key,num,t)=>{
 const demo=/不代表实际收益|对话和数字均为示例|演示画面，数字仅为示例/.test(t)
 const url='comparison/site/'+key+(key==='mail'?'-640':'-1440')+'-actual.png'
 lines.push('|'+[key+' '+num,t,(demo?'tests/archive.test.ts':reference(key,t,num))+' · [网页预览]('+url+')',demo?'通过':'未做',demo?'保留风险说明。':proposal(t)].join('|')+'|')
}
for(const key of keys){
 const $=load(readFileSync('pages/'+key+'.html'))
 const root=$('main').length?$('main'):$.root()
 const seen=[]
 root.find('h1,h2,h3,h4,p,li,summary,dd,dt,blockquote,td').each((i,node)=>{
  if($(node).find('p,li,dd,td,h3,h4').length)return
  const text=$(node).text().trim().replace(/\s+/g,' ').replaceAll('|','&#124;')
  if(!text||!/[\u4E00-\u9FFF]/.test(text))return
  for(const t of text.split(/(?<=[。？！])/).filter(Boolean)){
   seen.push(normalize(t));row(key,i+1,t)
  }
 })
 pageIndex.set(key,seen)
}
lines.push('','## 画面、插图和辅助说明','','按页面核对文本节点、图形内文字和辅助说明。相同页面中的重复句合并，另外收集含三个以上汉字的图注、短语和按钮。纯数值和极短的修饰词不计为独立承诺。网页预览只说明宣传句的位置。','','|位置|原文|对应位置和证据|结果|建议改法（未改页面）|','|---|---|---|---|---|')
for(const key of keys){
 const $=load(readFileSync('pages/'+key+'.html')),seen=pageIndex.get(key)
 const original=seen.join('')
 $('script,style,nav,footer').remove()
 $('body *').each((_,node)=>{
  for(const str of [$(node).attr('aria-label'),$(node).attr('alt'),$(node).attr('title'),...$(node).contents().filter((_,e)=>e.type==='text').map((_,e)=>$(e).text()).toArray()]){
   const t=str?.trim().replace(/\s+/g,' ').replaceAll('|','&#124;')
   if(!t||(t.match(/[\u4e00-\u9fff]/gu)??[]).length<3||original.includes(normalize(t))||seen.includes(normalize(t)))continue
   seen.push(normalize(t));row(key,'图文 '+seen.length,t)
  }
 })
}
lines.push('','## 交互时才出现的说法','','|原文或动作|程序位置和实证|结果|建议|','|---|---|---|---|')
const changes=[
 ['src/web/home.ts','触发止损，已全部平仓，策略停止','网格演示达到边界。04、08 图只有模拟明细','前面注明“演示”，不承诺交易所成交'],
 ['src/web/home.ts','价格跌出区间，等待回到区间或触发止损','本地演示，04 图只能证明模拟策略存在','标明演示不会向交易所发单'],
 ['src/web/home.ts','价格涨出区间，等待回到区间或触发止损','同页演示，04 图无同价触发证据','标明演示不会向交易所发单'],
 ['src/web/home.ts','价格在区间内，网格正常运行','src/web/grid.ts 的页面内动画，非实盘状态','改为“网格演示中”'],
 ['scripts/build.ts','提交订单','scripts/manual-ui.mjs 的桌面和移动合成流程，tests/public.test.ts 核对联系方式和订单','可保留，需说明提交后人工核对付款','通过'],
 ['src/web/app.ts','模拟成功，不扣款','scripts/keyboard.mjs 的模拟购买，非实际支付','限预览环境','通过'],
 ['src/web/app.ts','已安排重新发送，请查看购买时填写的邮箱。','src/outbox.ts 仅验排队，未投递真实邮箱','说明待投递，保留收件问题联系渠道'],
 ['src/web/app.ts','MoneyAgent 暂不支持 Intel 芯片，请先不要购买。','src/web/app.ts 购买页有拦截，未在 Intel 设备安装或验证','建议只列实测的 Apple 芯片机型'],
 ['src/web/app.ts','显示授权码','src/users.ts 和授权页预览，未用真实授权码验收','注明登录本人邮箱后使用'],
 ['src/web/app.ts','付款信息需要人工核对，请联系客服。','交易状态与 src/store.ts 的人工核对分支。未验真实付款','明确提供客服入口']
]
for(const [src,s,why,advice,test] of changes){
 if(!readFileSync(src,'utf8').includes(s))throw Error(src+' 交互文案变化，请重查')
 lines.push('|'+[s,src+' · '+why,test??'未做',advice].join('|')+'|')
}
lines.push('','## 五项上线前决定','','|重点|证据能支持的范围|宣传判断|建议|','|---|---|---|---|',
 '|软件中有图文说明|22、23 图显示连接入口和向导。没有覆盖两类凭据的完整说明截图|未做|只有逐步引导时，写“按账户连接页的提示添加只读连接”|',
 '|模拟盘|01、03、04、08 图，策略模拟成交及历史复算见 step-0.10.0.md|通过|明确当前只提供模拟执行|',
 '|永续和现货都支持|15-1、15-4 图为现货，15-2、15-3、15-5 图为永续。不是所有策略都适用于两者，未验真实下单|未做|按策略、市场列出已测的模拟范围|',
 '|Key 不给 AI 看|14、22 图是界面，无法证明数据流。凭据通过独立助手读取。用户主动粘贴到聊天框的内容不在此保证内|未做|改为“只读连接不向模型提供取密钥的工具。请勿在对话中粘贴密钥”|',
 '|升级前自动备份|检索的七个公开模板未找到此承诺。客户端只有升级与回退脚本的隔离证据，缺正式入口截图|未做|暂不添加自动备份承诺|',
 '','## 软件核查索引','',
 '桌面图均取自上一轮合成截图。图 01、03–05、15 系列对应 trading-core/packages/ui/src/strategy.tsx、paper.tsx 和 packages/core/src/strategy/。图 08、09 对应模拟成交和判断，图 14、22–26 对应设置及账户。编号可在同批 0.11.0 包的 screenshots/0.10.0/ 查找。图 15 系列的输入见 scripts/acceptance/scenes.mjs。除官网演示及已列出证据外，未将具体收益、实盘、自动升级、授权联动或真实邮件判为通过。正式动态的支付、投递、客户端交互及上线后的配置内容须重新核对。')
writeFileSync('docs/reports/文案核对.md',lines.join('\n')+'\n')
