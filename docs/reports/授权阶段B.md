# 授权服务 V2 · 阶段 B
- 通过　`sh scripts/local-tests.sh sh scripts/check-v2.sh`。独立 PostgreSQL 库，41 项测试通过，失败和跳过均为 0。另跑键盘流程、人工收款页面、构建静态页检查与 14 个代码变异检查，详见 scripts/check-v2.sh、docs/reports/mutations.json。
- 通过　`bash scripts/experience.sh init <新建测试目录>` 创建独立的本机测试库、两种测试授权，进程退出。签名材料在库外本机私有目录，禁止用于对外发行。
- 未做　商户实付、外部邮件投递、对外部署。当前采用模拟付款及本机收件箱。旧库如有历史订单，必须另行设计升级脚本，不应直接对其运行建表脚本。
- 未做　全量桌面联调与设计叠图在后续阶段单列。以上数据仅指本阶段。
