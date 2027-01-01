# MoneyAgent 官网

当前公开预览为 [aitrading1000.com](https://aitrading1000.com/)，www 地址自动跳转至主域名，原子路径已关闭。预览不提供真实收款、发信、发码、激活或安装包下载。复核与回退见[独立域名记录](docs/decisions/0004-preview-apex.md)。旧版发布脚本和旧目录仅作历史参考。

采用 [官网与授权规格 V1.0](docs/specs/MoneyAgent官网与授权方案_V1.0_20261228.md)，来自开工包 V1.2（2026-12-28），视觉基准为 V3.2。开工包 V1.0 和 V1.1、旧设计稿已作废。仅做独立 W 阶段，客户端 C1 至 C6 等 0.11.0 合并后启动。

先看 [规则对照](docs/reports/规则对照_官网与授权.md)、[问题清单](docs/reports/问题清单_官网与授权.md)、[路线图](docs/roadmap.md)。设计原件仅供本地比对，按 [归档说明](docs/specs/README.md) 放置。仓库不存放运行数据库、应用凭据、原始日志或生产配置。

## 如何复核

- 从 [官网与授权总结](docs/reports/官网与授权总结.md) 查看结果，再看 [视觉复核](docs/reports/视觉复核.md)、[40 项安全用例](docs/reports/安全用例.md) 和 [文案核对](docs/reports/文案核对.md)。
- 运行环境为 Node 24、TypeScript、PostgreSQL 16 和本机 Chrome。按锁文件运行 `npm ci --ignore-scripts`。静态页面用 `npm run build` 生成，正式构建 `node scripts/build.ts --production` 在缺项时应失败。
- 验收机将新包的 设计稿/ 解到 design/，执行 `shasum -a 256 -c docs/specs/manifest.sha256`。用 `sh scripts/check.sh` 运行隔离检查。它只在项目的 .build/pg 创建或复用带测试标记的专用库，不监听 TCP，测试按随机 schema 分隔，退出后保留数据库并关闭本次启动的实例。若目录是未知来源，拒绝启动。单独运行 npm test 也要求该套接字处于启动状态。
- 重新生成叠图按顺序运行 `node scripts/compare.ts`、`node scripts/compare.ts --admin` 和 `node scripts/regions.mjs`。性能测试 `node scripts/perf.mjs` 仅对本机临时静态服务。规则表由 `python3 -B scripts/rules.py` 更新。
- 站点实现位于 pages/、src/web/，后端入口为 src/server.ts，服务端模块在 src/，数据库在 migrations/。所有外部部署先读 [预发布手册](ops/README.md)。禁止把预览稿作为可售产品。
