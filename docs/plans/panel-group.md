# `PanelGroup` 弹性多面板与任意分屏布局系统规划

- **组件名**：`PanelGroup`（及声明式子件 `Panel`、`PanelHandle`）
- **公开子路径**：
  - `@jeryfan/kumi/panel-group`（全 4 期零 optional peer，涵盖声明式多栏、N 叉递归分屏、`finder-ui` 弹性平铺、五区罗盘停靠与布局持久化）
  - `@jeryfan/kumi/panel-group.css`（同时聚合进 `@jeryfan/kumi/styles.css`）
- **归属领域**：`shell`（实现时在 `scripts/check-boundaries.mjs` 的 `COMPONENT_DOMAINS` 登记 `['panel-group', 'shell']`）
- **状态**：`Shipped`
- **遵循约束**：[`AGENTS.md`](../../AGENTS.md)、[`docs/architecture/tech-stack.md`](../architecture/tech-stack.md)、[`docs/architecture/layering-and-api.md`](../architecture/layering-and-api.md)、[`docs/architecture/styling-and-theming.md`](../architecture/styling-and-theming.md)

---

## 1. 定位、从 `finder-ui` 提炼的核心模式与 5 大场景

### 1.1 从 `jeryfan/finder-ui` 提炼的三大标志性体验

对 `jeryfan/finder-ui`（`finder-inner.tsx`、`split-mode.tsx`、`grouped-mode.tsx`、`constants.ts`、`preview-slice.ts`）的分析提炼出三项极有辨识度、但在主流 IDE 分屏库中反而缺失的体验范式：

1. **「表面上是主页面」（Zero-Chrome 单页幻觉）**：未打开伴生面板时，主页面 100% 占满容器且不渲染任何标题栏、分割线或空分栏壳——用户第一眼看到的是干净的单页应用，而非沉重的 IDE 骨架。
2. **渐进式弹性主从分裂 + 圆角 Bento 卡片观感**：一旦打开 1 / 2 / 3+ 个副视图，主页面平滑退让收缩（`finder-ui` 原先硬编码了 `515px / 466px / 392px` 与 `position: absolute`），右侧副区按 `1 → 1×2 → 2×2 → 2×3` 自动平铺为带间距的圆角卡片，且支持「先以 `loading` 态分裂占位、数据返回后再就地填充」。在 `@jeryfan/kumi` 中，这一模式**去硬编码升级**为响应式百分比/像素规则，且允许用户随时拖拽分割条覆盖主从比例或对任意格继续细分。
3. **`Split ↔ Grouped` 一键无损转换**：在任意分屏卡片点击归组按钮，所有副分屏瞬间折叠进一个带标签页的聚合面板；点击取消归组，又一键炸回多格平铺网格。

### 1.2 统一模型覆盖的 5 大通用场景

`PanelGroup` 用同一套 **N 叉布局树 + 策略引擎 + 双视觉变体**覆盖从极简主页面到重型工作台的全部需求：

| 场景                                              | 典型配置                                                        | 核心体验与能力                                                                                                                                                |
| :------------------------------------------------ | :-------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A. 表面主页面 + 按需任意分裂**                  | `controller` + `headerMode="auto"` + `variant="cards"`          | 初始单面板零标题栏 100% 铺满；随时向 `left` / `right` / `top` / `bottom` 任意方向分裂新面板；关闭全部副面板后自动回归 100% 单页零壳                           |
| **B. `finder-ui` 式主从弹性平铺 + Split↔Grouped** | `primary` 配置 + `tileStrategy="auto-grid"` + `variant="cards"` | 锚定主面按副面板数量自动退让（支持手拖接管），副区按 `auto-grid` / `columns` / `rows` / `dwindle` 自动排布，一键在多格分屏与单面板归组标签间切换              |
| **C. 四分五裂自由递归嵌套分屏**                   | `controller` + `variant="hairline"` / `"cards"`                 | 任意面板支持水平/垂直无限嵌套分割（2×2、T 形、L 形、多列驾驶舱）、单面板独享最大化（Solo Maximize）、一键均分（Equalize）、交换面板（Swap）、空间方向键盘聚焦 |
| **D. 经典工作台可折叠多栏**                       | 声明式 `<PanelGroup>` + `<Panel>` + `<PanelHandle />`           | 左导航 + 主内容 + 右检查器 + 底部面板等固定拓扑；支持 `%`/`px` 显式单位约束、拖过阈值磁吸折叠、双击分割条复位、窄屏自动折回                                   |
| **E. 五区罗盘拖拽停靠与拖出**                     | 启用 `draggable` + `onTearOut` / `onExternalDrop`               | 拖拽面板标题栏悬停目标面板呈现五区罗盘（上/下/左/右分裂、中央合并归组）及整组外缘通栏停靠；支持拖出为独立窗口或接管外部拖入                                   |

### 1.3 与 `TabGroup` 的职责边界

- [`TabGroup`](tab-group.md) 专职管理「一组动态标签」，不内建分屏引擎；
- `PanelGroup` 专职管理「任意深度空间编排与多面板拓扑」；
- 两者同属 `shell` 域、命名完全对称（`TabGroup` / `PanelGroup`）且**互不静态强耦合**：宿主既可以单独使用 `PanelGroup`（内置轻量化归组标题条），也可以将 `headerMode="never"` 交给面板内嵌的 `<TabGroup>`。

---

## 2. 架构边界、目录规划与零新增依赖策略

严格遵守 `@jeryfan/kumi` 的 `L0 (utils / themes) → L1 (adapters / provider) → L2 (components/panel-group)` 单向 DAG：

### 2.1 隔离约束、共享前置项与零依赖决策

1. **第三方原语严禁越界**：`src/components/panel-group/` 严禁直接 `import @base-ui/*`；所有弹层与基础交互统一复用 `src/adapters/`：
   - 已有：`Tooltip.tsx`、`IconButton.tsx`、`PortalContext.tsx`；
   - 按需沉淀（见 [`docs/plans/README.md`](README.md)）：`DropdownMenu.tsx`（Phase 1 标题栏 `⋯` 菜单）、`ContextMenu.tsx`（Phase 2 标题栏可选右键触发，与 `⋯` 按钮及 `TabGroup` 共享同一份菜单项模型）、`Portal.tsx`（Phase 3 `DockOverlay` / `dragGhost`），以及 `--kumi-z-modal: 40`（Phase 2 Solo 最大化时同步进 `tokens.css` / `tokens.ts`）。
