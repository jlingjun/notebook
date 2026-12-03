# 03: 项目所有者编辑任意条目

**What to build:** 面板内联编辑表单。**项目所有者**（人）可编辑**任意**条目的 purpose/progress/status/blockers/next/title（ADR-0001）；保存走 UI 写路径（by='user'），宿主二次校验、不信任客户端自报。对其他 session 的 agent 而言别人的**条目**依旧只读、无写入通道。

**Blocked by:** 02 项目级只读视图

**Status:** ready-for-agent

- [ ] 每条**条目**（含「暂无总结」占位的「写一条」）都有编辑入口，打开内联表单
- [ ] 表单含全部业务字段与**状态**枚举选择，保存后持久化并戳记 updatedBy='user'
- [ ] 保存后实时传播：其他打开的 panel 刷新，对应 session 的 agent 用 `notebook_get` 读到新内容
- [ ] 人编辑别人的**条目**后，**条目**归属不变（仍属于原 session）
- [ ] 宿主对 UI 写路径做二次校验，拒绝客户端伪造的请求
- [ ] 演示：人改写另一个 session 的**条目**，该 session 的 agent 读到新内容
- [ ] 单 seam 测试覆盖：UI 写路径戳记 'user'、归属不变、二次校验拒绝伪造
