# 微信云托管 CLI 后续检查与存储联调

关联 [Issue #66](https://github.com/Bunnker/Five/issues/66)，承接维护者“使用 CLI 帮我进行后续操作”的授权。

## 云端实测

- 官方 CLI 2.3.3 使用维护者本机保存的专用凭证认证成功；配置文件权限 600。
- 上海 prod 环境正常，express-luh8 服务正常，1 核 2G，最小 0 / 最大 5 实例；未修改服务配置或发布新版本。
- 当前内置数据库实际为 MySQL 5.7，状态 pause；不执行唤醒、修改密码、删除或创建数据库操作。
- 已配置 VPC 对等连接数量为 0。CLI 先前的 Region 参数错误通过按 SDK 接口移除重复业务参数后解决，不涉及放宽权限。
- 当前应用账号通过 CLI 查询到的其他 CloudBase 环境列表为空。
- 已确认当前 COS 完整桶名与地域，用独立测试文件验证 PUT、GET、DELETE，再读回确认 NoSuchKey。未操作业务文件，测试对象已删除。

对应本地证据：

- [环境与服务](../../output/verification/cloudrun-20260921/cli-readiness.json)
- [环境资源](../../output/verification/cloudrun-20260921/cli-environment-resources.json)
- [数据库元数据](../../output/verification/cloudrun-20260921/cli-database-inspection.json)
- [网络与访问入口](../../output/verification/cloudrun-20260921/cli-network-inspection.json)
- [真实 COS 读写清理](../../output/verification/cloudrun-20260921/cos-live-check.json)

## 本地代码与配置

新增 FIVE_COS_AUTH=cloudrun 运行方式，按[微信官方说明](https://developers.weixin.qq.com/miniprogram/dev/wxcloudrun/src/development/storage/service/cos-sdk.html)，在容器内使用固定的 `http://api.weixin.qq.com/_/cos/getauth` 获取临时凭证。到期前一分钟刷新，并发请求合并刷新，凭证仅保存在内存；超时、无权限、格式错误、过期时拒绝继续使用。不将 CLI 管理密钥部署进服务。

现有 static 模式仍可用。本次部署草稿改用 cloudrun 模式，服务器不再要求用户配置长期 COS 密钥。图片仍由受控 HTTP 接口返回，未改为小程序直接访问 COS 的 fileID，因此未新增客户端元数据路径。

已在仓库外生成 `/Users/mantou/.config/five/cloudrun-production.env.draft`，权限 600，填入真实 AppID、桶名、地域、临时授权模式及 API 访问入口。独立 HMAC 密钥和已有 AppSecret 保留在该本机文件中，不进入日志或源码包。数据库连接与网页/后台正式地址仍为占位符；不可直接发布。

## 验证

- 6 个相关测试文件共 54 项通过，后端类型检查、构建、修改范围 lint / format 通过。
- Linux/amd64 HTTP 和迁移镜像构建成功。新镜像在无长期 COS 密钥情况下可启动，29 个迁移可从空库执行且重复执行不重复；断库 readiness=503，恢复=200。
- 容器内原生 sharp、非 root UID 1000 和缺配置拒绝启动均通过。
- [本地容器验证](../../output/verification/cloudrun-runtime-20260921/verification.json)。其中 COS 容器授权接口尚未在真实云容器测试，不能用 CLI 的临时凭证测试代替。
- [新源码包](../../output/deployment/five-cloudrun-cli-ready-20260921.tar.gz)：256 个文件哈希验证通过，不含本机密钥和业务数据。
- 压缩包 SHA-256：`3c28b229883d6f149cf54b3b09042e48303655ab044c13f807b26db3dbd0bc9a`。

## 发布所缺条件

仍缺 PostgreSQL 实例及网络连接、网页/后台 HTTPS 地址、容器内 COS 开放接口权限实测、Worker 托管方案和初始数据迁移。当前微信云托管 CLI 没有 PostgreSQL 创建命令，不能将内置 MySQL 原地当成 PG。

已询问维护者数据库预算，用于确定实际配置与报价；尚未获得购买资源的具体确认。本轮没有购买资源、发布服务版本或修改现有 MySQL；真实云端变更仅限已清理的专用存储测试对象。
