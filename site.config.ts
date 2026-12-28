export const site={
  price:'价格待定',renewal:'续费价待定',company:'主体名称',filing:'备案号',
  order:'下单后生成',date:'发布日期待定',size:'大小待定',os:'版本待定',hash:'SHA-256 发布后填',
  version:'1.0.0',qr:'付款二维码',contact:'客服待定',
  reviewed:false,merchantReady:false
}
export const supplementary:Record<string,[string,string]> = {
 terms:['用户协议','授权用于一台 Mac。换电脑前请先处理持仓并解绑。购买包含一年更新。更新有效期结束后可以继续使用已覆盖的版本。'],
 privacy:['隐私政策','激活时核对授权码、设备码、设备公钥、电脑型号、软件版本和系统版本。登录和激活的安全记录最多保留 30 天。授权服务不接收交易所 Key、持仓或聊天记录。'],
 refund:['退款规则','申请退款前请先处理持仓。退款成功后购买授权停止使用，退还续费则恢复原更新有效期。'],
 risk:['风险说明','交易有风险，可能损失全部本金。演示中的行情、资金和成交均为示例，不代表实际收益。软件断网、退出或电脑休眠时，请在交易所核实持仓和保护单。'],
 contact:['联系客服',site.contact],
 activate:['激活 MoneyAgent','请在安装 MoneyAgent 的 Mac 上打开。软件会填好授权码，点击“激活”后才绑定。'],
 404:['没有找到这个页面','链接可能已失效，请返回首页。'],
 500:['暂时无法打开','服务遇到问题，请稍后重试。'],
 maintenance:['正在维护','页面暂时无法使用，请稍后再试。']
}
