# `TabGroup` 多标签工作台系统规划

- **组件名**：`TabGroup`
- **公开子路径**：
  - `@jeryfan/kumi/tab-group`（主入口，零 optional peer）
  - `@jeryfan/kumi/tab-group.css`（同时聚合进 `@jeryfan/kumi/styles.css`）
  - `@jeryfan/kumi/tab-group/dnd`（Phase 3 独立可选子路径，optional peer `@dnd-kit/*`）
- **归属领域**：`shell`（实现时在 `scripts/check-boundaries.mjs` 登记 `COMPONENT_DOMAINS.set('tab-group', 'shell')`）
- **状态**：`Planned`
- **遵循约束**：[`AGENTS.md`](../../AGENTS.md)、[`docs/architecture/layering-and-api.md`](../architecture/layering-and-api.md)、[`docs/architecture/styling-and-theming.md`](../architecture/styling-and-theming.md)

---

## 1. 定位与三大核心场景

`TabGroup` 是面向桌面应用、侧面板与多标签弹窗的**高阶动态多标签工作台系统**（区别于静态选项卡基础件），专注管好“一组动态标签”的完整生命周期。多窗格空间分屏由同属 `shell` 域的 [`PanelGroup`](panel-group.md) 正交负责，`TabGroup` 自身不重复内建分屏引擎，可在任意 `PanelGroup` 面板内按需组合。

通过**视觉变体 + 分离式布局 + 正交标签状态**覆盖三类核心场景：

| 场景                                      | 布局与典型配置                                                                                                            | 关键诉求                                                                                                                                                                |
| :---------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. 桌面端顶部标题栏**                   | 分离式 `<TabGroup.Root>` + 顶栏 `<TabGroup.Bar variant="pill" windowDragRegion />` + 右下主内容区 `<TabGroup.Viewport />` | 标签栏横跨全窗（位于左侧图标导航栏之上），`+` 紧贴最后一个标签（`inlineTrailing`），右侧空白区可拖曳整个窗口（`-webkit-app-region: drag`），支持拖出变独立窗口          |
| **B. 微信式多标签弹窗 / 子窗口**          | 一体化 `<TabGroup variant="pill" \| "chrome" barVisibility="multiple" onEmpty={closeModal} />`                            | 单内容时自动收起标签栏，打开多个时顶部展开多标签，关闭最后一个标签（由非空变空）自动触发 `onEmpty` 关闭弹窗                                                             |
| **C. 侧面板（`SidePanel`）与 IDE 工作区** | `<TabGroup variant="underline" overflowMode="shrink" />` + `density="compact"`                                            | 窄宽适应、`preview` 斜体临时预览槽、`pinned` 左侧紧凑固定区、`dirty` 未保存圆点 + 异步关闭审批、`keepAlive` 后台保活、状态与 Loading 指示、溢出下拉搜索、右键全功能菜单 |

---

## 2. 架构边界与目录规划

严格遵守 `@jeryfan/kumi` 的 `L0 (utils / themes) → L1 (adapters / provider) → L2 (components/tab-group)` 单向 DAG：

### 2.1 新增与复用的私有适配层（`src/adapters/`，仅限内部复用）

> 铁律：`src/components/tab-group/` 严禁直接 `import @base-ui/*`；所有弹层适配器必须通过 `resolveAdapterPortalTarget(container, useAdapterPortalContainer())` 归一化 `null → undefined`，定位器开启 `positionMethod="fixed"`、挂 `data-kumi-scope={!unstyled ? '' : undefined}` 并在定位器元素上设置 `z-index`。

- 直接复用已有：`Tooltip.tsx`、`IconButton.tsx`、`PortalContext.tsx`。
- 按需沉淀（见 [`docs/plans/README.md`](README.md) 共享前置项）：
  - `src/adapters/ContextMenu.tsx`（Phase 2）：封装 `@base-ui/react/context-menu`，消费与 `PanelGroup` 共享的声明式菜单项结构。
  - `src/adapters/DropdownMenu.tsx`（Phase 2，或由更早落地的组件前置沉淀）：封装 `@base-ui/react/menu`，供标签溢出下拉清单使用。
  - `src/adapters/Portal.tsx`（Phase 3 悬停预览如需自定义 Portal 时复用）。

### 2.2 组件目录全貌（3 期统一结构）

