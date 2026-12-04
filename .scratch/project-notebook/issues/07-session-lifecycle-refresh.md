# 会话生命周期触发的面板刷新与归档可视化

Status: resolved

## 背景

记事本的更新机制（ticket 01–05）只覆盖「写入 → 推送」：`notebook_update`/`update` 写入后 `emitChanged` 唤醒 `watch` 流，面板整视图刷新。但会话是动态发展的——以下变化**不产生 notebook 写入**，面板会陈旧到下次写入或手动刷新：

- 新会话加入项目（`session/created`）
- 会话结束/被删除（`session/disposed`，孤儿标记需重算）
- 会话归档/取消归档（`workspace/session-archived` / `workspace/session-unarchiving`）
- 工作区增删/改名（宿主无事件，项目选择器只在挂载时拉取一次）

## 需求

1. 宿主订阅上述 4 个会话生命周期事件，任一触发即 `emitChanged`（唤醒全部 watcher 重算视图；重算便宜，写入突发由 revision 门控天然合并）。会话事件是 Scoped 事件，监听需 `{global: true}`。
2. 面板每次收到 `watch` 流帧时顺便重拉项目列表，覆盖工作区增删改名；当前选中项目消失时回退到默认项目。
3. 归档可视化：`projectView` 视图项与 `notebook_list` 条目增加 `archived` 标记（数据源：`workspaceRegistry.archivedSessionIds`）；面板对归档会话置灰并显示「已归档」徽标。归档与孤儿（已删除）相互独立，可同时成立。

## 验收

- 新会话加入项目后，无需任何 notebook 写入，面板在生命周期事件后自动出现该行。
- 会话归档/取消归档后，面板自动更新置灰与徽标。
- 会话删除后（持久化记录消失），孤儿标记自动出现。
- 工作区改名后，面板标题与选择器在下一流帧后更新。
- seam 测试：生命周期事件触发 watch 重推（无写入）；视图/list 的 archived 标记；archived 与 orphan 独立。

Blocked by: —
Blocks: —

## Answer

- 宿主 `NotebookService.attachLifecycle()`：订阅 `session/created`、`session/disposed`（Scoped 事件，`{global: true}`，仿 dsh-api-session-controller）与 `workspace/session-archived`、`workspace/session-unarchiving`，任一触发即 `emitChanged({sessionId})`——revision 前移、唤醒全部 watch 监听者重算视图。`emitChanged` 参数从 row 泛化为 `{sessionId?, projectId?}`。经 `ctx.on` 注册，卸载自动清理。
- 视图项与 `notebook_list` 条目新增 `archived` 标记（`workspaceRegistry.archivedSessionIds`，注册表全局集合）；与 `orphan` 相互独立，归档后删除可同时成立。
- 面板：归档行置灰（与孤儿同一 opacity 0.55 规则）+「已归档 / Archived」徽标（与「已删除」可同时出现）；`watch` 每个流帧顺带重拉项目列表（工作区增删改名无宿主事件，这是最省的补法），当前选中项目消失时回退到列表第一个。
- 事件面来源（宿主实测存在的 cordis 事件）：`session/created`、`session/disposed`、`workspace/session-archived`、`workspace/session-unarchiving`；工作区级变更无事件。
- 测试：seam 31→33（生命周期事件无写入唤醒 watch 流；视图/列表 archived 标记与 orphan 独立性、归档后删除双标记），smoke 4，全绿。
