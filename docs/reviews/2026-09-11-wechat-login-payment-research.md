# 微信登录、支付与备案官方文档核查

- 核查日期：2026-09-11。
- 本次仅查询接入路径，不代表已申请备案、认证、商户号，或已开始实现登录和交易。
- 来源为微信开发者文档、微信支付商户文档和工信部。微信开发者站在网页搜索工具中报错，随后通过公开HTTPS直接读取官方正文；未以第三方转载替代结论。

## 1. 备案与接入顺序

小程序正式发布、对境内用户提供服务前，应完成小程序备案；本地编码与备案准备可并行。小程序备案、微信认证、支付进件和服务器域名ICP备案是不同事项，不能互相替代。

- 小程序备案：公众平台首页“去备案”，或设置中的小程序备案入口。企业准备单位证件、主体负责人及小程序负责人材料，按平台指引完成核验。流程为信息填写、平台初审、工信部短信核验、通管局审核、备案成功。官方指引给出平台初审通常1–2个工作日、管局1–20个工作日，具体以实际审核为准。
- 微信认证：普通小程序支付及小程序虚拟支付均有已认证主体要求。认证通过不等于小程序备案通过。
- 接口域名：官方网络文档要求HTTPS、域名经过ICP备案并配置到小程序服务器域名，不能用localhost或普通IP作为正式服务器域名。当前本地调试地址不能直接用于正式用户。

依据：[微信小程序备案操作指引](https://developers.weixin.qq.com/miniprogram/product/record_guidelines.html)、[工信部备案通知](https://www.miit.gov.cn/zwgk/zcwj/wjfb/tz/art/2023/art_920db564162e4312916a01bed6540ad8.html)、[小程序网络要求](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)。

## 2. 微信登录

官方路径：小程序调用 `wx.login()` 获取一次性code，交给开发者后端；后端通过 `auth.code2Session` 交换openid和session_key，再建立自己的用户标识与登录态。UnionID仅在符合微信规定条件时返回，不能假定一定存在。

接入时AppSecret及session_key只放服务端，不下发客户端。客户端使用后端签发的登录态调用业务API。基础微信登录建立身份，不等于获取手机号、昵称或头像。

依据：[官方小程序登录流程](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html)。

## 3. Five的内容解锁应使用虚拟支付

官方当前明确把解锁功能、订阅内容、付费功能等列为虚拟商品，要求接入小程序虚拟支付。按Five“付费提前看／会员解锁内容”的描述，应按该路径设计，最终仍需实际主体、类目及商品审核通过，不能承诺可开通。

开通条件：已认证的企业、事业单位或个体工商户小程序，主体信息完备。在公众平台“虚拟支付”模块按指引开通新的商户号、配置基本信息和商品。配置包括AppID、OfferID、AppKey等；商品可选道具直购或代币模式，当前需求建议优先评估直接购买内容权益，避免为支付额外引入虚拟币。

开发链路：

1. 微信登录建立用户身份。
2. 后端创建本地待支付订单，确定价格、商品、用户及具体解锁范围。
3. 后端使用服务端AppKey和有效session_key生成规定的签名。
4. 客户端调用 `wx.requestVirtualPayment`。
5. 后端处理发货通知／查询订单，确认成功后幂等发放内容权限；不能只凭客户端success发放权益。
6. 处理取消、失败、退款通知和权益回收，以及账单核对。

1、2、5、6中关于本地订单、权益和幂等的拆分是本项目实施建议，不是微信替我们实现的功能。

依据：[小程序虚拟支付产品与接入](https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/business-capabilities/virtual-payment.html)、[wx.requestVirtualPayment](https://developers.weixin.qq.com/miniprogram/dev/api/payment/wx.requestVirtualPayment.html)。

## 4. iOS已支持，不能沿用旧教程结论

当前官方文档说明，Android、鸿蒙、Windows路由微信支付，iOS路由Apple支付。iOS用户需使用iOS15及以上、微信8.0.68及以上、中国大陆App Store账户，最低支付金额1元。小程序侧还需按文档配置简称。Apple支付不支持沙箱环境，本次没有进行任何真实支付测试。

当前官方费用页（工具、社交、深度合成、普通文娱及其他类目）区分标准费率和当前生效费率：Android／鸿蒙／Windows主动支付当前为1%，自动续费首笔1%、第二笔起10%；iOS当前12%，注明全部为Apple佣金。微短剧、互动微短剧、网络小说另有规则。Five具体适用类目尚未核验，定价前应再次核对账号后台及当前费用表，不应把优惠费率视为永久承诺。

依据：[虚拟支付说明](https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/business-capabilities/virtual-payment.html)、[技术服务费](https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/business-capabilities/virtual-payment/devplan.html)。

## 5. 普通小程序支付供区分

普通小程序支付要求已认证小程序、支持的主体类型、已开通JSAPI／小程序支付权限的商户号，以及AppID和商户号授权绑定。后端下单取得prepay_id，客户端调用 `wx.requestPayment`，后端接收通知并主动查单确认，之后更新订单。小程序不需要配置公众号网页场景的JSAPI支付授权目录。

普通支付所需服务端参数包括商户号、AppID、商户API私钥与证书序列号、微信支付公钥与ID、APIv3密钥。该参数组与虚拟支付OfferID/AppKey不能混用；不能把普通商品支付流程直接套给Five内容解锁。

依据：[开发接入准备](https://pay.wechatpay.cn/doc/v3/merchant/4015459512)、[普通小程序支付开发指引](https://pay.wechatpay.cn/doc/v3/merchant/4012791911)、[开发必要参数](https://pay.wechatpay.cn/doc/v3/merchant/4013070756)、[AppID授权管理](https://pay.wechatpay.cn/static/pay_setting/appid_protocol.shtml)。

## 下一步建议

先核对当前公众平台的备案、认证、真实类目与虚拟支付入口状态，再安排备案及支付进件。代码工作可并行准备登录、订单、权限，但真实接入前需把账户和交易需求单独明确到产品与接口规格。本次未修改M1范围、OpenAPI、应用代码，也未操作任何账号申请或付款。