```text
src/components/tab-group/
├── index.ts                 # 显式具名导出（零 export *，零 optional peer 依赖）
├── types.ts                 # 全 3 期稳定类型、TabGroupSlot、TabGroupLabels、菜单项定义
├── registry.ts              # createTabRegistry（可选强类型链式注册表）
├── controller.ts            # createTabController（SSR-safe 状态核、undo 栈、序列化）
├── TabBar.tsx               # 5 段式标签栏、3 变体、行内重命名、状态微指示、中键/键盘/RTL、溢出、右键
├── TabViewport.tsx          # 内容视口（keepAlive 保活 + 显式可选 loadingOverlay + emptyState）
├── TabGroup.tsx             # 一体化入口（判别联合双模式）+ 复合子件 Root / Bar / Viewport
├── pointerCloseLock.ts      # Phase 2：Chrome 式连续关闭锁宽防抖
├── shortcuts.ts             # Phase 2：可选 useTabShortcuts
├── tab-group.css            # @layer components.kumi（零 !important，仅消费 --kumi-*）
├── dnd/                     # Phase 3：独立可选子路径 @jeryfan/kumi/tab-group/dnd
│   ├── index.ts
│   ├── SortableTabBar.tsx
│   └── DropIndicator.tsx
├── controller.test.ts
└── TabGroup.test.tsx
```

### 2.3 清单与门禁同步项

- `package.json#exports`：新增 `"./tab-group"`、`"./tab-group.css"`（Phase 3 新增 `"./tab-group/dnd"`）。`vite.config.ts` 与 `verify-pack.mjs` 自动从 `exports` 派生。
- `src/styles.css`：新增 `@import './components/tab-group/tab-group.css';`。
- `scripts/check-boundaries.mjs`：在 `COMPONENT_DOMAINS` 登记 `['tab-group', 'shell']`。

---

## 3. 视觉骨架、变体矩阵与样式契约

### 3.1 五段式标签栏布局

```text
┌────────────────────────────────────────────────────────────────────────────────────────┐
│ [leading] │ [Pinned Tabs] [Normal Tabs] [inlineTrailing (+)] │ [spacer / drag] │ [trailing] │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

- **`leading`**：左侧固定区（桌面红绿灯安全区、侧栏切换、前进/后退）。
- **Tab List**：左侧为 `pinned` 固定区，右侧为普通标签区（溢出时仅滚动/收缩 Tab List，不挤压 `leading` 与 `trailing`）。
- **`inlineTrailing`**：紧贴最后一个标签右侧（典型如 `+` 新建按钮）；不满一行时跟随末标签移动，溢出时吸附在列表末尾不滚出视野。
- **`spacer`**：自动填充剩余宽度；启用 `windowDragRegion` 时应用 `-webkit-app-region: drag`（所有标签、按钮、输入框强制 `no-drag`），双击空白区可触发 `onNewTab`。
- **`trailing`**：贴靠最右侧的固定工具区（溢出下拉按钮、最大化、弹窗关闭按钮等）。

### 3.2 视觉变体与尺寸矩阵

- **`variant?: 'pill' | 'underline' | 'chrome'`**（默认 `'pill'`）：
  - `pill`：圆角卡片/胶囊浮在浅色栏内，激活态轻填充或微阴影——最通用（桌面顶栏、微信弹窗、现代侧面板）。
  - `underline`：平直高密度贴边，激活态 `2px` `--kumi-accent` 指示线——适合窄侧面板与 IDE 工作区。
  - `chrome`：激活标签上圆角且底边融合内容区——适合浏览器风格弹窗与文档阅读窗。
- **`size?: 'sm' | 'md' | 'lg'`**（默认 `'md'`，对应栏高 `32px / 36px / 40px`，响应 `KumiProvider` 的 `density="compact"`）。
- **`orientation?: 'horizontal' | 'vertical'`**（默认 `'horizontal'`，纵向模式适配侧边标签栏，键盘自动切换 `ArrowUp`/`ArrowDown`）。
- **`barVisibility?: 'always' | 'non-empty' | 'multiple' | 'never'`**（默认 `'always'`）：
  - `always`：始终显示标签栏；
  - `non-empty`：至少有 1 个标签时显示；
  - `multiple`：至少有 2 个标签时显示（微信式弹窗单内容隐藏顶栏）；
  - `never`：完全隐藏标签栏（仅外部控制切换）。

### 3.3 10 个结构性槽位与样式规则

```ts
export type TabGroupSlot =
  | 'root'
  | 'bar'
  | 'list'
  | 'tab'
  | 'tabStatus'
  | 'tabClose'
  | 'viewport'
  | 'panel'
  | 'panelLoading'
  | 'empty'

