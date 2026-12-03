# Fork 的条目继承用透视而非复制

fork 出的新 session 从未写过自己的条目时，读路径向上透视一级父 session 的条目用于展示，数据层**不复制**；新 session 首次写入后以自己的 sessionId 落库，从此与父 session 彻底独立。原因：复制会产生"双胞胎"条目，之后两边各自更新互不同步，面板上无法分辨哪条是真的；透视继承既能让 fork 立刻有上下文可见，又不污染父条目。

## Consequences

- `getRow` 找不到本 session 的条目时需要沿 `session.header.parentSession` 向上查一级——这个"读时回溯"在代码里反直觉，故记录。
- v1 只透视一级：多级 fork 链（C←B←A，B 未写过）中 C 看不到 A 的条目，显示"暂无总结"。这是有意简化，`sessionQuery.traceSession` 可在未来支持全链回溯。
