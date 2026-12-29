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
for(const key of ['index','purchase','success','mail','login','licenses','download']){
 const $=load(readFileSync('pages/'+key+'.html'))
 const root=$('main').length?$('main'):$.root()
 root.find('h1,h2,h3,h4,p,li,summary,dd,dt,blockquote,td').each((i,node)=>{
  if($(node).find('p,li,dd,td,h3,h4').length)return
  const text=$(node).text().trim().replace(/\s+/g,' ').replaceAll('|','&#124;')
  if(!text||!/[\u4E00-\u9FFF]/.test(text))return
  for(const t of text.split(/(?<=[。？！])/).filter(Boolean)){
   const demo=/不代表实际收益|对话和数字均为示例|演示画面，数字仅为示例/.test(t)
   lines.push('|'+[key+' '+(i+1),t,demo?'tests/archive.test.ts 和 comparison/site/index-1440-actual.png':identify(t),demo?'通过':'未做',demo?'保留风险说明。':proposal(t)].join('|')+'|')
  }
 })
}
lines.push('','## 软件核查索引','','图 01 和 03–05 对应 trading-core/packages/ui/src/index.tsx 的草稿、策略详情和提醒，模拟执行见 packages/core/src/strategy/。图 08、09 对应模拟成交和判断，图 14、24–26 对应设置及账户。用户密钥不可通过截图证明，仍需检查 integrations/broker.ts 和原生输入路径。移交包中对应图见 0.11.0 包的 screenshots/0.10.0/。官网支付与授权参见 src/store.ts、src/users.ts，桌面授权入口留在 C2。','','本表覆盖静态模板的标题、列表、段落和表格等候选句。内联交互、图内文字和动态插入语句仍需逐句核对。对应图仅说明已有界面，不能据此把整个宣传句判为通过。')
writeFileSync('docs/reports/文案核对.md',lines.join('\n')+'\n')