2. **全 4 期零新增运行时依赖、零 optional peer**：拖拽缩放分割条与 Phase 3 的五区罗盘停靠均基于**原生 Pointer Events + 几何矩形命中判定**实现，无 `@dnd-kit` 或第三方布局引擎依赖，同时对外暴露 `hitTestDropZone` 以便与 `TabGroup` 拖出或 OS 文件拖入协作。

### 2.2 组件目录全貌（4 期统一结构）

> 命名统一纪律：外部 API、方法、槽位与文件名一律统一为 **`Panel`**（分屏容器格）与 **`Item`**（面板内可归组的内容项）；`PanelLeafNode` / `PanelBranchNode` 仅用于内部 N 叉树节点判别联合，杜绝 `Panel` / `Pane` / `Leaf` 混用。

```text
src/components/panel-group/
├── index.ts                 # 显式具名导出（PanelGroup/Panel/PanelHandle/createPanelController/createPanelRegistry，零 export *）
├── types.ts                 # 全 4 期稳定类型、N 叉树节点、显式单位约束、Primary 配置、Slots、Labels
├── tree.ts                  # 纯不可变树代数核：normalize/prune/flatten/split/close/group/ungroup/swap/equalize/serialize/deserialize
├── tiling.ts                # Phase 2：Primary + Auto-Tile 布局生成器（auto-grid/columns/rows/dwindle）与主面退让规则
├── constraints.ts           # %/px 约束实时换算、拖拽夹紧、磁吸折叠与容器缩窄收敛算法
├── controller.ts            # createPanelController（SSR-safe 存储、undo/redo 栈、空间焦点、hitTestDropZone）
├── registry.ts              # createPanelRegistry（可选强类型面板内容注册表）
├── PanelPortalPool.tsx      # Phase 2：扁平键控 Portal 投影池（分裂/重排/归组/最大化默认零卸载保活）
├── PanelHandle.tsx          # Pointer Capture 分割条、role="separator"、键盘缩放、RTL、双击复位
├── PanelHeader.tsx          # 自适应标题栏、状态微指示、内置轻量归组页签、分裂/归组/最大化/关闭操作与右键菜单
├── BranchView.tsx           # 递归 N 叉分支容器与分割条编排
├── Panel.tsx                # 面板容器（头部、内容宿主/Portal 挂载点、显式 loadingOverlay、折叠导轨、焦点环；同时承担声明式 <Panel>）
├── DockOverlay.tsx          # Phase 3：五区罗盘（上/下/左/右/中）与整组外缘通栏停靠覆层
├── usePanelDrag.ts          # Phase 3：原生 Pointer Events 面板标题栏拖拽状态机
├── PanelGroup.tsx           # 统一入口：声明式 <PanelGroup>（组合 <Panel>/<PanelHandle>）+ Controller 驱动模式
├── panel-group.css          # @layer components.kumi（cards/hairline 双变体、零 !important、全量 --kumi-*）
├── tree.test.ts
├── controller.test.ts
└── PanelGroup.test.tsx
```

### 2.3 清单与门禁同步项

- `package.json#exports`：新增 `"./panel-group"` 与 `"./panel-group.css"`；`vite.config.ts` 与 `verify-pack.mjs` 自动从 `exports` 派生。
- `src/styles.css`：追加 `@import './components/panel-group/panel-group.css';`。
- `scripts/check-boundaries.mjs`：在 `COMPONENT_DOMAINS` 登记 `['panel-group', 'shell']`。

---

## 3. 双视觉变体、自适应标题栏与样式契约

### 3.1 双视觉变体（`variant`）与标题栏模式（`headerMode`）

- **`variant?: 'cards' | 'hairline'`**（默认 `'cards'`）：
  - **`cards`**（`finder-ui` / macOS Bento 观感）：每个面板表现为独立圆角卡片（`--kumi-radius-lg`、`--kumi-surface`、`--kumi-border`），浮于 `--kumi-bg` 画布之上，面板之间保留柔和间距（默认 `8px`，可经 CSS 变量覆盖）；分割条隐身于间距中，仅在悬停或拖拽时浮现 `--kumi-accent` 指示胶囊。
  - **`hairline`**（经典 IDE / 终端驾驶舱观感）：面板无缝贴边排布，仅以 `1px` `--kumi-border` 细线分隔，叠加 `8px` 透明拖拽热区。
- **`headerMode?: 'auto' | 'always' | 'never'`**（默认 `'auto'`）：
  - **`auto`**：当布局仅剩 **1 个面板且该面板只有 1 个内容项**时自动隐藏面板标题栏，呈现 100% 纯净主页面；一旦分裂出 ≥ 2 个面板，或单面板内归组了 ≥ 2 个内容项，平滑显现标题栏与控制动作。
  - **`always`**：始终显示面板标题栏。
  - **`never`**：完全不渲染内置标题栏（适用于每个面板内嵌 `<TabGroup>` 或自定义顶栏的场景）。

### 3.2 10 个结构性槽位与样式规则

```ts
export type PanelGroupSlot =
  | 'root'
  | 'branch'
  | 'panel'
  | 'panelHeader'
  | 'panelStatus'
  | 'panelBody'
  | 'panelLoading'
  | 'handle'
  | 'dockOverlay'
  | 'empty'

export type PanelGroupClassNames = Partial<Record<PanelGroupSlot, string>>
```

