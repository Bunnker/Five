# Five 微信云托管部署准备

关联 [Issue #66](https://github.com/Bunnker/Five/issues/66)。本目录准备的是后端 HTTP，不会把当前 Express 示例直接改成 Five；本地验证不代表云端已部署。

## 控制台最终配置

| 项目 | 填写方式 |
| --- | --- |
| 部署方式 | 本地源码 / Dockerfile |
| 构建根目录 | 解压后的源码包根目录，包含 pnpm-lock.yaml |
| Dockerfile | deploy/wechat-cloudrun/Dockerfile |
| 目标架构 | linux/amd64 |
| 监听端口 | 8080；HTTP_PORT=8080；如平台注入 PORT，两者必须相同 |
| 启动命令 | 沿用镜像默认命令，不填写 npm start |
| 存活探针 | GET /health/live |
| 就绪探针 | GET /health/ready（当前验证数据库连通，不代表迁移、COS、业务验收均已通过） |
| 日志 | stdout |
| 服务名称 | 可沿用已有服务名；替换前保留原版本以便回退 |

## 云端仍需确认的四项

1. PostgreSQL 17：实例、数据库 five、数据库账号、密码、VPC 连通及安全组。使用与云托管匹配的上海地域网络；以真实环境信息为准。数据库独立于 HTTP 容器，不能直接使用模板的 MYSQL_*。
2. COS：已通过官方 CLI 确认上海环境的完整桶名，并完成真实上传、下载、删除与清理验证，见本地 output/verification/cloudrun-20260921/cos-live-check.json。桶保持私有。云托管内优先使用下述自动临时凭证，容器内授权接口仍需实际部署后验收。
3. HTTPS：独立网页/后台的正式地址，以及可供小程序图片、海报访问的 HTTP API HTTPS 地址。默认测试域名不能代替生产域名。
4. 后台任务：Worker 独立运行并与 HTTP 使用同一数据库、COS 桶。云托管缩容至零的 HTTP 不负责持续跑 Worker；此次镜像不自动启动 Worker。网页/后台也需要单独部署。

## 服务端环境变量

参考同目录 `environment.example`。这是空模板，不能原样粘贴上线。数据库密码里的特殊字符需要 URL 编码。平台要求 TLS 时使用相应连接参数和可信 CA，不关闭证书校验。

- FIVE_ADMIN_HMAC_KEY_BASE64 和 FIVE_ANALYTICS_HMAC_KEY_BASE64：各自生成独立的 32 字节 Base64 密钥，保存在服务端配置中；同环境重启/多实例必须一致，不能每次启动重新生成。
- FIVE_WECHAT_APP_SECRET：仅服务端使用，小程序代码上传私钥不参与后端部署。
- FIVE_COS_AUTH=cloudrun：使用微信云托管的开放接口 `http://api.weixin.qq.com/_/cos/getauth` 自动获取临时凭证，在到期前一分钟重新获取，并合并并发请求；无需填写长期 SecretId/SecretKey。需要在云托管开放接口服务中允许 `/_/cos/getauth`，不得将 CLI 管理密钥传入运行容器。
- FIVE_COS_AUTH=static：供其他宿主环境使用，配置专用子账号的 FIVE_COS_SECRET_ID / FIVE_COS_SECRET_KEY。可选 FIVE_COS_SECURITY_TOKEN 若为临时凭证，需要外部轮转，静态模式不自动续期。
- 当前图片由后端读取并通过受控 HTTP 接口返回，不使用小程序端直接访问 COS 的 fileID 路径；如以后改为 wx.cloud 下载，需要按官方文档补文件元数据，不能只复用 COS 文件名。
- COS 所需权限：穿搭图前缀 `five/daily-images/*` 需要 GetObject、PutObject；海报前缀 `five/posters/*` 需要 GetObject、PutObject、DeleteObject；列举海报需 GetBucket，并限制 Prefix 为 `five/posters/`。不需要公开读、ACL 管理或桶管理权限。
- **不设置 FIVE_PUBLIC_ASSET_BASE_URL**：继续由 `/api/v1/image-assets/:id` 校验图片可用状态后从私有 COS 读取，不直接暴露桶地址。
- FIVE_POSTER_ASSET_ORIGIN：API 服务的 `https://域名/api/v1/poster-assets/`。
- FIVE_PUBLIC_WEB_ORIGIN：分享落地网页地址；FIVE_ADMIN_TRUSTED_ORIGINS 填后台 HTTPS Origin；FIVE_PUBLIC_ASSET_ALLOWED_ORIGINS 填图片 API HTTPS Origin。

启动入口会拒绝缺失、占位符、错误端口和本地临时磁盘模式。不要把本机 .env、微信私钥、数据库备份或用户资料加入源码包。

## 本地打包与构建

在仓库根目录运行；输出目录必须尚不存在，脚本会拒绝覆盖旧交付物。

```bash
mkdir -p output/deployment
node scripts/package-cloudrun.mjs output/deployment/five-cloudrun-source
docker build --platform linux/amd64 -f deploy/wechat-cloudrun/Dockerfile --target http -t five-cloudrun-http:local output/deployment/five-cloudrun-source
docker build --platform linux/amd64 -f deploy/wechat-cloudrun/Dockerfile --target migrations -t five-cloudrun-migrations:local output/deployment/five-cloudrun-source
```

以上 Dockerfile 路径从当前工作目录解析，构建内容只来自明确筛选的源码包。源码包包含未提交的当前实现，因此每次交付都有文件 SHA256SUMS；不包含真实数据、图片或密钥。云端源码部署选择解压目录，Dockerfile 使用上表中的包内路径。

## 迁移与启动顺序

1. 确认目标数据库、备份及恢复方式。先对隔离空库验证，再由能访问数据库 VPC 的机器或一次性任务执行迁移。
2. 创建仅含目标 DATABASE_URL 的运行时环境文件，权限设为 600，放在源码包外。在确认目标库后运行：

```bash
docker run --rm --env-file /absolute/path/to/database.env five-cloudrun-migrations:local
```

迁移镜像默认只执行 `up`。HTTP 启动不迁移数据库；不在滚动更新的每个副本里重复执行。容器不能用 localhost 访问宿主机或其他数据库容器。

3. 初始化正式管理员并通过正常后台导入/创建内容。迁移镜像附带已有的交互式初始化命令，密码输入不回显。创建包外 admin.env，含目标 DATABASE_URL 与正式 FIVE_ADMIN_HMAC_KEY_BASE64，然后运行：

```bash
docker run --rm -it --env-file /absolute/path/to/admin.env --entrypoint pnpm five-cloudrun-migrations:local admin:credentials bootstrap
```

空库迁移只建立表，不会带入本地图片、收藏、用户、登录会话或内容。迁移现有内容需要另行安排数据库备份恢复和二进制图片迁移，保持原 storageKey 与 SHA-256 对应。
4. 上传后端包并填写真实环境变量，先验证 health，再验证 API、真实微信登录、图片读写及下线。COS、PostgreSQL、微信登录都必须在真实云端复验。
5. 小程序仍需构建正式包。当前小程序使用 wx.request；若选择 wx.cloud.callContainer，还需要实际环境 ID、服务名和客户端适配，不能只填一个环境变量就切换。

## 上线前仍需完成

- HTTP 代理地址可信范围：当前只信任 loopback。云托管网关的真实客户端 IP 规则需核对，不能直接设置 trustProxy=true，否则影响后台限流和审计。
- 网页/后台部署、Worker 常驻方式、正式域名、数据库备份恢复、初始内容/图片迁移、小程序真机验证。
- 私有 COS 对象经接口访问仍需遵守当前下线、缓存和内容检查机制；健康检查通过不替代业务检查。
- 不在生产容器配置付费生图凭证，除非另外明确授权并确认费用与模型入口。

官方参考：[源码部署](https://docs.cloudbase.net/run/deploy/deploy/deploying-source-code)、[容器架构要求](https://docs.cloudbase.net/run/faq/deploy)、[PostgreSQL 连接](https://cloud.tencent.com/document/product/409/40429)、[COS Node SDK](https://github.com/tencentyun/cos-nodejs-sdk-v5)。微信云托管与 CloudBase 控制台有差异，以账号实际页面和网络能力为准。
