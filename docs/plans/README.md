# 组件规划文档（`docs/plans/`）

本目录存放 `@jeryfan/kumi` 各高阶组件的**完整设计方案与多期实施蓝图**。

## 与 `docs/architecture/` 的分工

| 目录                 | 定位                                                     | 约束                                                                                                            |
| :------------------- | :------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- |
| `docs/architecture/` | 仓库长期架构事实源（分层 DAG、技术栈、样式与发包契约）   | 只记录**已落地**的不变量与契约，不写未实现功能清单                                                              |
| `docs/plans/`        | 单组件 RFC 与分期实施蓝图（`docs/plans/<component>.md`） | 开发前先把所有分期、API 契约、交互不变量与验收标准定清；跨组件架构变更在实现落地时再同步进 `docs/architecture/` |

## 状态流转

- **`Planned`**：设计已完成，尚未开始编码。
- **`In Progress`**：正在按分期实施（每完成一期勾选对应验收项）。
- **`Shipped`**：全期已落地并通过门禁，保留作为设计决策记录。

## 当前范围约定

当前已覆盖全部四大领域（`shell` 工作台壳与元素点选器、`viewers` 全格式预览/视觉标注/结构化与日志浏览、`editors` 自由画布 `Canvas` / 独立工作流 `Workflow` / 代码与文档编辑器、`ai` 智能体对话与执行流）；按产品取舍**明确不纳入**通用基础原子组件、`DiffViewer`、`Terminal` 及已收敛移除的 `DataGrid` / `KanbanBoard` / `FilterBar`。

## 共享基础设施前置项（已随组件体系沉淀落地）

以下公共薄层与层级变量已全部落地并完成隔离验证：

1. **`src/adapters/` 共享内部部件**（`L1`，全仓唯一允许 `import @base-ui/*`）：
   - `Portal.tsx`：薄封装 `createPortal`，统一处理 SSR 守卫（`typeof document !== 'undefined'`）、`!unstyled` 时附带 `data-kumi-scope=""`，并**严格区分三类容器输入**：① `null`（明确挂 `document.body`）；② 具体 `Element` / `ShadowRoot`；③ `RefObject<HTMLElement | null>`（如 `KumiProvider` 的 `internalPortalHostRef`——当首帧 `.current` 为 `null` 时**绝不在首帧回退到 `document.body`**，而是等待 `useLayoutEffect` 读取已提交的 ref 后再挂载，防止首帧弹层逃逸局部暗色/主题作用域；仅在 `useLayoutEffect` 后仍为 `null` 时兜底 `document.body`）（供 `DockOverlay`、`dragGhost`、`ElementPicker` 与自定义浮层共用）。
   - `Popover.tsx`：封装 `@base-ui/react/popover`（经 `resolveAdapterPortalTarget` 闭环作用域与 `positionMethod="fixed"`，供组件浮层面板、画布节点添加器、图片批注弹层与辅助弹层共用）。
   - `menuTypes.ts`：定义 `L1` 私有结构兼容菜单类型 `AdapterMenuItem`（零 `L2` 依赖，严格满足 `B2-layer-dag` 与 `B2-l0-client-runtime`）。
   - `MenuItems.tsx`、`DropdownMenu.tsx`：封装 `@base-ui/react/menu`（支持 `modal={false}` 与外部 `anchor` 定位，供 `TabGroup`、`PanelGroup`、`FileViewer` 与 `Workflow` 等工具栏/上下文操作菜单共用）。
   - `ContextMenu.tsx`：封装 `@base-ui/react/context-menu`（供 `TabGroup`、`PanelGroup`、`Content`、`TreeView` 与 `Workflow` 等按需开启右键菜单，支持关闭以保留 Web 原生右键）。
   - `ModalOverlay.tsx`：封装 `@base-ui/react/dialog`，自带 `Dialog.Portal`、焦点捕获、`Escape` 关闭、ARIA 透传与 `eventDetails.cancel()` 拦截控制（供 `FileViewer` `LightboxOverlay`、`CommandPalette` 等模态覆盖层使用，无需再叠套 `Portal.tsx`）。
2. **`shell` 域多端统一菜单模型与零 `.d.ts` 泄漏**：`TabGroup` 与 `PanelGroup` 各自导出语义名且结构完全一致的公开菜单类型（`TabMenuItem` / `PanelMenuItem`，支持 `item` / `separator` / `submenu` 与 `before | after | replace`），凭借 TypeScript 结构类型直接兼容 `L1` 私有 `AdapterMenuItem`（无需额外 `src/components/shell-menu/` 伪目录、零跨组件耦合、公开 `.d.ts` 零引用 `../adapters/*`，完全通过 `verify-pack.mjs` 的 `auditDtsFile`）。多端可达性闭环：`PanelGroup` 在 `PanelHeader` 通过可见 `⋯` 按钮（`DropdownMenu`）与可选右键（`ContextMenu`）共享同一份菜单；`TabGroup` 在不向窄标签硬塞 `⋯` 的前提下，除标签右键与聚焦 `Shift+F10` 外，在栏尾提供 `actionsButton?: 'auto' | 'always' | 'never'`（默认 `'auto'`，触屏 `pointer: coarse` 或 `contextMenu={false}` 时自动显示单个栏尾 `⋯` 按钮操作当前激活标签），彻底保障 Web、触屏、纯键盘（含 macOS）与桌面端全可达；且内容体（`TabViewport` / `panelBody`）**严禁**拦截原生 `contextmenu`。
3. **层级 Token 对齐**：已在 `src/tokens.css` 与 `src/themes/tokens.ts` 补齐 `--kumi-z-modal: 40`，确保稳定层序 `panel (20) < modal (40) < popover (50) < tooltip (70)`（保证灯箱、命令面板或最大化面板内的按钮 Tooltip 不被遮罩盖住）。