- 保持公开 `classNames` 精炼（10 个结构区），内部细粒度子元素（归组页签栏、动作按钮区、分割条指示胶囊、罗盘五区、折叠导轨、拖拽幽灵等）统一挂稳定 `data-slot="..."` 属性。
- 全部样式置于 `@layer components.kumi`，零 `!important`，全量消费 `--kumi-*` 变量；显式写 `.kumi-panel-slot[hidden], .kumi-panel-parking-host[hidden] { display: none; }` 防止无 Preflight 宿主覆写 `[hidden]`。
- 状态属性统一使用存在型/语义 `data-*` 属性：`data-resizing=""`、`data-active=""`、`data-collapsed=""`、`data-status="idle | loading | running | error"`。
- 触屏拖拽保障：`PanelHandle` 与可拖拽 `PanelHeader` 必须设置 `touch-action: none`（防止触屏拖动被页面滚动抢占触发 `pointercancel`），并在 `@media (pointer: coarse)` 下适度放大分割条热区。
- `<PanelGroup>` 根节点在 `!unstyled` 时输出 `data-kumi-scope=""`；拖拽分割条期间在根节点标记 `data-resizing=""`：**立即关闭尺寸过渡动画**（`transition: none`），并对面板内容区施加 `pointer-events: none; user-select: none;` 防止内嵌 `<iframe>` / `<canvas>` 吞掉指针事件；严格遵守 `prefers-reduced-motion: reduce`。

---

## 4. 统一 N 叉树模型、Loading 契约与双模式 TypeScript API

### 4.1 树节点、显式单位约束、Primary 配置与文案

```ts
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type PanelOrientation = 'horizontal' | 'vertical'
export type PanelSplitEdge = 'left' | 'right' | 'top' | 'bottom'
export type PanelFocusDirection = 'left' | 'right' | 'up' | 'down'
export type PanelDropZone = PanelSplitEdge | 'center'
export type PanelVariant = 'cards' | 'hairline'
export type PanelHeaderMode = 'auto' | 'always' | 'never'
export type PanelTileStrategy = 'auto-grid' | 'columns' | 'rows' | 'dwindle'
export type PanelLayoutMode = 'split' | 'grouped'
export type PanelItemStatus = 'idle' | 'loading' | 'running' | 'error'
/** 强制显式单位（百分比或像素），彻底规避裸 number 究竟是 px 还是 % 的误用 */
export type PanelSize = `${number}%` | `${number}px`

export interface PanelPointerPayload {
  readonly clientX: number
  readonly clientY: number
  readonly nativeEvent: globalThis.PointerEvent
}

export interface PanelConstraints {
  readonly minSize?: PanelSize
  readonly maxSize?: PanelSize
  readonly defaultSize?: PanelSize
  readonly collapsible?: boolean
  readonly collapsedSize?: PanelSize
  readonly collapseThreshold?: PanelSize
}

export interface PanelItem<TParams = undefined> {
  readonly id: string
  readonly title: string
  readonly type?: string
  readonly icon?: ReactNode
  readonly closable?: boolean
  readonly status?: PanelItemStatus
  /** 显式启用壳层内容区加载遮罩（默认 false，不与内嵌 FileViewer 产生双层 Loading） */
  readonly loadingOverlay?: boolean
  readonly params?: TParams
}

export interface PanelLeafNode {
  readonly type: 'leaf'
  readonly id: string
  readonly items: readonly PanelItem<unknown>[]
  readonly activeItemId: string | null
  readonly role?: 'primary' | 'secondary'
  readonly constraints?: PanelConstraints
  readonly collapsed?: boolean
}

export interface PanelBranchNode {
  readonly type: 'branch'
  readonly id: string
  readonly orientation: PanelOrientation
  readonly children: readonly PanelNode[]
  /** 归一化百分比数组，长度与 children 严格一致，总和为 100 */
  readonly sizes: readonly number[]
}

export type PanelNode = PanelBranchNode | PanelLeafNode

export interface PanelPrimaryConfig {
  /** 锚定主页面面板 ID（默认不可关闭，无副面板时占 100%） */
  readonly panelId: string
  readonly side?: PanelSplitEdge
  /** 按副面板项数量与容器主轴像素动态计算主面目标尺寸；用户手拖后自动让权，直至调用 resetSizes */
  readonly sizeRules?: (secondaryCount: number, containerPx: number) => PanelSize
  readonly tileStrategy?: PanelTileStrategy
  readonly defaultLayoutMode?: PanelLayoutMode
  /** 容器宽度低于该像素阈值时自动将多格分屏降级为 grouped 标签模式 */
  readonly compactBreakpoint?: number
}

export interface PanelControllerSnapshot {
  readonly root: PanelNode | null
  readonly activePanelId: string | null
  readonly maximizedPanelId: string | null
  /** 仅在启用 primary 自动平铺配置时出现 */
  readonly layoutMode?: PanelLayoutMode
  readonly canUndo: boolean
  readonly canRedo: boolean
}

export interface PanelDropTarget {
  readonly scope: 'panel' | 'group'
  readonly targetPanelId: string | null
  readonly zone: PanelDropZone
  readonly previewRect: DOMRectReadOnly
}

export interface PanelGroupLabels {
  readonly resizeHandle: string
  readonly splitRight: string
  readonly splitDown: string
  readonly splitLeft: string
  readonly splitUp: string
  readonly groupPanels: string
  readonly ungroupPanels: string
  readonly maximizePanel: string
  readonly unmaximizePanel: string
  readonly collapsePanel: string
  readonly expandPanel: string
  readonly equalizeSizes: string
  readonly closePanel: (title: string) => string
  readonly moreActions: string
  readonly loading: string
  readonly running: string
  readonly error: string
}
```

### 4.2 状态与 Loading 分层设计（与 `TabGroup` 完全对称）

- **Layer 1 — 面板标题栏与归组小标签微指示（壳层必管）**：
  - `PanelItem.status` 支持与 `TabGroup` 完全对称的 `'idle' | 'loading' | 'running' | 'error'`，由按全局唯一 `itemId` 寻址的 `controller.setItemStatus(itemId, status)` 或 `render` 回调中的 `actions.setStatus(status)` 实时更新（例如复刻 `finder-ui` 先以 `status: 'loading'` 立即分裂占位，再填充内容，且在 `Split ↔ Grouped` 迁移期间绝不因陈旧 `panelId` 落空）；
  - `'loading'` 时在标题栏/归组小标签 `panelStatus` 槽位展示旋转指示器并给对应面板内容体置 `aria-busy="true"`；`'running'` 展示温和脉冲点（内容体保持可交互、不置 `aria-busy`、不触发遮罩）；`'error'` 展示 `--kumi-danger` 状态点（错误 UI 与重试留给内部页面或 `FileViewer`）；
  - 可通过 `renderStatusIndicator` 覆写微指示；
  - **边界说明**：当 `headerMode="auto"`（仅单面板）或 `headerMode="never"` 隐藏了标题栏时，默认 `loadingOverlay: false` 下头部无可见微指示，宿主可由内容页自身渲染加载态，或显式开启 `loadingOverlay: true`。
