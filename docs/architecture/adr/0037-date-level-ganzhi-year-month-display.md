# ADR-0037：按所展示日期派生年月干支

- 状态：Accepted
- 日期：2026-09-10
- 任务：[Issue #48](https://github.com/Bunnker/Five/issues/48)

## 背景

用户要求日期栏完整显示年、月、日干支。现有CalendarInfo只有日干支。日干支、日五行与五档已由CalendarRuleEngine和固定答案验证，不能为了补两个展示字段改动这套规则。

## 决定

新增服务端纯展示函数 `resolveGanzhiYearMonth(fortuneDate)`，严格验证公历日期，不接受库自动进位。沿用已有锁定依赖lunar-javascript 1.7.7，以 `Solar.fromYmd` 读取所展示日期，年用 `getYearInGanZhiByLiChun`，月用 `getMonthInGanZhi`。

年在立春所在日期切换，月在节令所在日期切换。此处展示日期级历法，不按请求时辰或精确交节时刻变化；不使用春节年界或Exact方法，不计算个人八字。官方方法差异见[干支文档](https://6tail.cn/calendar/lunar.ganzhi.html)和[锁定版本源码](https://github.com/6tail/lunar-javascript/blob/v1.7.7/lunar.js)。

CalendarInfo新增成对可选的 `ganzhiYear` 与 `ganzhiMonth`，值不带年/月后缀。可选用于读取旧快照和旧响应；当前服务总会派生成对字段。新草稿生成时保存，公开与管理投影按版本的fortuneDate补齐，覆盖可能过时的这两个派生展示值，但不更改快照对象、原日干支、农历或其他字段，也不写库。

客户端只格式化字段，组合“丙午年 丙申月 丙辰日”；旧响应没有完整年月时仅显示已有日，不能自行补算。日期选择、年/月/日字段必须来自同一日期，不能复制参考图示意值。

## 保持与验收

18:00交付窗口、23:00命理日、CalendarRuleEngine、calendarRuleVersion和366日黄金数据保持不变。新增样例覆盖8月9/10日、9月8/10日、立春/白露日期边界及非法日期。历史快照投影必须证明不修改输入，原日干支即使带尾“日”也原样保留；格式化避免重复后缀。

示例：2026-08-10为丙午年、丙申月、丙辰日；2026-09-10为丙午年、丁酉月、丁亥日。此新增字段不能被宣传为个人运势结论。
