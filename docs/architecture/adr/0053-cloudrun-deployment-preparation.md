# ADR-0053：微信云托管部署准备与 COS 文件适配

- 状态：Accepted（本地准备范围；不代表生产环境验收）
- 日期：2026-09-21
- 工单：[Issue #66](https://github.com/Bunnker/Five/issues/66)

## 背景

维护者已创建微信云托管 Express 示例服务，并明确要求先准备部署文件。现有后端使用 PostgreSQL 17，穿搭图与分享海报存放本地磁盘。容器临时磁盘不能承接持久化文件，模板的 MySQL 不能替代 PostgreSQL。

## 决定

保留 PostgreSQL 与模块化单体。HTTP 容器默认只运行 HTTP，迁移使用独立镜像入口，Worker 运行方式与网页部署另行核验。为实际需要的第二种文件后端引入官方 COS SDK 3.0.0，仅在基础设施适配器中使用。

通过 FIVE_ASSET_STORAGE 选择 local 或 cos；HTTP、Worker、海报共用工厂。保留本地开发默认行为。COS 内使用固定 five/daily-images 与 five/posters 前缀，穿搭图保留内容寻址 storageKey 并校验摘要，读取错误不能被误判为文件不存在。对象保持私有，公开图继续经过已有受控接口。服务端凭证由环境注入，SDK 错误脱敏后才能向上抛出。

源码包使用文件白名单，排除私钥、环境文件、业务数据、图片及测试材料。缺少云端连接信息时只交付模板并明确未验证项，不制造成功部署状态。

## 后果

云端数据库、桶的完整身份与权限、域名、代理可信范围、Worker 生命周期、小程序调用路径和内容迁移均需单独验收。临时 COS 凭证暂不自动续期；轮转由部署配置负责。COS 替身测试与本地容器测试不能替代真实云端读写验证。

部署说明见 [部署准备](../../../deploy/wechat-cloudrun/README.md)。

## 2026-09-21 CLI 联调补充

维护者另行提供云托管专用 CLI 凭证并授权后续操作，官方认证成功。读取当前环境后确认已有 COS；通过 CLI 临时授权完成专用测试对象写入、读回、删除及删除后验证。云端数据库实际为暂停中的 MySQL 5.7，不能替代项目 PostgreSQL。

新增 FIVE_COS_AUTH=cloudrun，通过微信云托管内固定开放接口获取临时凭证并在过期前自动刷新，覆盖上文“暂不自动续期”的限制，仅适用于该模式。static 模式仍依赖外部轮转。此变化不引入领域模块对平台的依赖，不公开桶权限，不把 CLI 管理凭证注入业务容器。

容器内临时授权与网络路径仍需真实部署验证；本机通过 CLI 临时授权的读写成功不能替代该项验收。参考[微信官方 COS SDK 服务端说明](https://developers.weixin.qq.com/miniprogram/dev/wxcloudrun/src/development/storage/service/cos-sdk.html)。
