# 04: Fork 透视继承

**What to build:** fork 出的新 session 未写过自己的**条目**时，读路径沿 `session.header.parentSession` 向上找一级父 session 的**条目**展示（ADR-0002，数据层不复制）；新 session 首次写入后彻底独立。v1 只透视一级：多级 fork 链中隔代不可见，显示「暂无总结」。

**Blocked by:** 02 项目级只读视图

**Status:** resolved

- [x] fork 事件产生时不复制**条目**（rows 表无双胞胎记录）— 读取不做任何写入；seam 测试断言 getRow(fork) 仍为 undefined
- [x] 未写的 fork 在面板中显示**透视继承**的父**条目**，可区别于自有条目（「继承自父会话」徽标，tooltip 显示来源会话名）
- [x] fork 的 agent 调 `notebook_get`（缺省=自己）得到继承的父**条目**内容（row.sessionId 为父 id，自身即来源信号）
- [x] fork 首次 `notebook_update` 后以自己的 sessionId 落库，此后不再继承；父**条目**不受污染 —— 写路径只合并自有行，不回填继承字段
- [x] 多级 fork 链（C←B←A，B 未写过）中 C 显示「暂无总结」（只透视一级）— seam 测试覆盖
- [ ] 演示：fork A → 面板显示继承**条目** → fork 写自己 → 两条独立演进 —— 需应用重载/页面刷新后人工验收
- [x] 单 seam 测试覆盖：继承读取、首次写后独立、父条目不污染、隔代不可见

## Answer

Read-side virtual inheritance (ADR-0002), no data copies:

- Service: `parentOf(sessionId)` reads `session.header.parentSession` from
  the live sessions service; `resolveRow(sessionId)` resolves
  `{ row, inheritedFrom }` — the own row wins, otherwise the direct parent's
  row marked with its id, otherwise undefined. One level only: a grandchild
  of an unwritten middle fork resolves to nothing and shows「暂无总结」.
- Writes never consult resolveRow: a fork's first `notebook_update` merges
  onto its own (absent) row, lands under its own sessionId, and the parent
  entry is untouched — full independence from the first write.
- `notebook_get` returns the inherited row (its sessionId ≠ caller signals
  the inheritance); `notebook_list` filters inherited duplicates out, so the
  parent appears exactly once.
- Remote `get` now returns `{ row, inheritedFrom }`; the status dot unwraps
  it, and the panel marks inherited rows with a「继承自父会话」badge
  (tooltip names the source session).
- Verification: 29 seam tests + 3 client smoke tests pass. GUI demo pending
  app reload.
