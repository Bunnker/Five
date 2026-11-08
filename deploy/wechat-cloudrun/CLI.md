# 本机微信云托管 CLI

2026-09-21 按维护者要求安装官方 `@wxcloud/cli@2.3.3`。安装在项目依赖之外：

```text
/Users/mantou/.local/share/five-wxcloud-cli/bin/wxcloud
```

本机 Node.js 24.14.1 下，`--version`、`login --help`、`run:deploy --help` 和 `service:config --help` 已运行成功；官方登录接口认证成功，并只读取得 prod 环境及正常运行的 express-luh8 服务。npm 包 engines 声明为 Node 16，写入/部署命令仍未验证，不宣称完整兼容。

## 登录配置

官方登录使用 AppID 与微信云托管 **CLI 专用密钥**。密钥由管理员在「微信云托管 → 设置 → CLI 密钥」生成；小程序代码上传私钥和 AppSecret 不代用。虽然参数名为 privateKey，但 2.3.3 的实际请求直接使用 X-CloudRunCli-Key 请求头，不能用 RSA 私钥解析结果判断这种凭证有效性。

- 当前 AppID：`wxbe3b2754cac74125`。
- 本机官方 CLI 已通过微信接口认证，结果为 HTTP 200 / base_resp.ret=0。
- 包外文件 `/Users/mantou/.config/five/wxcloud-cli-private-key.txt` 已由维护者填入专用密钥，权限 600。不要将真实密钥写入本文档、Git、聊天或源码包。
- 安装包源码显示登录交互不会主动隐藏密钥输入，命令行参数也会进入进程参数；后续接入应从受限文件读取，避免密钥回显或进入 shell 历史。
- 官方 CLI 登录信息已持久化到用户目录 `.wxcloudconfig`，文件权限 600；密钥从本机文件读取，没有作为 shell 参数传入或回显。

## 对 Five 的部署适配

后端部署使用已准备的白名单源码目录，Dockerfile 相对路径 `deploy/wechat-cloudrun/Dockerfile`，端口 8080。目标服务 `express-luh8` 已只读确认存在；实际环境 ID 已记录在本地 `output/verification/cloudrun-20260921/cli-readiness.json`，不要把显示名 `prod` 当作环境 ID。

官方 `run:deploy` 支持环境、服务、Dockerfile、端口、地域和环境变量参数；`service:config` 支持服务配置。CLI 会在发布前输出环境变量预览，后续执行不能把含凭证的原始日志送入聊天或提交到 Git。

CLI 登录成功不代表具备生产运行条件。PostgreSQL、COS、正式地址以及其余云端验收仍按 [部署说明](README.md) 执行。此前浏览器操作的安全限制没有被更改；此次使用维护者另行提供的专用 CLI 凭证完成认证和只读检查，没有修改云端资源。

官方资料：[概览与登录](https://cloud.weixin.qq.com/cli/guide)、[项目配置](https://cloud.weixin.qq.com/cli/features/config.html)、[云托管部署命令](https://cloud.weixin.qq.com/cli/commands/run.html)、[官方源码](https://github.com/WeixinCloud/wxcloud)。