## 当前组件索引（27 个注册目录）

| 组件                | 子路径                                                                                                                                | 领域      | 状态      | 规划文档                                                        |
| :------------------ | :------------------------------------------------------------------------------------------------------------------------------------ | :-------- | :-------- | :-------------------------------------------------------------- |
| `TabGroup`          | `@jeryfan/kumi/tab-group`（及 `./tab-group/dnd`）                                                                                     | `shell`   | `Shipped` | [`tab-group.md`](tab-group.md)                                  |
| `PanelGroup`        | `@jeryfan/kumi/panel-group`                                                                                                           | `shell`   | `Shipped` | [`panel-group.md`](panel-group.md)                              |
| `Workbench`         | `@jeryfan/kumi/workbench`（`TabbedWorkbench` / `SidebarWorkbench`）                                                                   | `shell`   | `Shipped` | 见 [`layering-and-api.md`](../architecture/layering-and-api.md) |
| `Content`           | `@jeryfan/kumi/content`                                                                                                               | `shell`   | `Shipped` | 见 [`layering-and-api.md`](../architecture/layering-and-api.md) |
| `TreeView`          | `@jeryfan/kumi/tree-view`（含 `TreePathBar`）                                                                                         | `shell`   | `Shipped` | [`tree-view.md`](tree-view.md)                                  |
| `CommandPalette`    | `@jeryfan/kumi/command-palette`                                                                                                       | `shell`   | `Shipped` | [`command-palette.md`](command-palette.md)                      |
| `ChatThread`        | `@jeryfan/kumi/chat-thread`                                                                                                           | `shell`   | `Shipped` | 见 [`layering-and-api.md`](../architecture/layering-and-api.md) |
| `ElementPicker`     | `@jeryfan/kumi/element-picker`                                                                                                        | `shell`   | `Shipped` | 见 [`layering-and-api.md`](../architecture/layering-and-api.md) |
| `FileViewer` 生态   | `@jeryfan/kumi/viewer`（及 `./viewer/sanitize` 与 `markdown`/`mermaid`/`notebook`/`pdf`/`docx`/`slides`/`spreadsheet`/`archive`）     | `viewers` | `Shipped` | [`viewer.md`](viewer.md)                                        |
| `LogViewer`         | `@jeryfan/kumi/log-viewer`                                                                                                            | `viewers` | `Shipped` | [`log-viewer.md`](log-viewer.md)                                |
| `JsonViewer`        | `@jeryfan/kumi/json-viewer`（含 `jsonViewerPlugin()` 接入 `FileViewer`）                                                              | `viewers` | `Shipped` | [`json-viewer.md`](json-viewer.md)                              |
| `TraceViewer`       | `@jeryfan/kumi/trace-viewer`                                                                                                          | `viewers` | `Shipped` | [`trace-viewer.md`](trace-viewer.md)                            |
| `ImageAnnotator`    | `@jeryfan/kumi/image-annotator`                                                                                                       | `viewers` | `Shipped` | 见 [`layering-and-api.md`](../architecture/layering-and-api.md) |
| `Canvas`            | `@jeryfan/kumi/canvas`（自由无限空间画布）                                                                                            | `editors` | `Shipped` | 见 [`layering-and-api.md`](../architecture/layering-and-api.md) |
| `Workflow`          | `@jeryfan/kumi/workflow`（独立工作流编排套件）                                                                                        | `editors` | `Shipped` | [`canvas.md`](canvas.md)                                        |
| `CodeEditor`        | `@jeryfan/kumi/code-editor`                                                                                                           | `editors` | `Shipped` | 见 [`layering-and-api.md`](../architecture/layering-and-api.md) |
| `MarkdownEditor`    | `@jeryfan/kumi/markdown-editor`                                                                                                       | `editors` | `Shipped` | 见 [`layering-and-api.md`](../architecture/layering-and-api.md) |
| `PropertyInspector` | `@jeryfan/kumi/inspector`                                                                                                             | `editors` | `Shipped` | [`inspector.md`](inspector.md)                                  |
| `AI Suite`          | `@jeryfan/kumi/ai`（`AgentThread` / `MessageBubble` / `AgentProcessTimeline` / `PromptComposer` / `ReasoningBlock` / `ToolCallCard`） | `ai`      | `Shipped` | [`ai.md`](ai.md)                                                |
