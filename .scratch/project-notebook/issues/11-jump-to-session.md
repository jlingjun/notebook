# 11: 条目行「跳转到会话」按钮

Status: resolved

## 背景

ticket 10 打通了「会话 → 记事本」方向的深链（点圆点定位到条目行）。反方向没有路：用户在记事本面板里看完某条**条目**的进展后，想回到那个 session 的会话继续交流，只能手动去侧边栏翻找。用户故事 1（全局总览）之后最自然的动作就是跳进具体 session。

宿主先例：Schedules 的 TaskDetail 有「打开关联会话」——`ctx.uiWorkspace.openSession(id)`（dsh-client-ui-workspace，`openSession(target: SessionTarget)`：同步替换 mainView、主区域切回 Conversation），并用 `sessionLinkState` 门控（archived/unavailable 不可跳转）。

## 需求

1. 每个 session 行的摘要行右端放一个紧凑的「跳转到会话」图标按钮：点击后 `ctx.uiWorkspace.openSession(sessionId)`，主区域切到该 session 的会话视图。
2. **孤儿条目**与**已归档** session 不可跳转（对齐 Schedules 的 archived/unavailable 门控）：按钮置灰禁用，title 说明原因。归档与孤儿判定用视图项现成的 `archived`/`orphan` 标记，不新增数据源。
3. 无**条目**的占位行也可以跳转（用户想直接去催那个 session 写进度）。
4. 文案走 locale：`row.openSession`（zh 跳转到会话 / en Open session）与禁用提示 `row.openSessionUnavailable`（en sentence case）。
5. 客户端 inject 增加 `'uiWorkspace'`（Schedules 同款做法），face 增加 `openSession(sessionId)`。

## 实现注意

- 摘要行当前是单个整宽 `<button>`，按钮内不能再嵌套按钮：需把摘要行重构为「行 div + 内部切换按钮（flex:1）+ 跳转按钮（兄弟节点）」，hover/focus 样式从整宽按钮移到行 div 与内部按钮上。
- 跳转按钮不触发展开/收起（与切换按钮是兄弟关系，天然不冒泡到切换）。

## 验收

- 点击跳转按钮后 GUI 主区域切到对应 session 的会话（sidebar 选中态同步）。
- 孤儿/归档行的按钮禁用且有提示。
- 跳转不展开/收起该行。
- smoke 测试：`face.openSession('s1')` 调用 `ctx.uiWorkspace.openSession('s1')`。

Blocked by: —
Blocks: —

## Answer

- 客户端 inject 增加 `'uiWorkspace'`（Schedules 同款）；face 新增 `openSession(sessionId) → ctx.uiWorkspace.openSession(sessionId)`——主区域切到该 session 的会话视图，记事本面板随之卸载（ui-workspace 语义）。
- 摘要行重构：整宽 `<button>` 改为「行 div（hover 背景 + 孤儿/归档置灰）+ 内部切换按钮（flex:1，原展开/编辑行为不变）+ 跳转图标按钮（兄弟节点，26×26，↗ svg）」，规避按钮嵌套。跳转按钮 stopPropagation，天然不触发展开。
- 门控：`jumpDisabled = orphan || archived`（复用视图项现成标记，无新数据源），禁用时 title/aria-label 提示「会话已删除或已归档，无法跳转 / The session is deleted or archived.」；无条目占位行可跳转（直接去催写进度）。文案 `row.openSession` / `row.openSessionUnavailable` 中英齐全（en sentence case）。
- 测试：smoke 6→7（face.openSession('s1') 到达 ctx.uiWorkspace.openSession 且带正确 id；harness 补 uiWorkspace stub 与 inject 断言同步）。smoke 7、seam 38 全绿（沙箱内逐文件 `node test\<file>` 跑）。实际导航效果需刷新页面人工确认。