- **Layer 2 — 面板内容区加载遮罩（显式按需托管，默认关闭）**：
  - `loadingOverlay?: boolean`（容器默认 `false`，单项 `item.loadingOverlay` 可独立覆写）+ `renderLoading`（仅在 `loadingOverlay === true` 且 `status === 'loading'` 时自定义遮罩内容，**无隐式自动升级**，**不卸载真实内容**）；
  - 开启遮罩时，真实内容置于同级 `<div inert={isOverlayLoading}>` 保持挂载并阻断键盘 `Tab` 穿透，遮罩兄弟层配合常驻 `role="status"` + `aria-live="polite"` 区域与 `aria-busy="true"` 保障读屏可靠播报；纯 CSS 基线 `opacity: 1` + `animation-fill-mode: backwards` 渐入（`prefers-reduced-motion: reduce` 下同时置 `animation-duration: 0.01ms; animation-delay: 0ms;`），零 JS 定时器。

### 4.3 模式 A：声明式组合（`<PanelGroup>` + `<Panel>` + `<PanelHandle />`）

适用于经典可折叠多栏与静态嵌套场景（支持 `<PanelGroup>` 任意嵌套）：

```tsx
import { PanelGroup, Panel, PanelHandle } from '@jeryfan/kumi/panel-group'

;<PanelGroup orientation="horizontal" variant="hairline">
  <Panel
    id="sidebar"
    defaultSize="240px"
    minSize="180px"
    maxSize="400px"
    collapsible
    collapsedSize="48px"
  >
    <Sidebar />
  </Panel>
  <PanelHandle />
  <Panel id="workspace" minSize="360px">
    <PanelGroup orientation="vertical" variant="hairline">
      <Panel id="main" minSize="30%">
        <MainContent />
      </Panel>
      <PanelHandle />
      <Panel id="drawer" defaultSize="28%" minSize="140px" collapsible>
        <InspectorDrawer />
      </Panel>
    </PanelGroup>
  </Panel>
</PanelGroup>
```

### 4.4 模式 B：Controller + 可选强类型 Registry 与判别联合 Props

`createPanelController(options)` 返回 `PanelController<TMap>`（实现协变 UI 句柄 `PanelControllerHandle`，严格满足 `strictFunctionTypes` 且零 `any`），提供 SSR-safe 外部存储与完备命令集：

- **打开、激活与分裂**：`open(input)`（单对象入参，遵循 `primary` 自动平铺策略或在活跃面板打开，支持整树 `item.id` 自动去重聚焦）、`split(panelId, edge, input)`、`activateItem(panelId, itemId)`（切换归组面板当前激活项）、`closeItem(itemId)`、`closePanel(panelId)`、`setItemStatus(itemId, status)`（按全局唯一 `itemId` 寻址，免疫 `Split ↔ Grouped` 迁移时的陈旧 `panelId`）；
- **归组与独享最大化**：`groupPanels(panelIds, targetPanelId?)`、`ungroupPanel(panelId, strategy?)`、`setLayoutMode('split' | 'grouped')`、`maximizePanel(panelId)`、`unmaximizePanel()`；
- **尺寸与折叠**：`resizeBranch(branchId, nextSizes)`、`collapsePanel(panelId)`、`expandPanel(panelId)`、`toggleCollapse(panelId)`、`equalize(branchId?)`、`resetSizes()`；
- **重排与拖拽协作**：`swapPanels(panelAId, panelBId)`、`moveItem(fromPanelId, itemId, targetPanelId, zone)`、`movePanel(fromPanelId, targetPanelId, zone)`、`hitTestDropZone(clientX, clientY)`；
- **焦点、撤销与持久化**：`focusPanel(panelId)`、`moveFocus(direction: PanelFocusDirection)`、`undo()`、`redo()`、`serialize()`、`deserialize(raw)`。

可选 `createPanelRegistry<TMap>()` 与 `createTabRegistry<TMap>()` 完全同构（仅传给 `createPanelController({ registry })` 作为单一事实源，不在 `<PanelGroup>` 重复传入 `registry`）：

