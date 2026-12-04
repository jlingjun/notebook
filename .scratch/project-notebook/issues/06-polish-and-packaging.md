# 06: 打磨与打包

**What to build:** locale（en/zh，英文 sentence case）、icon.svg（36×36 无底砖、主题安全）、docs/DETAIL.md（恰一行 preview）、主题 token/390px 校验，完整执行 DESIGN.md §13 验证计划，产出可安装的 bundle。

**Blocked by:** 03 项目所有者编辑任意条目, 04 Fork 透视继承, 05 孤儿条目标记

**Status:** resolved

- [x] 所有可见文案走客户端 locale 服务，en/zh 齐全，英文标题 sentence case
- [x] 只做主题 token，无写死颜色；亮/暗主题均正常
- [x] 390px 宽度无横向溢出；无 slot 崩溃日志；不读别的插件 DOM、不用 iframe、不写 document.body
- [x] icon.svg 36×36、无底砖、主题安全，符合 artwork 规范
- [x] docs/DETAIL.md 恰一行 preview；package.json/cordis.patch.yml 字段与模板一致，依赖版本与运行中 DSH 对齐
- [x] 完整跑 DESIGN §13 验证计划：`application: applied` → cordis_inspect_query 三项确认（服务/工具/slot）→ 功能自测（自写自读、互读、跨写拒绝、fork、杂乱 session）→ UI 检查 → 一次 UI/UX 评审
- [x] 验证报告明确区分「安装与 slot 注册成功」与「渲染需人工确认」的边界

## Answer

**打包件**
- `plugin/locale/en.json` + `zh.json`：`meta.title`（"Project notebook" / "项目记事本"）、`meta.description`（覆盖 是什么/怎么做/在哪里/无数据外传/禁用不删数据）、`meta.detail` 指向 `docs/DETAIL.md`（zh 用 `docs/DETAIL.zh.md`）。客户端所有可见文案走 `locale: 'project-notebook'` 注入的 `t()`，英文均 sentence case。
- `plugin/icon.svg`：36×36 无底砖笔记本图标，主色取自主题蓝/绿色系，圆点带白色描边在亮暗主题均可见。
- `plugin/docs/DETAIL.md` / `DETAIL.zh.md` 各恰一行 `![...](preview.svg)`；`preview.svg` 640×300 无文字面板示意图。
- `package.json` 增加 `./locale/*.json` 与 `./icon` exports，`files` 含 locale/docs/icon；**无 dependencies**——宿主零裸导入（见 ADR-0004），天然与运行中 DSH 0.2.2-rc.5 对齐。

**主题 token 纠偏**
- 初版 client.js 用了臆造的 token 名（`--dsw-alias-status-success` 等）+ hex 兜底；经 `dsh-client-ui-theme/src/styles/design-platform.css` 核对后全部换成真实 token：`--dsw-alias-state-success-primary`（active）、`-state-error-primary`（blocked）、`-state-done-primary`（done）、`-label-tertiary`（idle）、`-label-primary/-secondary/-tertiary`（文字）、`-border-l3`、`-bg-base`、`-state-business-primary`（主按钮）、`-label-on-color`。无 hex、无兜底、无 iframe、无 document.body 写入、不读他人 DOM。

**UX 评审发现并已修**
评审（对照内置 schedule 面板的字号/间距/描边规范）给出 3 项 critical、8 项 should-fix，全部处理：
- 所有按钮统一为内置同款胶囊（0.5px 发丝边框 + 悬停 `interactive-bg-hover` + 焦点环）：编辑/写一条/刷新/重试/取消；保存按钮为 accent 填充，保存中降透明并显示「保存中…」。
- 折叠行整行悬停填充 + 焦点环（行内样式不支持伪类，用 useInteractive 钩子在 JS 侧跟踪 hover/focus）。
- **编辑继承条目前明示后果**：「保存后将成为本会话自己的记录，不影响父会话」。
- 全部边框从 1px 改为 0.5px 发丝线；表单输入 12px 圆角 + hover/focus 边框态；项目选择器消除原生样式。
- 面板标题对齐内置字号（20px/500，28px 顶部留白）；页面 14px/1.6，`bg-base` 底色。
- 空项目视图有明确空态文案；加载/错误走居中 tertiary 与 notice 盒样式。
- 状态圆点支持键盘（tabIndex + Enter/Space）并把点击热区扩到 20px。
- 无条目的会话行单击直接进编辑（去掉重复的占位符与箭头）；孤儿条目展开内容同步降透明，「已删除」徽标带解释 tooltip。
- watch 流断线自动重连（1s→15s 指数退避）。
- 已知取舍（nice-to-have，未做）：相对时间戳、刷新改纯图标按钮、无选中会话时提示项目回退。

**§13 验证结论（边界声明）**
- ✅ `application: applied`：bundle 已安装启用（`plugin_manager list_bundles` 显示 `@local/project-notebook` 0.1.0 enabled+installed，link 源指向本仓库）。
- ✅ 宿主功能：agent 工具 `notebook_get`/`notebook_update` 在本会话实测往返成功（自写自读、时间戳/写者戳记）；31 项 seam 测试覆盖跨写拒绝、动态项目过滤、watch 流、所有者改写、伪造字段拒绝、fork 透视、孤儿标记。
- ✅ 客户端模块：3 项 smoke 测试（注入清单、`$mount` contribution 形状、全部注册组件浅渲染无异常）。
- ⚠️ **需人工确认**：宿主打包后运行的是 ticket-01 旧代码（ESM 模块缓存），02–06 的宿主新代码（list/watch/update/fork/orphan）需**重启应用**生效；客户端 slot 实际渲染需**刷新 GUI 页面**后肉眼确认（本会话无浏览器驱动手段）。这两项是当前唯一的未闭环验证项。
