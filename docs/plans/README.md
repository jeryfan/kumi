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

当前阶段聚焦**工作台壳与通用文件预览**能力；**暂不规划** `diff` 对比视图、交互式终端 / 实时日志流、AI 会话 / Agent 任务流。

## 共享基础设施前置项（按需沉淀，不提前空建）

随着首批 `L2` 组件落地，以下公共薄层由首个需要它的组件顺手沉淀，供后续组件复用（严禁提前空建未使用的壳）：

1. **`src/adapters/` 共享内部部件**（`L1`，全仓唯一允许 `import @base-ui/*`）：
   - `Portal.tsx`：薄封装 `createPortal`，统一处理 `RefObject` 解包、SSR 守卫（`typeof document !== 'undefined'`）、`null → document.body` 兜底，以及 `!unstyled` 时附带 `data-kumi-scope=""`（供 `LightboxOverlay`、`DockOverlay`、`dragGhost` 共用）。
   - `DropdownMenu.tsx`：封装 `@base-ui/react/menu`（供 `TabGroup` 溢出、`PanelGroup` 标题栏溢出、`FileViewer` 工具栏溢出共用）。
   - `ContextMenu.tsx`：封装 `@base-ui/react/context-menu`（供 `TabGroup` Phase 2 与 `PanelGroup` Phase 4 共用）。
   - `ModalOverlay.tsx`：封装 `@base-ui/react/dialog`，提供焦点捕获与 `Escape` 关闭（供 `FileViewer` `LightboxOverlay` 使用）。
2. **`shell` 域共享菜单项契约**：`TabGroup` 与 `PanelGroup` 共用同一份声明式菜单项类型（普通项 / 图标 / 快捷键文字 / 禁用态 / 危险态 / 分割线 / 放置位置 `before | after | replace`），避免同域内漂移出两套不兼容的菜单定义。该公共类型必须定义在 `L2` `shell` 共享类型文件中（严禁直接从私有 `src/adapters/ContextMenu.tsx` 导出，否则会触发 `verify-pack.mjs` 的 `auditDtsFile` 公开 `.d.ts` 禁止引用 `../adapters/*` 门禁）。
3. **层级 Token 对齐**：当 `LightboxOverlay` 或 `PanelGroup` Solo 最大化落地时，同步在 `src/tokens.css` 与 `src/themes/tokens.ts` 补齐 `--kumi-z-modal: 40`，确保稳定层序 `panel (20) < modal (40) < popover (50) < tooltip (70)`（保证灯箱或最大化面板内的按钮 Tooltip 不被遮罩盖住）。

## 当前规划索引

| 组件         | 子路径                                                                                                | 领域      | 分期 | 状态      | 规划文档                           |
| :----------- | :---------------------------------------------------------------------------------------------------- | :-------- | :--: | :-------- | :--------------------------------- |
| `TabGroup`   | `@jeryfan/kumi/tab-group`（及 `./tab-group/dnd`）                                                     | `shell`   | 3 期 | `Planned` | [`tab-group.md`](tab-group.md)     |
| `PanelGroup` | `@jeryfan/kumi/panel-group`                                                                           | `shell`   | 4 期 | `Planned` | [`panel-group.md`](panel-group.md) |
| `FileViewer` | `@jeryfan/kumi/viewer`（及 `./viewer/sanitize`、`./markdown`、`./mermaid`、`./pdf`、`./docx` 等插件） | `viewers` | 4 期 | `Planned` | [`viewer.md`](viewer.md)           |