export type TabGroupClassNames = Partial<Record<TabGroupSlot, string>>
```

- 保持公开 `classNames` 槽位精炼（10 个语义结构区），内部细粒度子元素（标题、副标题、徽标、重命名输入框、溢出按钮等）统一附带稳定 `data-slot="..."` 属性供高级 CSS 定向定制。
- 所有样式置于 `@layer components.kumi`，零 `!important`，全量消费 `--kumi-*` 变量；显式声明 `.kumi-tab-panel[hidden] { display: none; }`，防止无 Tailwind Preflight 的宿主中 author `display: flex` 盖过原生 `[hidden]`。
- 状态属性统一采用存在型/语义 `data-*` 属性：`data-active=""`、`data-pinned=""`、`data-preview=""`、`data-dirty=""`、`data-status="idle | loading | running | error"`。
- `<TabGroup>`、独立 `<TabGroup.Bar>` 与独立 `<TabGroup.Viewport>` 的根节点在 `!unstyled` 时均输出 `data-kumi-scope=""`。

---

## 4. 数据模型、Loading 契约与双模式 TypeScript API

### 4.1 标签模型、状态与辅助类型

```ts
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type TabStatus = 'idle' | 'loading' | 'running' | 'error'
export type TabGroupVariant = 'pill' | 'underline' | 'chrome'
export type TabGroupSize = 'sm' | 'md' | 'lg'
export type TabGroupOrientation = 'horizontal' | 'vertical'
export type TabBarVisibility = 'always' | 'non-empty' | 'multiple' | 'never'
export type TabOverflowMode = 'scroll' | 'shrink'

export interface TabPointerPayload {
  readonly clientX: number
  readonly clientY: number
  readonly nativeEvent: globalThis.PointerEvent
}

export interface TabRenderState {
  readonly active: boolean
  readonly pinned: boolean
  readonly preview: boolean
  readonly dirty: boolean
  readonly status: TabStatus
}

export interface TabItem<TParams = unknown> {
  readonly id: string
  readonly title: string
  readonly type?: string
  readonly icon?: ReactNode | ((state: TabRenderState) => ReactNode)
  readonly subtitle?: string
  readonly tooltip?: ReactNode
  readonly badge?: ReactNode
  readonly pinned?: boolean
  readonly preview?: boolean
  readonly dirty?: boolean
  readonly closable?: boolean
  readonly renameable?: boolean
  readonly disabled?: boolean
  readonly status?: TabStatus
  /** 显式启用壳层内容区加载遮罩（默认 false，不抢内部组件或 FileViewer 的加载态） */
  readonly loadingOverlay?: boolean
  readonly keepAlive?: boolean
  readonly params?: TParams
}

/** 公开类型，与私有 L1 src/adapters/menuTypes.ts 的 AdapterMenuItem 结构兼容，零 .d.ts 泄漏 */
export interface TabMenuActionItem {
  readonly type?: 'item'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly shortcut?: string
  readonly disabled?: boolean
  readonly danger?: boolean
  readonly onSelect: () => void
}

export interface TabMenuSeparator {
  readonly type: 'separator'
  readonly id: string
}

export interface TabMenuSubmenuItem {
  readonly type: 'submenu'
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly disabled?: boolean
  readonly items: readonly TabMenuItem[]
}

export type TabMenuItem = TabMenuActionItem | TabMenuSeparator | TabMenuSubmenuItem

export interface TabMenuResult {
  readonly placement?: 'before' | 'after' | 'replace'
  readonly items: readonly TabMenuItem[]
}

