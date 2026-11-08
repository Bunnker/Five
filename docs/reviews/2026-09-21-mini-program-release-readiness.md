# 小程序备案通过后的发布准备

- 任务：[小程序M1 / Issue #42](https://github.com/Bunnker/Five/issues/42)。
- 日期：2026-09-21。
- AppID：wxbe3b2754cac74125，与本地项目一致。
- 当前尚未上传、提审或公开发布。

## 已核对

维护者提供的后台截图显示：基础信息完成、已设置5个类目、已有开发者、小程序备案完成、微信认证完成。这是截图证据，本次没有自行修改平台设置。

代码上传私钥可被本地密码库解析为RSA私钥，权限已收紧到0600，保留在仓库外。没有记录私钥内容；格式有效不代表已经通过微信侧上传权限认证。

当前未配置FIVE_MINIPROGRAM_API_ORIGIN。实际运行pnpm mini:build:release在HTTPS接口地址检查处停止，没有覆盖开发产物。当前dist的AppID正确，但urlCheck=false，仍是开发包。

## 下一步所需信息

正式HTTPS接口域名及部署情况。不能根据旧部署笔记猜测域名，也不能用示例地址生成假发布包。

Computer Use明确拒绝操作Codex侧边栏应用，未尝试绕过。若需代查微信后台，需要维护者在普通浏览器打开后台并保留登录，或提供已配置的合法域名。

## 地址确认后的执行顺序

1. 验证公网HTTPS后端及图片，确认接口、数据库迁移和内容与当前版本一致。
2. 核对request合法域名。当前源码使用wx.request提交JSON及头像Base64，没有使用wx.uploadFile、wx.downloadFile或WebSocket；后续使用这些API时再核对相应域名。
3. 核对代码上传IP白名单，不默认关闭白名单。
4. 指定真实FIVE_MINIPROGRAM_API_ORIGIN，执行pnpm mini:build:release；确认域名检查开启，无设计夹具、密钥或本机地址。
5. 经微信开发者工具或官方miniprogram-ci上传开发版本，核对版本后设置体验版。
6. 手机验证登录、头像昵称、收藏、偏好、反馈、日期、分享和图片，再提交版本审核；审核通过后另行发布。

上传密钥只用于代码预览/上传，不能代替后端部署，也不是服务端AppSecret。

## 官方依据

- [miniprogram-ci官方仓库](https://github.com/wechat-miniprogram/miniprogram-ci-dist)：上传密钥、IP白名单、Project配置、预览及上传。
- [微信网络说明](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)：HTTPS通讯域名、配置与调试跳过校验边界；2026-09-21实际读取。

本机准备不代表真机或上线验收完成。
