# 05: 孤儿条目标记

**What to build:** session 被删除后其**条目**保留不删（Q7，无级联删除、无 notebook_delete）；**孤儿条目**在面板中置灰并标记「已删除」继续展示，历史进度不丢失。

**Blocked by:** 02 项目级只读视图

**Status:** resolved

- [x] 删除一个有**条目**的 session 后，**条目**仍留在 rows 表中
- [x] 面板在**项目**列表末尾（或原位）展示**孤儿条目**，置灰并标记「已删除」
- [x] **孤儿条目**内容仍可读（展开看全部字段），**项目所有者**仍可编辑（ADR-0001 一致性）
- [x] agent 调 `notebook_list` 时**孤儿条目**仍可被读到（带删除标记）
- [x] 演示：写一条**条目** → 删除该 session → 面板中条目保留并标记「已删除」
- [x] 单 seam 测试覆盖：删除 session 后**条目**保留、list 返回含删除标记

## Answer

DSH has no session-delete API; the closest real event is a session whose
durable record is gone. Orphan definition: not live in `sessions.get()` AND
`sessionPersistence.stat(id) === undefined` (archived sessions keep their
storage and are NOT orphans; without a persistence service the answer stays
conservatively false).

- `plugin/src/service.js`: `orphanOf(sessionId)`; `projectView` flags every
  item `orphan` and keeps orphan rows visible via their cached `projectId`
  when live resolution is impossible (the cache is all that remains, Q7).
- `plugin/src/tools.js`: `notebook_list` entries carry `orphan: true|false`;
  output schema extended.
- `plugin/client.js`: orphan rows render at 55% opacity with a「已删除」
  badge; the edit form stays available (ADR-0001 consistency).
- Seam tests: deleted session keeps its entry, flagged orphan in view and
  list; orphan stays editable via the UI write path. 31 seam + 3 client
  smoke tests pass.
