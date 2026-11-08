# 留白日签封面素材

当前模板 `daily-sign-v4`，2026-10-19维护者要求在留白日签的人物上方加入“国学世家”标识，并将底部行动提示改为“查看当日五行穿衣 吉色穿搭 →”（Issue #74 / ADR-0058、ADR-0059）。本版本补齐底部“衣”字的书法字形，并让箭头紧跟文案；沿用2026-10-12 B版原人物素材，移除配色答案，公历下补中文农历及完整干支；日期和日五行取当前所选日期的公开内容。

- 人物来自 `apps/miniprogram/src/assets/portrait-album-reference.jpg`，原文件SHA-256为 `6ef7d9ac9e8b16b647a3354541cd49adae936e53e8f53e5c022db8a7753f15e0`。区域 x30 y320 w536 h784，机械裁切缩放430×629，JPEG88，内嵌到 `portrait.generated.ts` 供编译后使用。没有重新生成人脸。
- 日期字形复用 `five-calendar-print.woff2`，题字复用 `five-brush-candidate.woff2`；小标签从现有臻楷同源官方v0.825完整字体补足。字形轮廓导出到 `glyphs.generated.ts`，不增加服务器字体或浏览器依赖。
- 补字源 `https://github.com/lxgw/LxgwZhenKai/releases/download/v0.825/LXGWZhenKaiGB-Regular.ttf`，SHA-256 `40876902a7ce25268ab710ad8fe6e2b63bc002aa4b68d22fd45fc1243726ced5`。
- 再生成命令：在有 fonttools[woff] 4.60.1 的隔离 Python 环境运行 `python scripts/share-cover/export-glyphs.py /path/to/LXGWZhenKaiGB-Regular.ttf`。脚本先核对完整字体摘要，不联网；运行时不需要 Python 或 fonttools。
- [日期字体许可](OFL-FiveCalendarPrint.md)、[题字许可](OFL-FiveBrushCandidate.md)、[臻楷许可](OFL-FiveCalligraphy.md)也完整嵌入生成代码注释，随编译产物保留。
- 人物服饰仅为固定品牌形象，不代表当日推荐颜色。外部图片不展示推荐色或色样。
- 包内 `share-brand-friend.png` / `share-brand-timeline.png` 从同一 renderer 的 null 内容生成，缓存文件名升级为v2，避免复用旧兜底。
- 海报底部小程序码只使用微信官方响应；自动测试中的纯色图片仅为协议替身，不作为可分享素材。
- “国学世家”标识来自维护者本轮提供的原始Logo附件，内嵌到 `guoxue-logo.generated.ts`；源图SHA-256为 `6d20031644fbb904fa504da1647d61d8691131f8dbc6783a60278f6610c7f111`。它只作为品牌标识，不改变日期、五行或穿搭内容。
