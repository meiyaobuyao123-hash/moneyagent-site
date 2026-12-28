import {readFileSync,writeFileSync} from 'node:fs'
import {load} from 'cheerio'
const lines=['# 预览稿文案与产品能力','','开工包要求保留原文，同时禁止无产品依据的承诺。此处冻结 V3.2 预览稿，不向公众发布。销售页不得把设计稿当成已上线能力。正式构建和生产模式均拒绝启动。','','产品证据位于整体仓库 codex/binance 的 f18acb8。下列编号指 docs/reports/ui-0.10.0/native/ 下的同名 PNG，均为合成数据。0.11.0 新增行情见 ui-0.11.0/mac/27-normal-1440.png 及对应报告，应用内新行情进程仍禁网。没有从生产应用取图。','','|位置|稿内句子或标题|对应位置和证据|结果|','|---|---|---|---|']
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
for(const key of ['index','purchase','success','mail','login','licenses','download']){
 const $=load(readFileSync('pages/'+key+'.html'))
 const root=$('main').length?$('main'):$.root()
 root.find('h1,h2,h3,h4,p,li,summary,dd,dt,blockquote,td').each((i,node)=>{
  if($(node).find('p,li,dd,td,h3,h4').length)return
  const text=$(node).text().trim().replace(/\s+/g,' ').replaceAll('|','&#124;')
  if(!text||!/[\u4E00-\u9FFF]/.test(text))return
  for(const t of text.split(/(?<=[。？！])/).filter(Boolean)){
   const demo=/不代表实际收益|对话和数字均为示例|演示画面，数字仅为示例/.test(t)
   lines.push('|'+[key+' '+(i+1),t,demo?'tests/archive.test.ts 和 comparison/site/index-1440-actual.png':identify(t),demo?'通过':'未做'].join('|')+'|')
  }
 })
}
writeFileSync('docs/reports/文案核对.md',lines.join('\n')+'\n')
