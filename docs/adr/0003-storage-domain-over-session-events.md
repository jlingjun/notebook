# 跨 session 数据用存储域，不用 session 事件

条目的持久化走 `ctx.storageDomain`（存储域 `notebook`），不给 session 追加自定义事件。原因是官方约束：session 事件的读者只接受带 `ignorable: true` 标记的未知事件，而 `Session.append` 无法打这个标记——自定义 session 事件这条路在平台上根本走不通。且条目本质是同项目内跨 session 共享的数据，不属于任何单一 session 的事件流。这个约束在代码里不可见（看代码只会疑惑"为什么不用现成的 session 事件"），故记录。
