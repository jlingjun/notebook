# 06: 打磨与打包

**What to build:** locale（en/zh，英文 sentence case）、icon.svg（36×36 无底砖、主题安全）、docs/DETAIL.md（恰一行 preview）、主题 token/390px 校验，完整执行 DESIGN.md §13 验证计划，产出可安装的 bundle。

**Blocked by:** 03 项目所有者编辑任意条目, 04 Fork 透视继承, 05 孤儿条目标记

**Status:** ready-for-agent

- [ ] 所有可见文案走客户端 locale 服务，en/zh 齐全，英文标题 sentence case
- [ ] 只做主题 token（经 Theme.listTokens），无写死颜色；亮/暗主题均正常
- [ ] 390px 宽度无横向溢出；无 slot 崩溃日志；不读别的插件 DOM、不用 iframe、不写 document.body
- [ ] icon.svg 36×36、无底砖、主题安全，符合 artwork 规范
- [ ] docs/DETAIL.md 恰一行 preview；package.json/cordis.patch.yml 字段与模板一致，依赖版本与运行中 DSH 对齐
- [ ] 完整跑 DESIGN §13 验证计划：`application: applied` → cordis_inspect_query 三项确认（服务/工具/slot）→ 功能自测（自写自读、互读、跨写拒绝、fork、杂乱 session）→ UI 检查 → 一次 UI/UX 评审
- [ ] 验证报告明确区分「安装与 slot 注册成功」与「渲染需人工确认」的边界