export interface TabGroupLabels {
  readonly tabList: string
  readonly closeTab: (title: string) => string
  readonly pinTab: string
  readonly unpinTab: string
  readonly keepOpen: string
  readonly rename: string
  readonly duplicate: string
  readonly close: string
  readonly closeOthers: string
  readonly closeToRight: string
  readonly closeAll: string
  readonly reopenClosed: string
  readonly overflowMenu: string
  readonly moreActions: string
  readonly searchTabsPlaceholder: string
  readonly noMatchingTabs: string
  readonly loading: string
  readonly running: string
  readonly error: string
}
```

### 4.2 状态与 Loading 分层设计（零双层 Loading、零隐式魔法）

- **Layer 1 — 标签栏微指示（壳层必管）**：
  - `status === 'loading'`：标签图标位切换为旋转指示器（或在 `tabStatus` 槽位展示），对应 `tabpanel` 设 `aria-busy="true"` 与 `data-status="loading"`；
  - `status === 'running'`：显示温和脉冲活动点（内容区完全可交互，**不设 `aria-busy`**，**绝不触发遮罩**）；
  - `status === 'error'`：显示 `--kumi-danger` 状态指示与 `data-status="error"`（错误恢复 UI 与重试交由页面或 `<FileViewer renderError={...} />`，壳层不越界做 ErrorBoundary）；
  - 可通过 `renderStatusIndicator?: (ctx: { readonly status: TabStatus; readonly tab: TabItem<TParams> }) => ReactNode` 自定义头部指示器。
- **Layer 2 — 内容区加载遮罩（显式按需托管，默认关闭）**：
  - 默认 `loadingOverlay = false`：内容区加载视图由页面自身或内嵌 `<FileViewer>` 实现，彻底杜绝双层 Loading；
  - 仅当**显式**设置 `loadingOverlay: true`（单项 `tab.loadingOverlay` 优先于容器 `loadingOverlay`）且 `status === 'loading'` 时，壳层在视口内叠加加载遮罩，并可用 `renderLoading` 自定义遮罩内容（**无隐式自动升级**：单传 `renderLoading` 不会暗中改变 `loadingOverlay` 默认值；**不提供卸载替换模式**：杜绝子组件自驱 `setStatus('loading')` 导致自身被卸载、触发 `AbortController` 永久死锁的问题）；
  - 若业务页在首次无数据时希望整页显示骨架屏，直接在 `renderContent` 中根据 `tab.status === 'loading'` 返回骨架组件即可；
  - **无障碍与防闪细节**：遮罩开启时，真实内容包在同级 `<div inert={isOverlayLoading}>` 中（不卸载、不丢滚动位置与输入态、阻断键盘 `Tab` 穿透到底层控件），遮罩层作为独立兄弟层（并在视口内常驻轻量 `role="status"` + `aria-live="polite"` 区域配合 `aria-busy="true"` 保障读屏稳定播报，内部若有取消按钮可正常交互）；防短闪仅用纯 CSS（基线 `opacity: 1` + `animation-fill-mode: backwards` 渐入，在 `prefers-reduced-motion: reduce` 下同时设置 `animation-duration: 0.01ms; animation-delay: 0ms;`，不引入 JS `loadingDelay` 定时器，也不污染 `<KumiProvider>`）。

### 4.3 双模式判别联合 Props（声明式 & Controller 驱动）

```ts
export type TabActionsButtonMode = 'auto' | 'always' | 'never'

export interface TabGroupSharedProps<TParams = unknown> extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'contextMenu'
> {
  readonly variant?: TabGroupVariant
  readonly size?: TabGroupSize
  readonly orientation?: TabGroupOrientation
  readonly overflowMode?: TabOverflowMode
  readonly pinnedCompact?: boolean
  readonly windowDragRegion?: boolean
  readonly barVisibility?: TabBarVisibility
  readonly keepAlive?: boolean
  readonly loadingOverlay?: boolean
  readonly leading?: ReactNode
  readonly inlineTrailing?: ReactNode
  readonly trailing?: ReactNode
  readonly emptyState?: ReactNode
  readonly onNewTab?: () => void
  /** 边沿触发：仅当标签数由 >0 降为 0 时触发，初始空挂载绝不触发 */
  readonly onEmpty?: () => void
  /** 是否启用标签右键菜单（默认 true；设为 false 还原浏览器原生右键，不拦截 contextmenu） */
  readonly contextMenu?: boolean
  /** 栏尾当前激活标签 ⋯ 操作按钮显示策略（默认 auto：触屏 pointer: coarse 或 contextMenu=false 时自动展示，保障三端与纯键盘可达） */
  readonly actionsButton?: TabActionsButtonMode
  readonly getMenuItems?: (tab: TabItem<TParams>) => TabMenuResult | readonly TabMenuItem[]
  readonly renderTab?: (tab: TabItem<TParams>, state: TabRenderState) => ReactNode
  readonly renderStatusIndicator?: (ctx: {
    readonly status: TabStatus
    readonly tab: TabItem<TParams>
  }) => ReactNode
  readonly renderLoading?: (ctx: { readonly tab: TabItem<TParams> }) => ReactNode
  readonly renderHoverPreview?: (tab: TabItem<TParams>) => ReactNode
  readonly labels?: Partial<TabGroupLabels>
  readonly unstyled?: boolean
  readonly classNames?: TabGroupClassNames
  readonly ref?: Ref<HTMLDivElement>
}

export interface TabGroupDeclarativeProps<TParams = unknown> extends TabGroupSharedProps<TParams> {
  readonly controller?: never
  readonly items: readonly TabItem<TParams>[]
  readonly activeId?: string | null
  readonly defaultActiveId?: string | null
  readonly onActiveChange?: (id: string | null) => void
  readonly onClose?: (id: string) => void | Promise<void>
  readonly onCloseMany?: (ids: readonly string[]) => void | Promise<void>
  readonly onBeforeClose?: (tab: TabItem<TParams>) => boolean | Promise<boolean>
  readonly onPinChange?: (id: string, pinned: boolean) => void
  readonly onKeepOpen?: (id: string) => void
  readonly onRename?: (id: string, nextTitle: string) => void
  readonly onDuplicate?: (tab: TabItem<TParams>) => void
  /** 传入此回调时，操作菜单自动展示 Reopen Closed Tab */
  readonly onReopenClosed?: () => void
  readonly renderContent?: (
    tab: TabItem<TParams>,
    state: { readonly active: boolean; readonly visible: boolean }
  ) => ReactNode
}