```ts
export interface PanelInstance<TParams = unknown> extends Omit<PanelItem<TParams>, 'params'> {
  readonly type: string
  readonly params: TParams
}

export interface PanelItemActions<TParams> {
  close(): void
  setStatus(status: PanelItemStatus): void
  updateParams(updater: (prev: TParams) => TParams): void
}

export interface PanelOpenBase {
  readonly id: string
  /** 若 type 已在 registry 中注册，可省略并自动通过 registry 的 title 生成 */
  readonly title?: string
  readonly icon?: ReactNode
  readonly closable?: boolean
  readonly status?: PanelItemStatus
  readonly loadingOverlay?: boolean
}

export type PanelOpenInput<TMap extends object, K extends keyof TMap & string> = string extends K
  ? PanelOpenBase & { readonly type?: K; readonly params?: TMap[K] }
  : undefined extends TMap[K]
    ? PanelOpenBase & { readonly type: K; readonly params?: TMap[K] }
    : PanelOpenBase & { readonly type: K; readonly params: TMap[K] }

/** 供 <PanelGroup> 消费的非泛型 UI 句柄（不含逆变 open/split，严格通过 strictFunctionTypes） */
export interface PanelControllerHandle {
  getSnapshot(): PanelControllerSnapshot
  getServerSnapshot(): PanelControllerSnapshot
  subscribe(listener: () => void): () => void
  activateItem(panelId: string, itemId: string): void
  closeItem(itemId: string): void
  closePanel(panelId: string): void
  setItemStatus(itemId: string, status: PanelItemStatus): void
  resizeBranch(branchId: string, nextSizes: readonly number[]): void
  collapsePanel(panelId: string): void
  expandPanel(panelId: string): void
  toggleCollapse(panelId: string): void
  groupPanels(panelIds: readonly string[], targetPanelId?: string): void
  ungroupPanel(panelId: string, strategy?: PanelTileStrategy): void
  setLayoutMode(mode: PanelLayoutMode): void
  maximizePanel(panelId: string): void
  unmaximizePanel(): void
  swapPanels(panelAId: string, panelBId: string): void
  moveItem(fromPanelId: string, itemId: string, targetPanelId: string, zone: PanelDropZone): void
  movePanel(fromPanelId: string, targetPanelId: string, zone: PanelDropZone): void
  equalize(branchId?: string): void
  resetSizes(): void
  focusPanel(panelId: string): void
  moveFocus(direction: PanelFocusDirection): void
  hitTestDropZone(clientX: number, clientY: number): PanelDropTarget | null
  undo(): void
  redo(): void
  serialize(): string
  deserialize(raw: string): boolean
}

export interface PanelController<
  TMap extends object = Record<string, unknown>
> extends PanelControllerHandle {
  /** 统一单对象入参（与 TabController.open 对称；TMap 约束为 object 以兼容 interface） */
  open<K extends keyof TMap & string>(input: PanelOpenInput<TMap, K>): void
  split<K extends keyof TMap & string>(
    panelId: string,
    edge: PanelSplitEdge,
    input: PanelOpenInput<TMap, K>
  ): void
}

export interface PanelTypeDefinition<TMap extends object, K extends keyof TMap & string> {
  readonly title: string | ((params: TMap[K]) => string)
  readonly icon?: ReactNode | ((params: TMap[K]) => ReactNode)
  readonly closable?: boolean
  readonly loadingOverlay?: boolean
  readonly render: (ctx: {
    readonly panel: PanelLeafNode
    readonly item: PanelInstance<TMap[K]>
    readonly active: boolean
    readonly maximized: boolean
    readonly actions: PanelItemActions<TMap[K]>
    readonly controller: PanelController<TMap>
  }) => ReactNode
}

export interface PanelRegistry<TMap extends object = Record<string, unknown>> {
  /** type 作为第一实参：完美保留字面量 K 与强类型 TMap[K]，零部分泛型推断退化 */
  register<K extends keyof TMap & string>(
    type: K,
    definition: PanelTypeDefinition<TMap, K>
  ): PanelRegistry<TMap>
}

/** 公开类型，与私有 L1 src/adapters/menuTypes.ts 的 AdapterMenuItem 结构兼容，零 .d.ts 泄漏 */
export interface PanelMenuActionItem {
  readonly type?: 'item'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly shortcut?: string
  readonly disabled?: boolean
  readonly danger?: boolean
  readonly onSelect: () => void
}

export interface PanelMenuSeparator {
  readonly type: 'separator'
  readonly id: string
}

export interface PanelMenuSubmenuItem {
  readonly type: 'submenu'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
  readonly items: readonly PanelMenuItem[]
}

export type PanelMenuItem = PanelMenuActionItem | PanelMenuSeparator | PanelMenuSubmenuItem

export interface PanelMenuResult {
  readonly placement?: 'before' | 'after' | 'replace'
  readonly items: readonly PanelMenuItem[]
}
```

```ts
export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  readonly id: string
  readonly defaultSize?: PanelSize
  readonly minSize?: PanelSize
  readonly maxSize?: PanelSize
  readonly collapsible?: boolean
  readonly collapsed?: boolean
  readonly defaultCollapsed?: boolean
  readonly collapsedSize?: PanelSize
  readonly collapseThreshold?: PanelSize
  readonly onCollapsedChange?: (collapsed: boolean) => void
  readonly ref?: Ref<HTMLDivElement>
}

export interface PanelHandleProps extends HTMLAttributes<HTMLDivElement> {
  readonly disabled?: boolean
  readonly ref?: Ref<HTMLDivElement>
}

export interface PanelGroupSharedProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'contextMenu' | 'draggable'
> {
  readonly variant?: PanelVariant
  readonly labels?: Partial<PanelGroupLabels>
  readonly unstyled?: boolean
  readonly classNames?: PanelGroupClassNames
  readonly ref?: Ref<HTMLDivElement>
}

export interface PanelGroupDeclarativeProps extends PanelGroupSharedProps {
  readonly controller?: never
  readonly orientation?: PanelOrientation
  /** 归一化百分比数组（总和 100）；显式受控传入时优先于子 <Panel defaultSize> */
  readonly sizes?: readonly number[]
  /** 初始归一化百分比数组（总和 100），未传入时按子 <Panel defaultSize> 换算 */
  readonly defaultSizes?: readonly number[]
  readonly onSizesChange?: (sizes: readonly number[]) => void
  readonly children: ReactNode
}

export interface PanelGroupControllerProps extends PanelGroupSharedProps {
  /** 接收协变 UI 句柄，兼容任意泛型 PanelController<TMap> 且严格满足 strictFunctionTypes（零 any） */
  readonly controller: PanelControllerHandle
  readonly headerMode?: PanelHeaderMode
  readonly draggable?: boolean
  /** Phase 2 起默认 true：经扁平 Portal 池保活 React 状态，分裂/归组/最大化零卸载 */
  readonly preserveState?: boolean
  readonly loadingOverlay?: boolean
  /** 是否启用面板标题栏与归组小标签的右键触发（默认 true；设为 false 还原浏览器原生右键，仍保留标题栏 ⋯ 按钮入口） */
  readonly contextMenu?: boolean
  /** 同时驱动标题栏 ⋯ 更多按钮（DropdownMenu）与标题栏右键（ContextMenu）的统一菜单项扩展 */
  readonly getMenuItems?: (
    panel: PanelLeafNode,
    item: PanelItem<unknown> | null
  ) => PanelMenuResult | readonly PanelMenuItem[]
  readonly renderContent?: (ctx: {
    readonly panel: PanelLeafNode
    readonly item: PanelItem<unknown>
    readonly active: boolean
    readonly maximized: boolean
    readonly controller: PanelControllerHandle
  }) => ReactNode
  readonly renderPanelHeader?: (ctx: {
    readonly panel: PanelLeafNode
    readonly active: boolean
    readonly maximized: boolean
    readonly controller: PanelControllerHandle
  }) => ReactNode
  readonly renderStatusIndicator?: (ctx: {
    readonly status: PanelItemStatus
    readonly item: PanelItem<unknown>
  }) => ReactNode
  readonly renderLoading?: (ctx: { readonly item: PanelItem<unknown> }) => ReactNode
  readonly emptyState?: ReactNode
  readonly onTearOut?: (
    panel: PanelLeafNode,
    item: PanelItem<unknown>,
    pointer: PanelPointerPayload
  ) => void
  /** 与 TabGroup.onExternalDrop 保持一致的 (dataTransfer, target) 参数顺序 */
  readonly onExternalDrop?: (dataTransfer: DataTransfer, target: PanelDropTarget) => void
  readonly children?: never
}

export type PanelGroupProps = PanelGroupDeclarativeProps | PanelGroupControllerProps
```

