# `TreeView` 高性能虚拟化树形导航组件规划

- **组件名**：`TreeView`
- **公开子路径**：
  - `@jeryfan/kumi/tree-view`（主入口，零 optional peer）
  - `@jeryfan/kumi/tree-view.css`（同时聚合进 `@jeryfan/kumi/styles.css`）
- **归属领域**：`shell`（在 `scripts/check-boundaries.mjs` 登记 `COMPONENT_DOMAINS.set('tree-view', 'shell')`）
- **状态**：`Shipped`
- **遵循约束**：[`AGENTS.md`](../../AGENTS.md)、[`docs/architecture/layering-and-api.md`](../architecture/layering-and-api.md)、[`docs/architecture/styling-and-theming.md`](../architecture/styling-and-theming.md)

---

## 1. 定位与核心价值

`TreeView` 是面向 IDE 文件资源管理器、设计工具图层面板（Figma / Coze）、知识库大纲与资产层级导航的高阶 WAI-ARIA 树形组件（零外部可选依赖）：

- **WAI-ARIA 1.2 完整键盘模型**：`role="tree"` / `role="treeitem"`、`aria-level` / `aria-setsize` / `aria-posinset` / `aria-expanded` / `aria-selected`；支持 `ArrowUp`/`ArrowDown` 漫游、`ArrowRight`（展开或进入首个子节点）、`ArrowLeft`（折叠或跳转父节点，RTL 自动镜像）、`Home`/`End`、`*` 展开同级所有分支、500ms 键入首字母 Typeahead、`Space` 选择与 `F2` 行内重命名。
- **高性能平铺虚拟化**：将可见树节点线性展平并按视窗切片渲染，支持万级节点 60fps 滚动且自带缩容钳位防白屏。
- **保留祖先路径的即时过滤**：内置可选搜索栏（`searchable`），过滤时自动保留命中节点的完整祖先链并临时展开，以声明式 `<mark>` 高亮命中子串，清空搜索后无损还原用户的原始展开状态。
- **工程级交互细节**：缩进参考线（`indentGuides`）带当前分支高亮、异步懒加载子节点（`onLoadChildren` 并发去重 + 加载旋转态）、行内重命名（IME `isComposing` 守卫 + 单次提交防重复）、单选/多选 + `Shift+Click` 区间连选、悬停尾部快捷操作插槽（`renderActions`）与右键菜单（`ContextMenuAdapter`）。
- **无头与设计一致性**：完整支持 `unstyled`、`classNames?: Partial<Record<TreeViewSlot, string>>`、`labels` 英文默认文案覆写、`<KumiProvider>` 密度实时联动、RTL 逻辑属性与全套浅色/暗色 Tender Silk 主题。
