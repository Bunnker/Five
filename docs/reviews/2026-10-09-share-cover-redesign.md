# 分享封面设计与B版确认

- 日期：2026-10-09；任务：[Issue #73](https://github.com/Bunnker/Five/issues/73)。
- 用户反馈：9月29日分享稿“不好看”。厚框、套框、日期弱化等原因是本轮设计判断，不是用户原话。
- 当前状态：维护者已选定B版，文字居左、师傅人物居右；好友5:4与朋友圈1:1均采用。下文保留比较阶段记录。未改生产代码或部署。

## 实际交付

Antigravity `gemini-3.8-flash-high` 实际改写原型，对话 `ff1b1b60-7e3d-4a76-9cbb-91d372f340b7` 返回 SUCCESS。A“素笺日历”沿用首页册页构图，B“留白日签”将日期居首、五行与推荐色左右配置。两版均提供好友5:4与朋友圈1:1，切换联动。

复用本地 FiveCalligraphy、FiveCalendarPrint、FiveBrush 字库及对应OFL许可。日期仍采用经固定答案核对的2026-09-24土日、辛丑日；农历八月十四、丙午年丁酉月由现有历法依赖核对。历史样例不代表今天或线上内容。

Codex复核后进一步移除遗留套框、过多说明与模拟粗体，恢复B的完整中文年月日到主要位置，修正卡片相对尺寸。原始Gemini稿与最终稿分别保存，详见[来源记录](../../output/design/existing-refinement-20260929/provenance-20261009.json)。原有详情/资料交互脚本保持原文，仅追加B分享规格联动。

## 浏览器证据

[检查记录](../../output/playwright/five-redesign-20261009-check.json)记录120个断言通过：320/375/430/1120px、四张卡片比例、可见文字边界、年月日与土日、三种本地字体加载、两版联动、详情返回及资料保存/取消/清空。页面和控制台无错误，没有资料写请求。

技术检查不证明审美被接受。当前仅提供本地浏览器设计比较，微信、鸿蒙真机及线上接入不在此次完成范围。

- [两版对比图](../../output/playwright/five-redesign-20261009-comparison.png)
- [手机页面](../../output/playwright/five-redesign-20261009-mobile.png)
- [交互稿](../../output/design/existing-refinement-20260929/index.html)，端口3291。

## 当日追加：师傅形象

维护者要求“还需要带上师傅的人物形象”。两版好友5:4与朋友圈1:1均加入首页既有师傅素材，A人物居左、B人物居右。采用原图左侧册页 `x=30,y=320,width=536,height=784` 的CSS裁切，不带入原图旧日期，面部与合十双手完整；本次没有重新生图。师傅承担品牌识别，推荐色独立成行。

Gemini `gemini-3.8-flash-high` 对话 `02e390d5-6332-4bfb-812f-1f0854311558` 返回布局代码；由Codex集成。首次直接编辑尝试未修改文件，随后采用纯文本设计交付。Codex实看后放大完整年月日与五行、修正人物占比并移除套框，原有交互脚本逐字保持。来源与原稿见[人物版记录](../../output/design/existing-refinement-20260929/portrait-provenance-20261009.json)。

[本轮浏览器检查](../../output/playwright/five-portrait-20261009-check.json)120项通过，覆盖四个宽度、两种分享规格、师傅原图加载与原有交互，无页面/控制台错误；[16组裁切读数](../../output/playwright/five-portrait-20261009-crop.json)确认各宽度仍使用指定源区域且没有拉伸。未修改生产代码、上传小程序或上线，该轮结束时尚待维护者评价，后续选择见下文。

- [好友卡人物对比](../../output/playwright/five-portrait-20261009-comparison.png)
- [朋友圈人物对比](../../output/playwright/five-portrait-20261009-square-comparison.png)
- [375px人物对比](../../output/playwright/five-portrait-20261009-mobile.png)

## 维护者选定B版

维护者明确确认“分享封面采用人物在右边 文字在左边的这一版”。选定B版用于好友/群聊5:4和朋友圈1:1；保留完整年月日、当日五行、推荐色与师傅形象。原型已收敛为仅展示选定版，A/B比较保存在[历史稿](../../output/design/existing-refinement-20260929/before-selection-20261009.html)，来源与选择记录见[确认记录](../../output/design/existing-refinement-20260929/selection-provenance-20261009.json)。

两张B版封面内容保持原文；只调整预览入口与规格切换，日常穿搭和个人资料脚本保持原文。[浏览器复核](../../output/playwright/five-selected-b-20261009-check.json)确认320/375/1120px的两种规格、图片加载和无横向溢出，控制台无错误。设计已选定，真实小程序分享接入与真机发送尚未完成。
