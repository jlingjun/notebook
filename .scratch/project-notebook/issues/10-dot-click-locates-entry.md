# 10: 状态点跳转后定位并展开对应条目

Status: resolved

## 背景

spec 用户故事 4（spec.md:22）：「点击状态点打开笔记本面板并**定位到对应 session**，以便快速深入查看」。当前只实现了「打开」，没有实现「定位」：

- 状态点 `NotebookDot.open`（plugin/client.js:980-983）只调 `face.openPanel()` → `ctx.layout.selectPanel(PANEL_ID)`（client.js:1105），**不携带任何 session 信息**。面板打开后停留在上次的项目选择和展开状态，用户无法判断哪一行属于刚点击的 session——session 一多就完全迷失。
- 右键菜单 `NotebookMenuItem`（client.js:962-972）走 `face.openPanelForProject(sessionId)`（client.js:1108-1115），通过 `requestProject` 深链机制（client.js:127-152）预选项目，但同样**不定位到具体条目行**。
- 有利前提：圆点只在条目存在时渲染（client.js:978），所以点击圆点时目标条目必然存在于其项目视图中。
- 面板已有可复用的机制：深链消费（client.js:696、788-797）、`toggle(id, forceOpen)` 强制展开（client.js:800-808）、以及本仓库修复的自带滚动视口（滚动容器存在，scrollIntoView 才能生效）。

## 需求

1. 深链请求从「仅 projectId」泛化为「projectId + sessionId」（如 `pendingDeepLink = { projectId, sessionId }`）。状态点点击改为走这条深链路径：解析该 session 的项目 → 预选 → 打开面板 → 定位该 session 行。
2. 面板定位行为：选中目标项目 → 强制展开目标条目行（复用 `toggle(id, true)`，不重置用户其它展开/折叠状态）→ 目标行渲染后 `scrollIntoView` → 短暂高亮（如 1–2 秒背景闪烁，或持续的 accent 边框）让用户一眼认出目标行。
3. 等待机制：watch 流是异步的，深链到达时视图可能未 ready。需在 `view.phase === 'ready'` 且目标行已渲染时再执行展开 + 滚动 + 高亮，完成后清除待定位状态。目标行理论上必存在（圆点渲染前提），仍做防御：项目视图中没有该 session 时静默降级为仅预选项目。
4. 可重复触发：连续点击同一圆点两次，两次都执行定位。注意 React state 相同值不重新触发 effect 的坑——深链状态消费后即清空，或用单调递增计数器驱动 effect。
5. 右键菜单「打开项目记事本」语义本就是打开该 session 的记事本，一并对齐为相同的定位行为。

## 验收

- 点击 session A 的状态点：面板打开（已打开则切换），项目选择器切到 A 所属项目，A 的条目行展开、滚动进入可视区域并带有可识别的高亮。
- 面板已打开时点击另一项目的 session B 的状态点：项目切换 + B 行定位，效果同上。
- 连续点击同一状态点两次，两次都执行滚动定位。
- 用户手动折叠过的行被深链定位时重新展开，其余行的展开/折叠状态不变。
- 目标 session 不在所选项目视图中的异常情况（如写入竞态）不报错、不空白，静默降级为仅预选项目。
- 亮/暗主题下高亮均可见；390px 宽度无横向溢出。
- 客户端 smoke 测试（test/client-smoke.test.mjs）补充深链消费与定位触发的用例。

Blocked by: —
Blocks: —

## Answer

- 深链泛化：`pendingProjectId`/`requestProject` → `pendingDeepLink`/`requestDeepLink({ projectId, sessionId })`，factory 作用域不变（plugin/client.js:127-152）；`face.openPanel` 与 `openPanelForProject` 合并为 `openPanelForSession(sessionId)`——解析项目、发深链、打开面板，项目解析失败也照常打开。
- 状态点（NotebookDot）与右键菜单（NotebookMenuItem）统一改走 `openPanelForSession`。
- 面板定位：`locate` state（每次请求新建对象，同一点连击可重复触发）；定位 effect 等 `view.phase === 'ready'` 且目标行存在 → 强制 `expanded.add`（不影响其它行）→ 50ms 后（等展开重排）对 `[data-notebook-session]` 行 `scrollIntoView({block:'center', behavior:'smooth'})` → 高亮 1.8s 后清除。目标行缺失时静默降级为仅预选项目。
- 高亮：EntryRow 根元素 `data-notebook-session` + `highlighted` prop，accent 14% `color-mix` 背景 + 0.6s 过渡淡出；滚动视口挂 `scrollRef`。
- 测试：smoke 4→6（openPanelForSession 成功路径：先解析项目再 selectPanel；失败路径：仍打开面板）。定位交互本身需真实 React 渲染器，超出 smoke harness 能力，按 spec Testing Decisions 走人工验证（刷新页面后点圆点确认展开+滚动+高亮）。seam 38、smoke 6 全绿（沙箱内 `node --test` 多文件 spawn EPERM，须 `node test\<file>` 直接跑）。
