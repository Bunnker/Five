# Gemini 4引导文案接入记录

> 最新接入：维护者认可Gemini 4看过五张竞品原图后的精简稿并明确要求接入小程序。当前组件采用[获认可的v3原稿](../../output/implementation/gemini4-onboarding-copy-20261019/response-v3-approved.json)，全部字段原样接入，下面保留v2形成过程记录。


- 日期：2026-10-19
- 来源：[Gemini 4 Argon对话](https://gemini.google.com/app/f3bac3063343eafe)，界面模式为Argon高点。
- 用户要求：引导语由Gemini 4生成，Codex交代任务并核对功能事实，不自行改写。
- 任务说明涵盖四步目标、竞品结构、当前功能、日期开放边界、原生添加入口、Android条件、语气与输出字段。
- 第一稿日期正文可能被理解为任意日期均开放，已回到同一Gemini 4对话要求它修订；未提供替换句子。第二稿只有该正文发生变化。
- 全部短标签、标题、正文、按钮和添加说明原样绑定到组件。来源文件与代码数据逐字段一致，本地文字改写数为0。
- 本次只替换引导文案。已认可的日签、分享页面和原生分享调用保持。

## Gemini 4最终原稿

### 1. 出门穿什么，先看今日配色参考

欢迎来到「每日五行」！这里结合传统农历与当日五行，为你整理了清晰的穿衣色系参考，早起挑衣服不再纠结。

### 2. 点选日期条，或展开日历看日子

轻点上方日期或打开底部日历可切换日子，查看公历、农历与干支；当日穿搭内容是否开放，以页面提示为准。

### 3. 点开穿搭小图，细看单品与搭配

点选小图可切换不同穿搭示意，点进详情还能查看具体单品与搭配说明；遇到喜欢的方案，点收藏就能留存。

### 4. 收进我的小程序，下次找它更顺手

平时常看穿衣配色的话，不妨先把它存进微信常用列表；以后在微信首页轻轻下拉，就能快速回到这里。

添加步骤：

1. 轻点右上角「···」打开菜单
2. 按实际菜单点选「添加到我的小程序」
3. 下次从微信聊天列表下拉，在「我的小程序」里即可找到

如果菜单中有「添加到桌面」，可按手机提示添加图标，之后从手机桌面也能直接打开。

## 验证

- 四步、按钮及添加说明全字段与Gemini JSON原文一致。
- 小程序严格类型、组件ESLint和本地构建通过。
- 未上传、发布或部署。

[原稿](../../output/implementation/gemini4-onboarding-copy-20261019/response-v2.json) · [任务说明](../../output/implementation/gemini4-onboarding-copy-20261019/brief.txt) · [一致性核对](../../output/implementation/gemini4-onboarding-copy-20261019/verbatim-check.json)


## 用户认可v3后的原生接入

四步最终标题为「欢迎来到每日五行」「点选日期或展开日历」「点开小图看穿搭细节」「存进常用，下次更好找」。短标签、正文、按钮、添加步骤和Android提示全字段与Gemini 4看图后原稿一致，没有本地文案改写。

原生模拟器使用明确的本地Demo内容：四步实际组件数据逐字段匹配原稿，卡片处于视口内，下一步与跳过按钮高度均至少44px；「开始使用」真实按钮可以关闭引导。另检查了Android条件提示分支。类型、组件ESLint、格式与构建通过；未上传或发布。

- [第一步实际截图](../../output/implementation/gemini4-onboarding-copy-20261019/approved-integration/step-1.png)
- [添加入口实际截图](../../output/implementation/gemini4-onboarding-copy-20261019/approved-integration/step-4.png)
- [Android条件说明分支](../../output/implementation/gemini4-onboarding-copy-20261019/approved-integration/step-4-android-conditional.png)
- [原生验证记录](../../output/implementation/gemini4-onboarding-copy-20261019/approved-integration/native-verification.json)
