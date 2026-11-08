# Gemini竞品引导与原生分享修订

- 任务：[Issue #74](https://github.com/Bunnker/Five/issues/74)
- 最终依据：[ADR-0059](../architecture/adr/0059-native-sharing-and-contextual-onboarding.md)
- 当前状态：本地代码已接入并验证，未上传、部署或发布。

## 最终范围

维护者最终澄清：已认可的留白日签及分享页面必须保留，调整的是原生渠道调用。此前“删除分享页面”的理解已撤销；只取消上一轮独立教学页，将引导放回真实首页。

首页/详情右上分享进入保留的分享页面。好友/群聊按钮使用open-type=share，小程序路径保留所选日期/版本/穿搭；朋友圈按钮由操作说明弹窗改为wx.showShareImageMenu，将带真实小程序码的日签交给微信系统图片分享菜单。图片携带needShowEntrance和entrancePath，旧版无能力才使用微信原生图片预览。生成、预览和保存海报功能保持。

微信“···”菜单本身继续配置好友/朋友圈原生选项。showShareMenu不能程序化强行展开该菜单；图片分享和小程序卡片转发不混称，系统调用成功或取消都不能当作发布成功。

## Gemini来源与竞品落实

实际使用Antigravity的gemini-3.8-flash-high，conversation_id为cdf29d74-d87b-4598-9617-0ad42ff34661。Gemini在隔离目录读取竞品1—5及上一版截图，写出first-use的TS/WXML/WXSS/JSON组件与设计说明。

- 图1：真实首页上的白卡、右上跳过、左下1/4、右下下一步；现在聚焦首页配色区域。
- 图2：提示随着日期控件定位，显示日期切换入口；不承诺尚未开放的七天穿搭。
- 图3：保留指向实际元素的尖角提示，解释Five穿搭缩略图，不复制竞品的荷花皮肤切换。
- 图4：在真实首页指向原生胶囊省略号，说明添加、下次在哪里找；Android桌面入口按菜单实际存在与否说明。
- 图5：保留分享页面承接日签预览及渠道选择，实际分发交给微信原生接口；用户最后的保留要求覆盖Gemini收到的早期删除页面假设。

Gemini原始输出保存在[来源记录](../../output/implementation/native-share-gemini-20261019/gemini-provenance.json)及[原稿](../../output/implementation/native-share-gemini-20261019/gemini-original/DESIGN.md)。原稿中“未来一周穿搭”、无条件桌面添加、最高转化或全部设备稳定等说法没有采用；也不采用对竞品的夸张评价。Codex修正文案与真实范围、Component严格类型、按钮44px点击区域、胶囊坐标、视口更新和实际项目接入。

## 核对结果

- 小程序22个测试文件、143项测试通过；严格类型、ESLint及本轮格式检查通过。
- 小程序本地构建通过，主包约1.88MB。后端接口、日历和已认可海报模板本轮未改变。
- 原生模拟器四步定位、跳过后重开、分享落地不弹、保留分享页、好友原生按钮及日期版本回调通过。
- 原生图片菜单实调用记录确认传入path、needShowEntrance与entrancePath。测试使用明确的本地Demo封面替身，不把它当作可扫码海报；模拟器接口停留在加载状态、未返回完整菜单结果，因此未声称已完成实际朋友圈发送。
- 微信真机朋友圈面板、真实小程序码识别及相册操作仍待部署环境和手机验收。本轮没有发送消息或朋友圈。

## 实际页面

- [第一步：配色定位](../../output/implementation/native-share-gemini-20261019/guide-step-1.png)
- [第二步：日期定位](../../output/implementation/native-share-gemini-20261019/guide-step-2.png)
- [第三步：穿搭定位](../../output/implementation/native-share-gemini-20261019/guide-step-3.png)
- [第四步：添加入口](../../output/implementation/native-share-gemini-20261019/guide-step-4.png)
- [保留的分享页面](../../output/implementation/native-share-gemini-20261019/retained-share-page.png)
- [模拟器核对记录](../../output/implementation/native-share-gemini-20261019/native-verification.json)
- [原生图片接口调用记录](../../output/implementation/native-share-gemini-20261019/system-menu-result-after.json)