---

## 5. 与 `TabGroup`、`FileViewer` 的解耦集成范式

### 5.1 范式 A：`finder-ui` 风格弹性主从预览工作台（强类型 Registry，零 `as` 断言）

初始呈现为 100% 文件浏览主页面；打开 1 / 2 / 3+ 个文件自动平滑退让并在右侧按 `1 → 1×2 → 2×2` 平铺 `<FileViewer />` 卡片，支持一键 `Split ↔ Grouped` 切换；`<FileViewer>` 通过 `onStatusChange` 同步标题栏微指示（`loadingOverlay` 默认 `false`，零双层 Loading）：

```tsx
import {
  PanelGroup,
  createPanelController,
  createPanelRegistry,
  type PanelItemStatus
} from '@jeryfan/kumi/panel-group'
import {
  FileViewer,
  createViewerRegistry,
  builtinViewerPlugins,
  type ViewerResource,
  type ViewerStatus
} from '@jeryfan/kumi/viewer'
import { archiveViewerPlugin } from '@jeryfan/kumi/archive'

const viewerRegistry = createViewerRegistry().use(builtinViewerPlugins()).use(archiveViewerPlugin())

function toPanelStatus(status: ViewerStatus): PanelItemStatus {
  if (status === 'loading') return 'loading'
  if (status === 'error') return 'error'
  return 'idle'
}

interface FinderPanelMap {
  main: undefined
  file: ViewerResource
}

const panelRegistry = createPanelRegistry<FinderPanelMap>()
  .register('main', {
    title: 'Files',
    closable: false,
    render: ({ controller }) => (
      <FileBrowserPage
        onOpenFile={(resource: ViewerResource) =>
          controller.open({
            id: resource.id ?? resource.name,
            type: 'file',
            params: resource
          })
        }
      />
    )
  })
  .register('file', {
    title: (resource) => resource.name,
    render: ({ item, actions, controller }) => (
      <FileViewer
        resource={item.params}
        registry={viewerRegistry}
        onStatusChange={(status) => actions.setStatus(toPanelStatus(status))}
        onOpenResource={(child) =>
          controller.open({
            id: child.id ?? child.name,
            type: 'file',
            params: child
          })
        }
      />
    )
  })

const panelController = createPanelController({
  registry: panelRegistry,
  initialRoot: {
    type: 'leaf',
    id: 'primary',
    role: 'primary',
    activeItemId: 'finder-main',
    items: [{ id: 'finder-main', type: 'main', title: 'Files', closable: false }]
  },
  primary: {
    panelId: 'primary',
    side: 'left',
    tileStrategy: 'auto-grid',
    defaultLayoutMode: 'split',
    compactBreakpoint: 720,
    sizeRules: (count) => (count <= 1 ? '44%' : count === 2 ? '38%' : '32%')
  }
})

export function FinderWorkspace() {
  return <PanelGroup controller={panelController} variant="cards" headerMode="auto" />
}
```

### 5.2 范式 B：IDE 多标签四分五裂驾驶舱（每面板嵌入 `TabGroup`）

将 `headerMode="never"` 交由面板内 `<TabGroup controller={...} />` 承载标签栏，两者零静态耦合；`TabGroup` Phase 3 的 `onTearOut` 调用 `panelController.hitTestDropZone(pointer.clientX, pointer.clientY)`，即可把任意标签拖到任意面板四边直接分裂出新窗格：

```tsx
<PanelGroup
  controller={panelController}
  variant="hairline"
  headerMode="never"
  renderContent={({ panel, item }) => (
    <TabGroup
      controller={getOrCreateTabController(item.id)}
      variant="underline"
      onEmpty={() => panelController.closePanel(panel.id)}
      trailing={
        <SplitButtons
          onSplitRight={() => panelController.split(panel.id, 'right', createTabGroupItem())}
          onSplitDown={() => panelController.split(panel.id, 'bottom', createTabGroupItem())}
        />
      }
    />
  )}
/>
```

---

## 6. 关键架构与交互不变量

1. **树规范化与全局 `item.id` 唯一不变量**：
   - 关闭面板内最后一个项时自动移除该空面板；
   - 若某 `PanelBranchNode` 仅剩 1 个子节点，立即坍缩并用该子节点原地替换分支；若剩 ≥ 2 个子节点，按原比例重新归一化 `sizes` 使总和严格等于 `100`；
   - 同轴分裂默认扁平插入同一父分支（仅从目标面板切分一半比例，**绝不挤压无关面板**）；
   - 整棵布局树保证 `item.id` 唯一：`open()` 传入已存在的 `item.id` 时直接聚焦并激活其所在面板与项，避免重复键与 Portal 映射冲突；
   - 全部副面板关闭后树坍缩回单面板单项，`headerMode="auto"` 自动隐藏标题栏回到 100% 主页面态。