export interface TabGroupControllerProps extends TabGroupSharedProps<unknown> {
  /** 接收协变 UI 句柄，兼容任意泛型 TabController<TMap> 且严格满足 strictFunctionTypes（零 any） */
  readonly controller: TabControllerHandle
  readonly items?: never
  /** 当 controller 未绑定 registry 时用于渲染标签内容（有 registry 时可作为兜底/覆盖） */
  readonly renderContent?: (
    tab: TabItem<unknown>,
    state: { readonly active: boolean; readonly visible: boolean }
  ) => ReactNode
}

export type TabGroupProps<TParams = unknown> =
  | TabGroupDeclarativeProps<TParams>
  | TabGroupControllerProps
```

### 4.4 Controller、Typed Registry 与分离式复合子件

适用于桌面端顶栏（`Bar` 与 `Viewport` 分处不同 DOM 分支）、`SidePanel` 或外部命令面板驱动场景。通过**顶层类型映射 `createTabRegistry<TMap>()`** + **非泛型 UI 句柄 `TabControllerHandle`** 彻底规避 TypeScript 部分泛型推断退化与 `strictFunctionTypes` 逆变冲突（零 `any`）：

```ts
export interface TabInstance<TParams = unknown> extends Omit<TabItem<TParams>, 'params'> {
  readonly type: string
  readonly params: TParams
  readonly createdAt: number
}

export interface TabInstanceActions<TParams> {
  close(): Promise<boolean>
  pin(pinned?: boolean): void
  keepOpen(): void
  rename(title: string): void
  setDirty(dirty: boolean): void
  setStatus(status: TabStatus): void
  updateParams(updater: (prev: TParams) => TParams): void
}

export interface TabControllerSnapshot {
  readonly tabs: readonly TabInstance<unknown>[]
  readonly activeId: string | null
  readonly canUndoClose: boolean
}

/** 供 <TabGroup> / <TabGroup.Root> 消费的非泛型 UI 句柄（不含逆变 open，严格通过 strictFunctionTypes） */
export interface TabControllerHandle {
  getSnapshot(): TabControllerSnapshot
  getServerSnapshot(): TabControllerSnapshot
  subscribe(listener: () => void): () => void
  activate(id: string | null): void
  close(id: string): Promise<boolean>
  closeOthers(id: string): Promise<void>
  closeToRight(id: string): Promise<void>
  closeAll(): Promise<void>
  pin(id: string): void
  unpin(id: string): void
  keepOpen(id: string): void
  rename(id: string, title: string): void
  setDirty(id: string, dirty: boolean): void
  setStatus(id: string, status: TabStatus): void
  reorder(fromIndex: number, toIndex: number): void
  undoClose(): TabInstance<unknown> | null
  serialize(): string
  deserialize(raw: string): boolean
}

export interface TabOpenOptions {
  readonly id?: string
  readonly title?: string
  readonly preview?: boolean
  readonly pinned?: boolean
  readonly status?: TabStatus
  readonly loadingOverlay?: boolean
}

export type TabOpenInput<TMap extends object, K extends keyof TMap & string> = string extends K
  ? TabOpenOptions & { readonly type?: K; readonly params?: TMap[K] }
  : undefined extends TMap[K]
    ? TabOpenOptions & { readonly type: K; readonly params?: TMap[K] }
    : TabOpenOptions & { readonly type: K; readonly params: TMap[K] }

export interface TabController<
  TMap extends object = Record<string, unknown>
> extends TabControllerHandle {
  /** 统一单对象入参（与 PanelController.open 对称；TMap 约束为 object 以兼容 interface） */
  open<K extends keyof TMap & string>(input: TabOpenInput<TMap, K>): TabInstance<TMap[K]>
  updateParams<K extends keyof TMap & string>(id: string, updater: (prev: TMap[K]) => TMap[K]): void
}

export interface TabTypeDefinition<TMap extends object, K extends keyof TMap & string> {
  readonly title: string | ((params: TMap[K]) => string)
  readonly subtitle?: string | ((params: TMap[K]) => string | undefined)
  readonly icon?: ReactNode | ((params: TMap[K], state: TabRenderState) => ReactNode)
  readonly dedupeKey?: (params: TMap[K]) => string | null
  readonly closable?: boolean
  readonly renameable?: boolean
  readonly keepAlive?: boolean
  readonly loadingOverlay?: boolean
  readonly onBeforeClose?: (tab: TabInstance<TMap[K]>) => boolean | Promise<boolean>
  readonly getMenuItems?: (
    tab: TabInstance<TMap[K]>,
    actions: TabInstanceActions<TMap[K]>
  ) => TabMenuResult | readonly TabMenuItem[]
  readonly renderHoverPreview?: (tab: TabInstance<TMap[K]>) => ReactNode
  readonly render: (ctx: {
    readonly tab: TabInstance<TMap[K]>
    readonly active: boolean
    readonly visible: boolean
    readonly actions: TabInstanceActions<TMap[K]>
    readonly controller: TabController<TMap>
  }) => ReactNode
}

