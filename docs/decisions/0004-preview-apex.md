# 0004 用独立域名提供 MoneyAgent 预览

2027-01-01，已实施。取代 0002 的子路径发布决定。

## 用户选择

原网站继续使用 www.ai100trading.cn。MoneyAgent 使用 [aitrading1000.com](https://aitrading1000.com/)。用户明确要求关闭旧入口，不从原站跳转。根域名和 www 两条解析指向原新加坡服务器，不改旧域名解析。

## 边界

两个项目共用服务器，各自有独立的网站配置和文件目录。新站对 HTTP 和 www 返回 308，保留路径和查询参数。HTTPS 证书覆盖两个地址，使用已有的证书续期服务，续期后先校验配置再平滑重载。旧站仅将 /moneyagent 和 /moneyagent/ 子树设为 410，原应用和其他路径保持原样。

仅发布静态预览，浏览器不访问后台。收款、发信、发码、激活和正式下载保持关闭。新站没有接入原项目的接口或身份系统。

## 核查和恢复

新站使用独立的预览构建目录，在官网仓库根目录基于已复核的 dist 执行以下命令。归档包目标必须不存在。

```sh
node scripts/preview-v7.mjs --apex
node scripts/check-preview34.mjs --apex
python3 -B scripts/package-public-v73.py .build/apex/public.tar.gz --apex
python3 -B scripts/check-apex-public.py --all --retired
```

默认子路径构建仅保留给历史对照和离线测试。不可再用旧的发布命令向旧站发布。新站应只部署公开清单中的文件，不上传源码、后台、配置、测试数据或本机凭据。

切换前留存了旧站预览的完整副本、旧入口配置和摘要。新站先通过独立核验，再关闭旧入口。需要回退时，先核对对应备份和现用配置的差异。只恢复 MoneyAgent 的路由片段，检查旧静态目录与副本一致。通过 nginx -t 后平滑重载，复核原项目首页、隐私页和所恢复的入口。该操作会重新开放旧入口，须由用户另行决定。不要覆盖整个原站配置。新站证书与旧站分开管理。
