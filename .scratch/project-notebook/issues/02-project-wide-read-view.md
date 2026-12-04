# 02: 项目级只读视图

**What to build:** `notebook_list` 工具（缺省=调用方所在**项目**，按 cwd → workspaceRegistry 动态判定，Q8）+ 面板全量列表：列出**项目**内所有 session，有**条目**的可折叠展开（目的/进度/卡点/下一步）、无**条目**的显示「暂无总结」占位；每条显示**标题**、状态点、更新时间、**写者**；订阅 `notebook/changed` 实时刷新；项目选择器默认当前活动 session 的 workspace、可切换。可选增强：session 行 hover 卡片显示一行摘要（**标题**+**状态**）。

**Blocked by:** 01 Tracer bullet — 自写自读闭环

**Status:** resolved

- [x] `notebook_list` 无参数调用返回调用方所在**项目**的全部**条目**，含**标题**字段供按会话标题匹配
- [x] 面板列出**项目**内所有 session，未写过的显示「暂无总结」占位
- [x] 每条**条目**可折叠，展开显示目的/进度/卡点/下一步
- [x] 每条显示**标题**、**状态**点、更新时间、**写者**（agent/人）
- [x] 任一 session 写入后，其他打开的 panel 实时刷新，无需手动重载 —— 经 `notebook/watch` typert 流实现（见 Answer 的偏差说明），不是 `notebook/changed` 事件
- [x] 项目选择器默认取当前活动 session 的 workspace，切换后列表随之切换
- [ ] 演示：两个 session 各写一条**条目**，互相通过 `notebook_list` 读到对方，面板实时可见 —— 需应用重载/页面刷新后人工验收（与 ticket 01 的 GUI 验收一并做）
- [x] 单 seam 测试覆盖：list 按动态判定过滤**项目**、行内 projectId 缓存与动态判定不一致时以动态为准
- [ ] （可选）hover 卡片显示一行摘要 —— 未做，留待 ticket 06 打磨阶段评估

## Answer

Built the project-wide read view on top of the tracer bullet:

- Host: `NotebookService.projectView(projectId)` lists the workspace's
  sessions in registry order (`entry` or `null` placeholder), and unions in
  stored rows whose *live* session→cwd→workspace resolution lands in the
  project even when the workspace account or the row's cached projectId
  lags — dynamic resolution wins (Q8). `listProjects()` feeds the picker.
- Live refresh deviates from the ticket text: `notebook/changed` cannot
  reach the client (gateway forwarded-event allowlist is closed to plugins,
  found in ticket 01). Instead `notebook/watch` is a typert *stream* Remote
  method (baseline view, then a fresh snapshot after every persisted write;
  revision-gated loop, bursts coalesce, dispose/abort ends it). The host
  still emits `notebook/changed` for host-side listeners.
- Remote surface now: `get` / `projects` / `default_project` / `view` /
  `watch` (all SRC-mode markers, json string params).
- Client: panel rewritten as project-level view — picker (defaults to the
  active session's workspace via `default_project`), collapsible rows with
  status dot, title (entry title → session displayTitle → 未命名), update
  time, placeholder 「暂无总结」, expanded detail fields; refreshes
  instantly through the watch stream, retry button on failure.
- Tool: `notebook_list` defaults to the caller's project (dynamic), returns
  entries latest-write-first; optional `project_id` override; clear error
  when the caller belongs to no workspace.
- Verification: 22 seam tests + 3 client smoke tests pass. GUI acceptance
  (two sessions cross-reading, live panel refresh) pending app reload.