export interface TabRegistry<TMap extends object = Record<string, unknown>> {
  /** type 作为第一实参：完美保留字面量 K 与强类型 TMap[K]，零部分泛型推断退化 */
  register<K extends keyof TMap & string>(
    type: K,
    definition: TabTypeDefinition<TMap, K>
  ): TabRegistry<TMap>
}

export interface TabGroupRootProps {
  readonly controller: TabControllerHandle
  readonly onEmpty?: () => void
  readonly labels?: Partial<TabGroupLabels>
  readonly unstyled?: boolean
  readonly classNames?: TabGroupClassNames
  readonly children: ReactNode
}

export interface TabGroupBarProps
  extends
    Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'contextMenu'>,
    Pick<
      TabGroupSharedProps<unknown>,
      | 'variant'
      | 'size'
      | 'orientation'
      | 'overflowMode'
      | 'pinnedCompact'
      | 'windowDragRegion'
      | 'barVisibility'
      | 'leading'
      | 'inlineTrailing'
      | 'trailing'
      | 'onNewTab'
      | 'contextMenu'
      | 'actionsButton'
      | 'getMenuItems'
      | 'renderTab'
      | 'renderStatusIndicator'
      | 'renderHoverPreview'
      | 'ref'
    > {}

export interface TabGroupViewportProps
  extends
    Omit<HTMLAttributes<HTMLDivElement>, 'children'>,
    Pick<
      TabGroupSharedProps<unknown>,
      'keepAlive' | 'loadingOverlay' | 'emptyState' | 'renderLoading' | 'ref'
    > {
  readonly renderContent?: (
    tab: TabItem<unknown>,
    state: { readonly active: boolean; readonly visible: boolean }
  ) => ReactNode
}

/** Phase 3 独立可选子路径 @jeryfan/kumi/tab-group/dnd 导出的可拖拽标签栏契约 */
export interface SortableTabBarProps extends TabGroupBarProps {
  readonly dndGroupId?: string
  readonly crossPinnedBoundary?: 'forbid' | 'auto-pin'
  readonly onTearOut?: (tab: TabItem<unknown>, pointer: TabPointerPayload) => void
  /** 与 PanelGroup.onExternalDrop 保持一致的 (dataTransfer, target) 参数顺序 */
  readonly onExternalDrop?: (dataTransfer: DataTransfer, targetIndex: number) => void
}
```

`createTabController(options)` 返回 `TabController<TMap>`（实现 `TabControllerHandle`），内置 SSR-safe 外部存储（`getSnapshot` / `getServerSnapshot` / `subscribe`）；当不传入 `registry` 时，直接配合 `TabGroupControllerProps.renderContent` 或 `TabGroupViewportProps.renderContent` 渲染标签内容。

分离式复合组件组装形态：

```tsx
<TabGroup.Root controller={controller}>
  <Titlebar>
    <TabGroup.Bar variant="pill" windowDragRegion leading={...} inlineTrailing={...} trailing={...} />
  </Titlebar>
  <MainArea>
    <Sidebar />
    <TabGroup.Viewport emptyState={...} />
  </MainArea>