2. **扁平 Portal 池保活、事件冒泡与诚实 DOM 边界（`PanelPortalPool`）**：
   - **永不返回 `null` 触发卸载**：`PanelPortalPool` 维护一个常驻的 `<div hidden inert>` 停泊容器（parking host），配合 React 19 身份守卫 ref 清理（`if (map.get(id) === el) map.delete(id)`）和轻量 `useSyncExternalStore` 宿主注册表，始终执行 `createPortal(node, targetEl ?? parkingEl)`，确保结构深度变化瞬间不卸载 React 组件；
   - **跨 Portal 焦点捕获**：由于 React 合成事件沿 Portal 树冒泡会跳过 `<Panel>`，在 `PanelPortalPool` 的每个 item 包装器上绑定 `onFocusCapture` / `onPointerDownCapture`（携带当前 `panelId`），确保点击或聚焦内容区精确更新 `activePanelId`；
   - **SSR 水合安全策略**：严禁在 render 期直接用 `typeof document === 'undefined'` 分支（会触发 React 19 Hydration Mismatch）；必须通过 `useSyncExternalStore(noopSubscribe, () => true, () => false)` 维护 `isHydrated`：服务端与客户端首次水合均直接内联渲染进 `<Panel>`（HTML 100% 一致），水合完成后切换激活 `PanelPortalPool`（明确注明 SSR 场景在水合完成后会发生一次“内联 → Portal 池”的一次性切换；纯 CSR 直接挂载进 Portal 池）；
   - **诚实保活承诺**：`PanelPortalPool` 保证 **React 组件状态（`useState` / `useRef`）零卸载丢失**，并在结构重排前后保存与恢复面板体滚动位置；同时明确说明，受限于浏览器原生 DOM 规范，原生 `<iframe>`（如 `HtmlViewer`）在跨父节点迁移 DOM 时仍可能由浏览器触发重新加载。
3. **混合 `%` / `px` 约束与容器缩放收敛**：
   - 树内统一持久化归一化百分比（和为 `100`）；
   - `ResizeObserver` 监听分支主轴像素尺寸，将 `px` 约束实时换算为合法百分比区间；容器窄于所有 `minSize` 之和时等比优雅缩放不溢出；`primary` 模式下低于 `compactBreakpoint` 时自动切入 `grouped` 视图。
4. **Pointer Capture 与内嵌 `iframe` / `canvas` 防吞事件**：
   - 分割条按下调用 `setPointerCapture(pointerId)` 并在根节点挂 `data-resizing=""`（禁用过渡、对面板体设 `pointer-events: none`）；
   - 拖拽中按 `Escape` 或触发 `pointercancel` 立即回滚起始比例并释放捕获。
5. **WAI-ARIA、Solo 最大化隔离、键盘缩放与 RTL**：
   - 严格遵守 WAI-ARIA `separator` 方向语义：**左右分栏的竖直分割线声明 `aria-orientation="vertical"`，上下分栏的水平分割线声明 `aria-orientation="horizontal"`**；
   - 支持方向键微调（单步 `2%`，`Shift` 加速 `10%`，水平轴随 `useKumi().dir` 镜像）、`Home`/`End`、`Enter` 折叠切换、双击重置；
   - Solo 最大化（`maximizedPanelId !== null`）时，底层被遮挡的非最大化面板统一施加 `inert` 与 `aria-hidden="true"`，防止键盘 `Tab` 逃逸至背景层；
   - `moveFocus('left' | 'right' | 'up' | 'down')` 基于真实 `getBoundingClientRect()` 计算邻接面板，适配任意 2×2 / T 形 / L 形拓扑。
6. **三端统一操作菜单与非侵入式右键边界**：
   - `PanelHeader` 内置可见 `⋯`（`moreActions`）按钮（`DropdownMenu`）与标题栏/归组小标签右键（`ContextMenu`）**共用同一份菜单数据**（内置分屏/归组/最大化/均分/关闭 + `getMenuItems`，支持 `before | after | replace` 与 `submenu`），在 Web、触屏与桌面端保持一致体验；
   - 设 `contextMenu={false}` 时彻底不拦截浏览器原生右键，仍保留标题栏 `⋯` 入口；**严禁**拦截 `panelBody` 内容区原生 `contextmenu`。
7. **持久化 Schema 版本与防御回退**：
   - `serialize()` 输出纯 JSON（含 `version: 1`、`root`、`activePanelId`、`maximizedPanelId`、`layoutMode`，剥离 `icon` 等不可序列化字段）；
   - `deserialize()` 严格校验版本号、节点完整性、比例总和与已注册类型，损坏快照安全回退至初始布局。

---

## 7. 完整 4 期实施路线图与每期验收标准

### Phase 1 — 树代数核、双模式 API、表面主页面渐进分裂与 Loading 态（零新增依赖）

- **交付文件**：`types.ts`、`tree.ts`、`constraints.ts`、`controller.ts`、`registry.ts`、`PanelHandle.tsx`、`PanelHeader.tsx`、`BranchView.tsx`、`Panel.tsx`、`PanelGroup.tsx`、`panel-group.css`、`index.ts`、`tree.test.ts`、`controller.test.ts`、`PanelGroup.test.tsx`；按需沉淀 `src/adapters/DropdownMenu.tsx`；同步 `package.json#exports`、`src/styles.css`、`scripts/check-boundaries.mjs`、`playground/`。
- **交付能力**：
  - N 叉树代数操作（任意四方向 `split`、`open` 整树去重聚焦、`closeItem`/`closePanel`、空面板/单子坍缩、同轴平铺、`equalize`、`resetSizes`）。
  - 双模式入口：声明式 `<PanelGroup>` + `<Panel>` + `<PanelHandle />`（支持嵌套）与 Controller 驱动 `<PanelGroup controller={...} />`。
  - `variant="cards" | "hairline"` 双变体、`headerMode="auto" | "always" | "never"`。
  - 与 `TabGroup` 对称的两层 Loading 机制（标题栏 `renderStatusIndicator` + 显式 `loadingOverlay` + 同级 `inert` + `renderLoading`）。
  - 显式单位 `%`/`px` 约束、磁吸折叠、Pointer Capture + `data-resizing=""` + `Escape` 回滚、双击重置、ARIA 正确 `aria-orientation`、键盘缩放、RTL 镜像与 SSR `getServerSnapshot`。
  - Playground 新增「单主页面按需四分五裂」与「经典三栏+底栏可折叠壳」双演示。
