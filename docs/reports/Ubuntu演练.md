# 两种 Ubuntu 临时机的实测

本次只跑 GitHub 托管的标准 Linux。每轮每种架构一台，全程手工触发，未使用部署服务器或真实凭据。四轮超时上限合计 2 × (15+15+15+4) = 98 分钟，非计费明细。不再发起新任务。

|提交和运行记录|结果|定位和处理|
|---|---|---|
|[35b4ffa](https://github.com/meiyaobuyao123-hash/moneyagent-site/actions/runs/52472134633)|失败|两次端口占用均拒绝。宿主检查无权读容器用户的 0600 配置，退出 15。改用临时机管理员执行编排，容器用户保持原样。|
|[d05528b](https://github.com/meiyaobuyao123-hash/moneyagent-site/actions/runs/52472441276)|失败|两架构部署、回退、50 人、恢复和 Docker 重启已执行，7 天内部证书正确告警，测试误期望健康。保留 14 天阈值，补换证消警测试。|
|[69483bc](https://github.com/meiyaobuyao123-hash/moneyagent-site/actions/runs/52472972050)|失败|临时副本的公开源码权限使容器用户读不到，首轮健康检查中止。仅调整公开源码，镜像内增加可读性检查。|
|[5455527](https://github.com/meiyaobuyao123-hash/moneyagent-site/actions/runs/52473408375)|通过|下表为本轮。每台 4 分钟上限。|

|本轮项目|amd64|arm64|依据|
|---|---|---|---|
|首次部署、升级、返回上一版|通过|通过|ops/rehearse.sh、ops/release.sh，分别为 x86_64 和 aarch64|
|独占 80、443 被分别拒绝|通过|通过|两条 occupied refused|
|加密备份和隔离临时库恢复|通过|通过|devices 50，检查订单关联|
|Docker 守护进程重启后恢复|通过|通过|docker daemon restart OK|
|整台 Ubuntu 断电或操作系统重启|未做|未做|托管环境未重启内核，不能以 Docker 重启代替|
|7 天证书预警，换 30 天证书后消警|通过|通过|expiry alert and certificate replacement OK|
|独立临时空间超过 80%，同日去重和释放恢复|通过|通过|disk warning and daily dedup OK|
|镜像导出及合成日志扫描|通过|通过|每台 artifacts 2 flag 0，固定示例地址只按已知占位标签识别|
|连接新加坡服务器、真实邮件和收款|未做|未做|不在授权范围|

## 50 人并发

单位为毫秒。两种入口各 50 次请求，服务容器内访问环回地址，包含本地数据库，不含公网、DNS、Caddy 和 TLS。下表只能用来定位回归。

|临时机|路径|P50|P95|最长|
|---|---|---:|---:|---:|
|amd64 · 162330273836|首页|31.4|36.0|36.7|
|amd64|激活|103.2|139.6|140.8|
|arm64 · 162330273305|首页|32.3|39.4|40.1|
|arm64|激活|136.5|197.2|199.9|

两机四组样本 P95 均低于 500 ms。正式站第十六节 K 待部署后实测。空白业务状态由新的临时 Runner 提供，系统自带 Docker，未验证从裸 Ubuntu 安装 Docker。
