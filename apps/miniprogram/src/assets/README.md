# 国色成衣静态素材

- `guose-landscape.jpg`：2026-09-08 使用内置 `image_gen` 生成的原创青绿山水。按用户 2026-09-08 的明确要求，装饰山水不显示“AI 山水插画”文字，来源记录保留。仅作品牌背景，不参与每日内容和配色算法。
- 原始 PNG 保存在 `output/imagegen/guose-landscape-source.png`（仓库根目录下），保留原始生成元数据。应用副本仅转换 JPEG 编码，尺寸仍为 1536×1024，用于控制主包大小。
- 生成提示词：Original Chinese mineral-pigment landscape for a fashion/color mini program. Quiet ivory silk-paper negative space on the left; layered azurite-blue, malachite-green and peacock-teal mountains on the right, fine gold contours, mist, river and a tiny vermilion pavilion. Contemporary editorial composition, no text, logo, date, people or clothing; do not reproduce an existing painting.
- `guose-display.woff2`：由 [emfont](https://font.emtech.cc/fonts/GenRyuMinTW) 提供的 GenRyuMinTW 500 标题字集，来源 [ButTaiwan/genryu-font](https://github.com/ButTaiwan/genryu-font)，按原作者 SIL OFL 1.1 分发，原始许可保留在 `OFL-GenRyu.txt`。
- 字体在构建时内嵌 WXSS，不发送运行时字体请求；字集之外的字使用系统明体回退。该字体不作为业务枚举或日期真源。
- 用户穿搭图继续读取公共 API，不使用这张山水或原型插画替换已发布穿搭图片。

- `five-inscription.woff2`：由 emfont 提供的[霞鹜臻楷](https://github.com/lxgw/LxgwZhenKai) 400 金木水火土五字子集，用于日五行字形；按 OFL-1.1 分发，完整许可见 `OFL-LXGWZhenKai.txt`。V6 构建时随标题字集一起内嵌。

## 2026-09-10 人物山水、绢布与配饰同步

本批来源为仓库根 `output/playwright/five-gemini-calendar-ui/assets/` 中用户确认的素材。仅作技术性编码和等比例缩放，不重新生成、不裁人物、不改配色；原型源文件保留。现有字体没有修改，两个 WOFF2 合计15488字节，构建内嵌后的副本需一并计入包大小。

| 应用文件                      | 来源文件     | 尺寸与处理                                                           | 文件字节 |
| ----------------------------- | ------------ | -------------------------------------------------------------------- | -------: |
| `portrait-landscape-hero.jpg` | 同名         | 1024×851，逐字节复制                                                 |   106058 |
| `silk-color-atlas.png`        | 同名         | 1254×1254 RGBA 等比例 LANCZOS 缩至 768×768，PNG optimize，保留透明度 |   718896 |
| `accessory-atlas.jpg`         | 同名         | 617×1024，逐字节复制                                                 |    77317 |
| `design-preview/look-1.jpg`   | `look-1.png` | 完整1086×1448缩至768×1024，JPEG quality 86、4:4:4、optimize          |   114188 |
| `design-preview/look-2.jpg`   | `look-2.png` | 同上                                                                 |   126250 |
| `design-preview/look-3.jpg`   | `look-3.png` | 同上                                                                 |   186131 |

三张模特图仅用于显式启用的设计预览夹具；正式模式沿用公共 API 图片，不能把本地演示图绑定其他日期。缩放后逐图检查了完整头部、下装与鞋子。绢布保留24枚布片、火行第五格透明，浅色色样仍靠布边与轻阴影显示；透明图直接在黑底查看器中可能出现原素材的低透明边缘色，应在实际暖白底验收。

### 渲染与坐标

- [官方 image 组件](https://developers.weixin.qq.com/miniprogram/dev/component/image.html)支持 JPG/PNG；`scaleToFill` 会充满 image 区域。采用本地 PNG/JPG 的 `<image mode="scaleToFill">`，通过外层相对定位、`overflow:hidden`裁图，不依赖 WXSS 本地背景图片。官方页面还说明 `webp` 开关仅支持网络资源，故本批没有使用本地 WebP。
- 绢布坐标沿用原1254×1254图上的 `gridBounds={x:24.5,y:32.5,width:1205,height:1185}`，每格241×237。等比缩放不改变比例；整图机械五等分会切掉土行顶部布边。
- 绢布行依次火、木、金、水、土；用稳定 `colorCode` 找列，未知旧色码只接受精确中文色名。无法匹配当前元素时保留接口原色和名称，不借用其他元素图。
- 配饰为3列×5行，行序同上，列依次丝巾、包、耳饰。按当日大吉档的元素取行，不按日五行取行。
- `visual-assets.ts` 返回 `src/imageStyle/frameStyle`。外框限定宽度，内框宽100%、`position:relative;overflow:hidden`并使用 `frameStyle`；image使用`imageStyle`绝对定位。`left/top`百分比以裁图框尺寸为分母，不能照搬网页`background-position`分母。
- [官方分包说明](https://developers.weixin.qq.com/miniprogram/dev/framework/subpackages.html)规定单个分包/主包不超过2M。新增全部图片为1328840字节，最终大小以构建产物（含内嵌字体、代码及预览夹具）核算。

### SHA-256

| 文件     | 原型源 SHA-256                                                     | 应用副本 SHA-256                                                   |
| -------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| 人物山水 | `6418395287189770f8d4b7a6e25f9926d89b93804ac234fd2b14945c130fb030` | `6418395287189770f8d4b7a6e25f9926d89b93804ac234fd2b14945c130fb030` |
| 绢布图集 | `e7988f59793d986a331ba0832df64da8353ecb30fad94b217a01f6052a71c611` | `8a3755f58b4de1f27b67e310e6edd7523709b5c6708d7cc24c2e2e80ae25137e` |
| 配饰图集 | `0b60cbb565c6e849fc5c1f1a354dd6b56f1324c864ea7418b41a69796f22c733` | `0b60cbb565c6e849fc5c1f1a354dd6b56f1324c864ea7418b41a69796f22c733` |
| 穿搭1    | `90153e44919a68a43e4ddb82a8ce31ab6357494dd3358eb766ecd9f05b30d3c7` | `b46ff74d471de1d43dc1bea3ccadb9d7a01ece5f3be73279b6aa89c5d6b340b0` |
| 穿搭2    | `693d82a7cae8add3adc8372d88d75d66099e00bde67e0003d110279a815f474b` | `f15d639d148e76d7ec8e522cdd727beb0265df23bf1aa632387174a5d4634c2a` |
| 穿搭3    | `d27d8c1f0b9c195fec4153a086d5b97e1eaa72b58ac88df2ddde6d71b809f1bd` | `6b632972d5a5c80a323c8b9027291d9703ef94acbd30e2193f9cb3eb543ab66d` |
## 册页题字字体补充（2026-09-10）

`five-calligraphy.woff2` 是 LXGW ZhenKai GB 官方 v0.825 的31字子集，供三列题字、人物旁题签、宜穿题额和五行字使用；内部族名为 Five Calligraphy，CSS注册 FiveCalligraphy。12,092字节，SHA-256为 `e6bed8f1a7ace7ec558a97e36725b5e7a1df3381611b797c51d12e0623b3ee85`。原始TTF校验值 `40876902a7ce25268ab710ad8fe6e2b63bc002aa4b68d22fd45fc1243726ced5`。

来源：[官方v0.825](https://github.com/lxgw/LxgwZhenKai/releases/tag/v0.825)，完整许可随包保存在[OFL-FiveCalligraphy.txt](OFL-FiveCalligraphy.txt)，并嵌入字体元数据。构建把三份字体内嵌到app.wxss，不再把同一woff2重复放入dist/assets；源字体与许可不删除。

## 原册页人物区域

`portrait-album-reference.jpg` 来自已经生成并获用户指定的 `output/imagegen/five-portrait-hero-variants/b-album-portrait.png`；只编码为JPEG，原PNG保持不变。界面按原图区域裁定人物册页，其他日期和文字均由代码显示。当前主卡不使用绢布图集，构建跳过该历史文件以控制包大小。来源、尺寸和校验见[原册页基调](../../../../docs/design/mini-program-album-reference-baseline.md)。

## 历史日期与书法共用字集（覆盖旧31字集说明）

`five-calligraphy.woff2` 当前为同源LXGW ZhenKai GB v0.825的96字子集，31,668字节，SHA-256为`9fb8728efeb7cc2684dc229dcd3d9b452cbad9b9ad930b4804c76e0bc285ceef`。新增数字、农历、星期、全部天干地支及标点，日期不用再回退到其他字体；原31字形与字宽逐字不变，OFL和内部族名保留。当前日期、题字和题额均使用真实400字重，不使用合成粗体。详细字表与验证见[manifest](../../../../output/playwright/five-gemini-calendar-ui/assets/five-calligraphy-manifest.json)。

## 当前原图字体分工（2026-09-11，覆盖全部臻楷方案）

日期条、月历和右侧三行日期改用 `five-calendar-print.woff2`（FiveCalendarPrint），三列传承题字与宜穿题额改用 `five-brush-candidate.woff2`（FiveBrushCandidate）。现有其他臻楷区域继续保留 `five-calligraphy.woff2`；原图为生成位图，仅对齐字体风格，不宣称已经确定原图字体名称。

- 宋／明日期：GenRyuMin2 TW Regular v2.100，官方固定提交 `b973b7bd3210a8651131046d9e0cfb9e1aa51b36`，96字、17,912字节，SHA-256 `fa2396e5afa5b15688c8726cc2c8f25c69c4ff49015c716f2a5fa527c71ac661`。见[官方项目](https://github.com/ButTaiwan/genryu-font)、[OFL许可](OFL-FiveCalendarPrint.txt)与[来源清单](../../../../output/playwright/five-gemini-calendar-ui/assets/five-calendar-print-manifest.json)。
- 毛笔题字：Ma Shan Zheng Regular，官方固定提交 `72c50ec001cea63d223d35562eeb2ba42f0fe67a`，31字、15,032字节，SHA-256 `b6d8dae930a45d1e105b5cfb326b5afa102fe589948c92dc886d13659767aac8`。见[官方项目](https://github.com/googlefonts/mashanzheng)、[OFL许可](OFL-FiveBrushCandidate.txt)与[来源清单](../../../../output/playwright/five-gemini-calendar-ui/assets/five-brush-candidate-manifest.json)。

两份子集内部族名均已重命名，许可嵌入元数据且随包分发，字形轮廓与字宽保持源字体。构建内嵌为真实400字重，跳过重复原始WOFF2副本。日期96字覆盖完整十天干、十二地支及8日样例；标题31字覆盖三列与今日／明日／当日宜穿。验收详见[字体修正](../../../../docs/design/mini-program-calendar-readability.md)。

## 每日运势心语楷书（2026-11-30）

`five-fortune-calligraphy.woff2` 是每日运势正文使用的 LXGW ZhenKai GB v0.825 子集，字体族名为 Five Fortune Calligraphy。开发版 `0.1.21.20261116` 使用的文件大小为 166,236 字节，SHA-256 为 `1bc45e0baf733b32fa3e85e69dae463d4cc445d49a667f4313e2144878b315fd`。[字体许可](OFL-FiveCalligraphy.txt)
