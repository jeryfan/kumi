# `CommandPalette` 多级模糊检索命令面板规划

- **组件名**：`CommandPalette`
- **公开子路径**：
  - `@jeryfan/kumi/command-palette`（主入口，零 optional peer）
  - `@jeryfan/kumi/command-palette.css`（同时聚合进 `@jeryfan/kumi/styles.css`）
- **归属领域**：`shell`（在 `scripts/check-boundaries.mjs` 登记 `COMPONENT_DOMAINS.set('command-palette', 'shell')`）
- **状态**：`Shipped`
- **遵循约束**：[`AGENTS.md`](../../AGENTS.md)、[`docs/architecture/layering-and-api.md`](../architecture/layering-and-api.md)、[`docs/architecture/styling-and-theming.md`](../architecture/styling-and-theming.md)

---

## 1. 定位与核心价值

`CommandPalette` 是面向桌面工作台、IDE 与 SaaS 产品的 Raycast / Linear 级多级命令面板与快速跳转器（零外部可选依赖）：

- **自研子序列模糊匹配与排序**：内置词首/驼峰/连续字符加权模糊评分引擎（`scoreFuzzyMatch`），支持跨标题、副标题、关键词与分组检索，并输出精确命中区间以声明式 `<mark>` 高亮。
- **多级命令栈与面包屑导航**：命令项可声明嵌套 `children` 子页面；选中后推入页面栈并展示面包屑，`Backspace`（空查询时）或 `Escape` 逐层回退，根页 `Escape` 关闭弹窗。
- **双形态渲染**：默认 `mode="modal"` 经由私有 `ModalOverlayAdapter` 闭环 Portal 作用域、焦点捕获与顶部黄金视区定位；`mode="inline"` 可直接嵌入侧栏或启动器容器。
- **WAI-ARIA 1.2 Combobox + Listbox**：完整实现 `role="combobox"`、`aria-activedescendant`、`aria-controls`、`role="listbox"`、`role="option"`、防静止鼠标劫持的键盘漫游、可选右侧实时预览分栏（`renderPreview`）、最近使用分组（`recentIds`）与异步加载进度条（`loading`）。
- **无头与设计一致性**：完整支持 `unstyled`、`classNames?: Partial<Record<CommandPaletteSlot, string>>`、`labels` 英文默认文案覆写、RTL 逻辑属性与全套浅色/暗色 Tender Silk 主题。
