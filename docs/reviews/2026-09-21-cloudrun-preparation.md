# 微信云托管本地部署准备验收

日期：2026-09-21。关联 Issue #66、ADR-0053。

## 已完成

- HTTP 与数据库迁移两个镜像目标，Node.js 24.14.1 / pnpm 10.33.0，linux/amd64，HTTP 非 root 用户 UID 1000，默认端口 8080。迁移镜像包含管理员交互式初始化入口。
- 无运行时凭证的环境模板、部署操作说明、白名单源码打包脚本。最终源码包 254 个文件逐项 SHA-256 核对通过；无环境密钥文件、数据库文件、用户数据目录和图片文件。
- 官方 COS SDK 3.0.0 适配穿搭图与海报，HTTP/Worker 使用同一配置工厂，本地默认仍为 local。保留原 storageKey、摘要校验和公开图片状态检查；SDK 错误不携带可能包含签名信息的原始 cause 向上抛出。
- 隔离容器测试发现 pg 空闲连接错误导致进程退出；为连接池增加脱敏 error 处理后，数据库断连就绪检查为 503，数据库恢复后为 200。

## 验证结果

- 存储、图片、海报、健康检查：5 个测试文件共 51 项通过。
- 后端严格类型检查、构建、修改范围 ESLint 与格式检查通过。
- HTTP 与 migrations 镜像实际构建成功；HTTP 内 sharp 原生图像依赖能生成 PNG。
- 独立临时 PostgreSQL 17 空库执行全部 29 个迁移，再执行仍为 29 个。测试未连接当前业务数据库；临时容器、测试卷及网络已清理。
- 容器 /health/live 和 /health/ready 成功，缺失云端配置时入口拒绝启动。
- COS 仅使用 SDK 客户端替身验证跨存储实例读写、幂等、摘要损坏、错误脱敏、分页、路径边界及本地回退，没有执行真实 COS 请求。

证据：[容器验证 JSON](../../output/verification/cloudrun-20260921/verification.json)。

最终交付：[源码压缩包](../../output/deployment/five-cloudrun-verified-20260921.tar.gz)、[部署说明](../../deploy/wechat-cloudrun/README.md)、[配置模板](../../deploy/wechat-cloudrun/environment.example)。

源码包 SHA-256：`9d1868985c1ed4b5367415b0129859b692857e677e04f96961c45a94b452f8a4`。

HTTP 镜像：`five-cloudrun-http:20260921`，镜像 ID：`sha256:3b89dbc432efe4161bf48fa9f262ff717fb4e621857dddca743fc45b27af43cd`。

## 未完成的云端条件

云端 PostgreSQL 尚未创建；COS 完整桶名、凭证和权限未实测；云托管 VPC、正式域名、代理可信范围、网页/后台部署、Worker 常驻方式、内容与图片迁移及小程序正式调用路径仍需确认。现有账号中的 Express 模板没有被修改；没有购买、上传、部署或触发付费生图。

本验收只证明本地部署准备及隔离测试，不代表公开上线或云端端到端验收通过。