- **验收标准（DoD）**：
  - `tree.test.ts` 覆盖任意方向分裂、同轴扁平化、坍缩归一化、`item.id` 去重与零非法树状态。
  - `PanelGroup.test.tsx` 覆盖声明式与 Controller 模式、`headerMode="auto"` 单页到多页切换、`%`/`px` 约束与磁吸折叠、`loadingOverlay` 默认关闭与开启 `inert` 阻断 `Tab`、键盘/RTL/ARIA、无 `<KumiProvider>` 独立渲染（含 `data-kumi-scope`）、`unstyled` + 10 个 `PanelGroupSlot`。
  - `pnpm run check`、`pnpm run verify:pack`、`pnpm run playground:build` 全部通过。

### Phase 2 — `finder-ui` 主从弹性平铺、`Split ↔ Grouped`、Solo 最大化、无卸载保活与统一标题栏菜单（零新增依赖）

- **交付文件**：`tiling.ts`、`PanelPortalPool.tsx`；按需复用/沉淀 `src/adapters/ContextMenu.tsx`；扩展 `controller.ts`、`PanelHeader.tsx`、`Panel.tsx`、`PanelGroup.tsx`、`panel-group.css` 及单测；同步 `--kumi-z-modal: 40` 至 `src/tokens.css` 与 `src/themes/tokens.ts`。
- **交付能力**：
  - `primary` 主从模式：响应式 `sizeRules` 自动退让 + 手拖接管 + 4 种平铺策略（`auto-grid` 复刻 `1 → 1×2 → 2×2 → 2×3`、`columns`、`rows`、`dwindle`）。
  - `groupPanels` / `ungroupPanel` / `setLayoutMode('split' | 'grouped')` 一键归组与炸回平铺（记忆分屏比例）。
  - `maximizePanel` / `unmaximizePanel` 单面板独享最大化（`Escape` 退出，背景面板自动 `inert` + `aria-hidden="true"`）。
  - `PanelPortalPool`（默认开启 `preserveState = true`，含常驻 parking host、身份守卫 ref 清理、跨 Portal `onFocusCapture` 与滚动位置恢复）。
  - 统一标题栏操作菜单：标题栏 `⋯` 按钮（`DropdownMenu`）与可选右键标题栏/归组小标签（`ContextMenu`，支持 `contextMenu?: boolean`）共用同一份内置动作 + `getMenuItems`（含 `submenu`），且绝不拦截 `panelBody` 原生右键。
  - `compactBreakpoint` 窄屏自动切换为 `grouped` 标签模式。
  - Playground 新增复刻 `finder-ui` 弹性主从平铺 + `Split ↔ Grouped` 的交互演示页。
- **验收标准（DoD）**：
  - 单测验证带内部 `useState` 计数器的面板在连续经历「主页面分裂 → 2×2 平铺 → 归组 Grouped → 取消归组 → Solo 最大化 → 还原」后 React 状态零丢失、不触发 `useEffect` 清理重挂，且跨 Portal 点击可正确切换 `activePanelId`。
  - 标题栏 `⋯` 菜单与右键菜单在 4 种 Portal 作用域下正常渲染，`contextMenu={false}` 与 `panelBody` 不拦截原生右键；主从缩放、手拖接管、4 种平铺策略、Solo 最大化背景 `inert` 与窄屏降级单测通过；`pnpm run check`、`pnpm run verify:pack`、`pnpm run playground:build` 全绿。

### Phase 3 — 五区罗盘拖拽停靠、跨窗格重排与外部拖入/拖出（零新增依赖）

- **交付文件**：`DockOverlay.tsx`、`usePanelDrag.ts`；按需沉淀 `src/adapters/Portal.tsx`；扩展 `controller.ts`、`PanelHeader.tsx`、`Panel.tsx`、`PanelGroup.tsx`、`panel-group.css` 与单测。
- **交付能力**：
  - 原生 Pointer Events 标题栏拖拽重排与 `DockOverlay` 五区罗盘（目标面板 `top` / `bottom` / `left` / `right` 25% 边缘触发分裂、`center` 触发合并为归组标签，外加整组最外缘四边通栏停靠），附带实时半透明落点预览框。
  - 支持拖起单个归组页签拆出为独立面板（`moveItem`）及整体迁移面板（`movePanel`）。
  - 对外暴露 `controller.hitTestDropZone(clientX, clientY)`、`onTearOut(panel, item, pointer)` 与 `onExternalDrop(dataTransfer, target)`。
- **验收标准（DoD）**：
  - 拖拽停靠几何判定覆盖五区罗盘、外缘通栏、自拖忽略、`Escape` / `pointercancel` 取消回滚、`onTearOut` 与 `hitTestDropZone` 单测全绿。
  - 覆层与拖拽幽灵经 `src/adapters/Portal.tsx` 遵循作用域样式（局部暗色嵌套 `<KumiProvider>` 与无 Provider 独立模式均一致）；`pnpm run check`、`pnpm run verify:pack`、`pnpm run playground:build` 全绿。

### Phase 4 — 空间键盘聚焦、布局撤销栈与序列化持久化（零新增依赖）

- **交付文件**：扩展 `controller.ts`、`tree.ts`、`PanelGroup.tsx` 及单测。
- **交付能力**：
  - 基于几何矩形的空间焦点导航 `moveFocus('left' | 'right' | 'up' | 'down')` 与活跃面板焦点指示环。
  - 布局历史栈 `undo()` / `redo()`（记录分裂、关闭、拖拽停靠、归组、均分与拖拽结束快照）。
  - `serialize()`（`version: 1`）与防御性 `deserialize()`（未知类型/非法比例/损坏 JSON 回退）。
- **验收标准（DoD）**：
  - 2×2 / T 形布局空间焦点跳转、布局 `undo`/`redo`、`serialize`/`deserialize` 异常数据防御单测全绿。
  - 全部 4 期完成后更新 `docs/plans/panel-group.md` 状态为 `Shipped`，并将跨组件通用约定同步回 `docs/architecture/`；`pnpm run check`、`pnpm run verify:pack`、`pnpm run playground:build` 全部通过。
