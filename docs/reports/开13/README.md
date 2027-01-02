# 销售设置演练

2027-01-02。仅本机 PostgreSQL 独立 schema，真实浏览器操作销售设置，发信传输与支付网关使用模拟服务。未使用商户账户、收件人或真实授权。本机 sales5d.txt 共 17 张配图，脚本 scripts/qa-sales5.mjs。首次故意保留的占位域名被后端拒绝，换用 .test 验收，未绕过设置检查。

- [主体与客服](01-settings.png) · [发信测试和登录](02-mail.png) · [支付宝](03-purchase-alipay.png) · [新增微信](03-purchase-wechat.png) · [暂停](04-paused.png)
- 支付宝[发码](03-issued-alipay.png)及[退款](03-refund-alipay.png)，微信[发码](03-issued-wechat.png)及[退款](03-refund-wechat.png)。结算使用正式接口处理逻辑，模拟签名响应。未调用真实支付，未向正式库写订单。退款状态以账本和收据为准。
- [首页](03-index.png)和[协议](03-terms.png)包含演练主体与备案号。六张邮件截图以 05 开头，分别验证发信函数的 HTML，未实发。动态码只在合成库使用。没有验证真实商户或邮箱投递。
- web5c.txt 中类型、签名验证、66 条测试和 50 张站点视图均通过。浏览器预期两次 401 是首次购买没有收据，隔离库尚未放入安装包时发布接口为 404。