</TabGroup.Root>
```

---

## 5. 关键交互与工程不变量

1. **`pinned` 分区不变量**：所有 `pinned: true` 标签始终排在普通标签之前；固定态默认隐藏关闭按钮；`closeOthers` / `closeToRight` / `closeAll` 自动跳过 `pinned: true` 与 `closable === false` 的标签。
2. **`preview` 单槽复用**：同一 `TabGroup` 至多存在 1 个 `preview: true` 标签；以 `{ preview: true }` 打开新标签时原地替换旧预览槽；双击标签、`setDirty(true)`、编辑或调用 `keepOpen()` 立即转正为正式标签。
3. **`dirty` 异步关闭审批与 `onEmpty` 边沿触发**：`onBeforeClose` 返回 `Promise<boolean>` 时具备单标签重入防抖（避免重复弹窗）；批量关闭按序校验，任一项被拒绝仅跳过该项并保留其标签；`onEmpty` 严格仅在标签数量由 `> 0` 变为 `0` 时触发，初始空挂载不触发。
4. **`keepAlive` 无焦点泄漏与 `[hidden]` 兜底**：后台保活面板严格使用原生 `hidden` + `inert`（不依赖仅对读屏有效的 `aria-hidden`），禁止键盘 `Tab` 焦点落入不可见面板；CSS 显式写 `.kumi-tab-panel[hidden] { display: none; }` 保障无 Preflight 宿主一致。
5. **`windowDragRegion` 安全区**：启用时仅栏体空白与 `spacer` 声明 `-webkit-app-region: drag`，全部标签、关闭钮、`leading` / `inlineTrailing` / `trailing` 及行内重命名输入框显式声明 `-webkit-app-region: no-drag`。
6. **无障碍、Loading 与 RTL 键盘漫游**：`role="tablist"` + `aria-orientation` + 漫游 `tabIndex`（仅当前激活/聚焦标签 `tabIndex={0}`）；水平模式下 `ArrowLeft`/`ArrowRight` 随 `useKumi().dir` 自动镜像，纵向模式切换 `ArrowUp`/`ArrowDown`；支持 `Home`/`End`、`Delete` 关闭（跳过不可关与重命名输入态）、中键关闭、双击空白触发 `onNewTab`；`aria-busy="true"` 仅挂在处于 `'loading'` 态的 `tabpanel` 上（绝不挂在 `tablist` 或 `'running'` 态）。
7. **三端可达操作菜单、非侵入式右键边界与 Portal 作用域安全**：仅在 `contextMenu !== false` 时响应标签本体右键，`contextMenu={false}` 完全还原浏览器原生右键；**严禁**拦截 `TabViewport` 内容区原生 `contextmenu`。不向窄标签强行塞常驻 `⋯` 按钮，而是通过聚焦标签 `Shift+F10` 与栏尾单个 `actionsButton`（默认 `'auto'`，在触屏 `pointer: coarse` 或 `contextMenu={false}` 时自动显示当前激活标签的 `⋯` 菜单，共用同一份 `getMenuItems` + 内置动作）保障 Web、触屏、纯键盘（含 macOS）与桌面端全可达。所有弹层（操作菜单、溢出下拉、标题 Tooltip、悬停预览）均经 `resolveAdapterPortalTarget` 消费 `PortalContext` 并自带 `data-kumi-scope=""`。

---

## 6. 完整 3 期实施路线图与每期验收标准

### Phase 1 — 核心模型、双模式 API、Loading 状态与多场景外壳（零新增依赖）

- **交付文件**：`types.ts`、`registry.ts`、`controller.ts`、`TabBar.tsx`、`TabViewport.tsx`、`TabGroup.tsx`、`tab-group.css`、`index.ts`、`controller.test.ts`、`TabGroup.test.tsx`；同步更新 `package.json#exports`、`src/styles.css`、`scripts/check-boundaries.mjs`、`playground/`。
- **交付能力**：
  - 完整标签模型（`icon`/`title`/`subtitle`/`tooltip`/`badge`/`pinned`/`preview`/`dirty`/`closable`/`renameable`/`disabled`/`status`/`loadingOverlay`/`keepAlive`）。
  - 声明式 `<TabGroup items={...} />` + 一体化 `<TabGroup controller={...} />` + 分离式 `<TabGroup.Root>`/`<TabGroup.Bar>`/`<TabGroup.Viewport>` 全形态。
  - 3 种变体（`pill` / `underline` / `chrome`）+ 3 档 `size` + `horizontal` / `vertical` + `windowDragRegion` + `barVisibility` + 边沿触发 `onEmpty`。
  - 完整两层 Loading 机制（标签栏 `renderStatusIndicator` + 显式 `loadingOverlay` + 同级 `inert` + `renderLoading`）。
  - 行内重命名、中键关闭、双击 `preview` 转正、双击空白 `onNewTab`、WAI-ARIA & RTL 键盘漫游、`keepAlive` 视口、`undoClose` 历史栈与 `serialize`/`deserialize`。
  - Playground 三大场景实测切换（① 桌面端顶栏分离布局、② 微信式多标签弹窗、③ 窄侧面板 IDE 模式）。
- **验收标准（DoD）**：
  - `controller.test.ts` 覆盖 `pinned` 分区、`preview` 复用/转正、`dedupeKey`、异步 `onBeforeClose` 取消与重入、`undoClose` 恢复原位、`onEmpty` 边沿触发、`serialize`/`deserialize`、SSR `getServerSnapshot`。
  - `TabGroup.test.tsx` 覆盖声明式/Controller/分离式渲染、无 `<KumiProvider>` 独立渲染（含 `data-kumi-scope`）、`unstyled` + 10 个 `TabGroupSlot`、RTL 键盘、行内重命名、`keepAlive`、`loadingOverlay` 默认关闭防双层与显式开启 `inert` 拦截 `Tab`。
  - `pnpm run check`、`pnpm run verify:pack`、`pnpm run playground:build` 全部通过，公开 `.d.ts` 零私有路径泄漏。

