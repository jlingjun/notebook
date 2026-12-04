# 01: Tracer bullet — 自写自读闭环

**What to build:** 可安装的 bundle 骨架（宿主 NotebookService + 存储域 `notebook`），agent 通过 `notebook_update` 写自己 session 的**条目**、通过 `notebook_get` 读回；session 行上有常驻状态点，点击打开主面板看到自己的**条目**。第一次完整穿透 schema/service/tool/UI/安装全链路。

**Blocked by:** None (can start immediately)

**Status:** resolved

- [ ] bundle 安装后显示 `application: applied`；宿主服务 `notebook`、工具 `notebook_update`/`notebook_get`、slot（session 行状态点 + 主面板 key `notebook`）均可通过 cordis_inspect_query 查到
- [ ] **条目**懒创建：未写过的 session 状态点显示「无条目」状态，面板显示「暂无总结」
- [ ] agent 调 `notebook_update` 写入 purpose/progress/status/blockers/next 后持久化成功，自动戳记 updatedAt 与 updatedBy='agent'
- [ ] `notebook_update` 不接受目标 sessionId 参数，物理上只能写自己的**条目**
- [ ] agent 调 `notebook_get`（缺省=自己）读回刚写入的完整**条目**
- [ ] 点击状态点打开主面板并看到自己的**条目**内容
- [ ] 单 seam 测试（宿主服务接口 + 工具 exec 入口，平台服务 mock）覆盖：写自己成功、戳记正确、跨 session 写被拒绝

## Answer

Built and installed the tracer bullet (plugin/ + test/):

- Host: `NotebookService` as a plain dependency-free class; Remote discovery
  via the gateway source fallback (prototype markers +
  `typertRemote` binding) instead of the unavailable typert generator.
  Storage domain `notebook` v1, hand-built spec (load-time `parseRow` gate).
  Tools `notebook_get` / `notebook_update` as plain ToolDefinitions (raw JSON
  Schema, inline validation) — `defineTool` is unresolvable from a
  link-installed local bundle.
- Client: hand-written Remote contribution (`{mode:'strict'}` placeholders,
  no zod), main panel key `notebook`, sidebar.panellist entry, session-row
  leading status dot.
- Verification: 12 seam tests + 3 client smoke tests pass (node, in-process);
  bundle installed and enabled; live round-trip from a real agent session
  (notebook_update wrote a stamped entry, projectId resolved through
  session → cwd → workspace registry, notebook_get read it back).
- Deviation found during bring-up: `notebook/changed` cannot reach the
  client (the gateway's forwarded-event allowlist is closed); ticket 02's
  live refresh must use a typert stream method instead of `$on`.
