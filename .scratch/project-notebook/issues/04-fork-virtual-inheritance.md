# 04: Fork 透视继承

**What to build:** fork 出的新 session 未写过自己的**条目**时，读路径沿 `session.header.parentSession` 向上找一级父 session 的**条目**展示（ADR-0002，数据层不复制）；新 session 首次写入后彻底独立。v1 只透视一级：多级 fork 链中隔代不可见，显示「暂无总结」。

**Blocked by:** 02 项目级只读视图

**Status:** ready-for-agent

- [ ] fork 事件产生时不复制**条目**（rows 表无双胞胎记录）
- [ ] 未写的 fork 在面板中显示**透视继承**的父**条目**，可区别于自有条目（如标记来源）
- [ ] fork 的 agent 调 `notebook_get`（缺省=自己）得到继承的父**条目**内容
- [ ] fork 首次 `notebook_update` 后以自己的 sessionId 落库，此后不再继承；父**条目**不受污染
- [ ] 多级 fork 链（C←B←A，B 未写过）中 C 显示「暂无总结」（只透视一级）
- [ ] 演示：fork A → 面板显示继承**条目** → fork 写自己 → 两条独立演进
- [ ] 单 seam 测试覆盖：继承读取、首次写后独立、父条目不污染、隔代不可见