### Phase 2 — 右键菜单、溢出治理与桌面级手感（零新增依赖）

- **交付文件**：`src/adapters/ContextMenu.tsx`、`src/adapters/DropdownMenu.tsx`、`src/components/tab-group/pointerCloseLock.ts`、`src/components/tab-group/shortcuts.ts`；扩展 `TabBar.tsx`、`tab-group.css` 与对应单测。
- **交付能力**：
  - 开箱操作菜单（Keep Open / Pin-Unpin / Rename / Duplicate / Close / Close Others / Close to the Right / Close All / Reopen Closed Tab）+ `contextMenu?: boolean`（默认 `true`，Web 宿主可关）+ `actionsButton?: 'auto' | 'always' | 'never'`（触屏 / `contextMenu={false}` 自动展示栏尾当前标签 `⋯` 按钮）+ 聚焦标签 `Shift+F10` + `getMenuItems`（`before` / `after` / `replace`、图标、快捷键提示、禁用/危险态、分割线与 `submenu` 二级子菜单；结构兼容 `L1` `AdapterMenuItem`）。
  - 溢出处理：`overflowMode: 'scroll' | 'shrink'`、滚轮纵转横平滑滚动、激活项自动滚入视野、边缘渐隐；尾部溢出下拉清单（支持筛选搜索、状态展示与直接关闭）。
  - Chrome 式 `Pointer Close Lock`：连续点 `×` 锁宽防位移，鼠标移出标签栏恢复。
  - 可选 `useTabShortcuts`（`Cmd/Ctrl+W`、`Cmd/Ctrl+Shift+T`、`Cmd/Ctrl+1..9`、`Ctrl+Tab`，支持局部作用域绑定）。
- **验收标准（DoD）**：
  - 操作菜单在根 Provider、局部暗色嵌套 Provider、`portalContainer={null}` 与无 Provider 4 种场景下均正确渲染且继承作用域样式；`contextMenu={false}` 与 `TabViewport` 内容区不拦截原生 `contextmenu`。
  - 溢出下拉、筛选、连续关闭锁宽与快捷键单测通过；`pnpm run check`、`pnpm run verify:pack`、`pnpm run playground:build` 全部通过。

### Phase 3 — 可选拖拽重排、跨组转移、拖出窗口与悬停预览（Optional Peer：`@dnd-kit/*`）

- **交付文件**：`src/components/tab-group/dnd/{index.ts,SortableTabBar.tsx,DropIndicator.tsx}` 及测试；按需复用 `src/adapters/Portal.tsx`；更新 `package.json`（`exports["./tab-group/dnd"]` + `optional peerDependencies`：`@dnd-kit/core`、`@dnd-kit/sortable`、`@dnd-kit/utilities`）；若早于 `FileViewer` Phase 2 落地，则同步在此期升级 `scripts/verify-pack.mjs` 支持“零 peer 核心矩阵 + 可选 peer 子路径独立沙盒”双校验。
- **交付能力**：
  - 组内拖拽重排（严守 `pinned` / 普通分区边界，支持配置越界自动固定或禁止越界）。
  - 跨 `TabGroup` 拖拽转移与 `DropIndicator` 插入指示线。
  - 拖出标签栏回调 `onTearOut(tab, pointer: TabPointerPayload)`（供宿主拆分为独立窗口或经 `PanelGroup` `hitTestDropZone` 停靠分裂）与外部拖入 `onExternalDrop(dataTransfer, targetIndex)`（完整契约见 §4.4 `SortableTabBarProps`）。
  - 可选 `renderHoverPreview(tab)` 悬停预览卡片（复用作用域内 Portal，不内置截图引擎）。
- **验收标准（DoD）**：
  - 未安装 `@dnd-kit/*` 的宿主引入 `@jeryfan/kumi/tab-group` 严格通过 `verify:pack` 零可选依赖 TS 矩阵（`Node16`/`NodeNext`/`Bundler`，`skipLibCheck: false`）。
  - 安装 `@dnd-kit/*` 的独立沙盒严格通过 `@jeryfan/kumi/tab-group/dnd` 类型与打包检查；主入口零 `@dnd-kit` 依赖泄漏。
  - 全部 3 期完成后更新 `docs/plans/tab-group.md` 状态为 `Shipped`，并将跨组件通用约定同步回 `docs/architecture/`；`pnpm run check`、`pnpm run verify:pack`、`pnpm run playground:build` 全部通过。
