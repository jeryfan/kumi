# 包内分层、适配器隔离与组件 API 契约

## 1. 三层无环 DAG（L0 → L1 → L2）

```text
  L0  src/utils/           cx、clamp（私有，纯 TS，Server-Safe）
      src/themes/          KUMI_THEME_TOKEN_KEYS、createThemeVariables（公开，纯 TS，Server-Safe）
            │
            ▼
  L1  src/adapters/        语义化内部交互部件与 PortalContext（严格私有，全仓唯一允许 import @base-ui/*）
      src/provider/        可选全局配置 <KumiProvider>（公开：@jeryfan/kumi/provider，不包也能用）
            │
            ▼
  L2  src/components/      高阶开箱即用组件（按四大域登记在 scripts/check-boundaries.mjs）
      ├── shell            工作台骨架
      ├── viewers          全格式预览
      ├── editors          开发者工作面
      └── ai               AI 交互表面
```

> `src/components/` 已落地 26 个目录并全部在 `scripts/check-boundaries.mjs` 的 `COMPONENT_DOMAINS` 显式登记：`shell` 域 8 个（`tab-group`、`panel-group`、`workbench`、`content`、`tree-view`、`command-palette`、`chat-thread`、`annotator`）、`viewers` 域 12 个（`viewer`、`markdown`、`mermaid`、`notebook`、`pdf`、`docx`、`slides`、`spreadsheet`、`archive`、`log-viewer`、`json-viewer`、`trace-viewer`）、`editors` 域 5 个（`canvas`、`workflow`、`code-editor`、`markdown-editor`、`inspector`）与 `ai` 域 1 个（`ai`）。新增目录仍须显式登记领域，未登记将触发 `B2-unregistered-component` 报错。

### 依赖矩阵

| 层级                       | 可依赖                                                   | 禁止依赖                                                                                           |
| :------------------------- | :------------------------------------------------------- | :------------------------------------------------------------------------------------------------- |
| `L0`（`utils` / `themes`） | 仅纯 TS 与自身内部                                       | `L1`、`L2`、`react`、`react-dom`、`@base-ui/*`、`lucide-react`、DOM 全局                           |
| `L1` `src/adapters/`       | `L0`、`react`、`react-dom`、`@base-ui/*`、`lucide-react` | `L2`、`src/components/*`、`src/provider/*`（`B2-adapter-no-provider`）                             |
| `L1` `src/provider/`       | `L0`、`src/adapters/`、`react`、`react-dom`              | `L2`、**直接 import `@base-ui/*`**；公开 `.d.ts` 不得引用 `adapters/` 或 `utils/`                  |
| `L2`（某领域组件）         | `L0`、`L1`、**同领域**内显式共享件、声明的 optional peer | 其它领域的 `L2` 组件、**直接 import `@base-ui/*`**、Node 内置模块（除 `*/vite.ts`、`*/assets.ts`） |

## 2. `src/adapters/` 语义化内部部件原则

- **定位是 Internal Chrome，而非 1:1 镜像**：已按需沉淀 `Direction`、`Tooltip`、`IconButton`、`PortalContext`、`Portal`（严格区分 `null`、具体容器与未提交 `RefObject`）、`Popover`（`@base-ui/react/popover`）、`Select`（`@base-ui/react/select`）、`Switch`（`@base-ui/react/switch`）、`Slider`（`@base-ui/react/slider`）、`menuTypes`（零 `L2` 依赖的结构兼容菜单类型）、`MenuItems`、`DropdownMenu`（`@base-ui/react/menu`，支持非模态 `modal={false}` 与外部 `anchor` 定位）、`ContextMenu`（`@base-ui/react/context-menu`）与 `ModalOverlay`（`@base-ui/react/dialog`，支持 `eventDetails.cancel()` 拦截与 ARIA 透传），全仓零原生 `<select>` / `checkbox` / `range` 表单控件。
- **Portal 自动消费**：`src/adapters/PortalContext.tsx` 由 `<KumiProvider>` 注入，所有弹层适配器自动读取（支持单实例 `container` 覆写），**`L2` 组件无需手工透传 `portalContainer`**，也保持 `provider → adapters` 单向无环。
- **单一出口隔离**：全仓只有 `src/adapters/` 允许引用 `@base-ui/*`（`B3-adapter-only` 强制校验，覆盖静态 `import`、动态 `import()` 与 TS `import()` 类型）。
- **图标策略**：默认使用 `lucide-react` 保持开箱可用，并通过 slot/prop 支持宿主替换图标。

## 3. 单一事实源、二级子路径与多环境 TS 边界

- **`package.json#exports` 为唯一入口事实源**：`vite.config.ts` 的库构建入口与 playground 别名、`scripts/verify-pack.mjs` 的 TS 校验与 RSC 检查清单均自动从 `package.json#exports` 派生；`package.json#files` 使用 `"src/**/*.css"` 自动包含所有导出样式。
- **单通配双解析路径**：`tsconfig.app.json` 配置 `"@jeryfan/kumi/*": ["./src/components/*/index.ts", "./src/components/*.ts"]`，同时支持主入口（如 `@jeryfan/kumi/viewer`）与二级子路径（`tab-group/dnd`、`viewer/sanitize`、`pdf/vite`、`slides/worker`、`spreadsheet/worker`）。
- **分环境 `composite` TypeScript 工程引用**：
  - `tsconfig.json`：浏览器库源码（排除 `*/vite.ts` 与 `*/worker.ts`）。
  - `tsconfig.node.json`（`composite: true`，`types: ["node"]`，`references: ["./tsconfig.json"]`）：仅编译 `src/components/*/vite.ts`。
  - `tsconfig.worker.json`（`composite: true`，`lib: ["ES2023", "WebWorker"]`，`references: ["./tsconfig.json"]`）：仅编译 `src/components/*/worker.ts`（`tsconfig.test.json` 亦排除 `worker.ts`）。
  - `build`、`tsc` 与 `.githooks/pre-commit` 统一执行 `tsc -b tsconfig.json tsconfig.node.json tsconfig.worker.json`。
- **共享非客户端模块清单**：`scripts/non-client-modules.mjs` 导出 `NON_CLIENT_MODULES`（涵盖 `themes/custom`、`themes`、`viewer/sanitize`、`pdf/vite`、`slides/worker`、`spreadsheet/worker` 等），由 `vite.config.ts` 与 `scripts/verify-pack.mjs` 共同消费，确保零 `'use client'` 误注入。
- **多沙盒发包门禁**：`scripts/verify-pack.mjs` 使用并列临时沙盒（`core/` 与 `opt-N/` 独立拷贝包体，防止符号链接穿透）在 `Node16` / `NodeNext` / `Bundler` 与 `--skipLibCheck false` 下验证全部 24 个零 peer 核心子路径矩阵、全部 optional peer 子路径、Node 沙盒（`pdf/vite`）与 Worker 沙盒（`slides/worker`、`spreadsheet/worker`），并在纯 Node ESM 进程执行 `themes`（含 `createCustomThemeOverrides` / `createThemePreset`）与 `viewer/sanitize` 冒烟测试。
- **跨领域组合走插件/渲染器注入**：例如 `FileViewer` 挂载 PDF / Markdown / JSON（`jsonViewerPlugin()`），`TraceViewer` 通过 `renderPayload` 组合 `JsonViewer`，`MarkdownEditor` 通过 `renderPreview` 组合 `MarkdownViewer`，`WorkflowRunPanel` 通过 `renderTrace` 组合 `TraceViewer`，或 `AgentThread` 通过 `highlightCode` 组合 `highlightCodeToHtml`，一律通过可注入协议/插件完成，不做跨领域静态 import；同域共享允许显式复用（例如 `workflow` 复用 `canvas/viewport.ts` 的纯视口坐标与缩放原语）。

```text
src/components/<component>/
├── index.ts                 # 显式具名导出（禁止 export *）
├── <Component>.tsx          # 主组件（PascalCase；!unstyled 时根节点输出 data-kumi-scope=""）
├── <component>.css          # 作用域样式（@layer components.kumi，零 !important）
├── <Component>.test.tsx     # Vitest + Testing Library 单测（afterEach(cleanup)）
├── vite.ts                  # 可选 Node 构建辅助（由 tsconfig.node.json 编译）
├── worker.ts                # 可选 Web Worker 入口（由 tsconfig.worker.json 编译）
└── <subpath>/index.ts       # 可选独立子路径（如 tab-group/dnd）
```

## 4. `<KumiProvider>` 与组件 API 契约

1. **可选、透传与嵌套继承**：不包裹 `<KumiProvider>` 时 `useKumi()` 返回默认值（`dir: 'ltr'`、`density: 'comfortable'`、`portalContainer: null`）；`<KumiProvider>` 透传 `ref` 与标准 `HTMLAttributes<HTMLDivElement>`（可直接挂载 `data-theme` 等属性），嵌套时仅覆盖显式传入的 prop。
2. **Portal 作用域闭环**：
   - 根 `<KumiProvider>` 在 `[data-kumi-scope]` 内挂载脱离 Flex/Grid 文档流的 `[data-kumi-portal-host]`（`position: absolute; top: 0; left: 0; width: 0; height: 0;`），仅在根 Provider 挂载一次 `TooltipProviderAdapter`（不割裂全局 hover skip-delay）。
   - 嵌套 Provider 若带视觉覆写（`className`/`style`/`dir`/`density`/`unstyled`/`data-*`）且父级未显式指定 `portalContainer`，会自动新建自己的 `[data-kumi-portal-host]`，防止局部主题/暗色/桥接弹层逃逸；若外层显式传入 `portalContainer={null}` 或外部容器，内层未显式覆写时保持继承。
   - 若将 `overflow-hidden` 放在工作台容器而非 `<KumiProvider>` 上效果最佳；浮层定位默认采用 `positionMethod="fixed"` 并将 `z-index` 置于定位器（如 `.kumi-tooltip-positioner`）。
3. **无内置 i18n 引擎**：组件自带简洁英文默认文案（含 ARIA 标签），通过可选 `labels` prop（支持 `string` 或格式化回调）交由宿主对接国际化。
4. **受控与非受控对称**：统一提供 `value` / `defaultValue` / `onValueChange`（或 `open` / `defaultOpen` / `onOpenChange`）。
5. **无头与强类型槽位定制**：统一支持 `unstyled?: boolean`、强类型 `classNames?: Partial<Record<Slot, string>>`、`ref` 与 `...rest`；`KumiProviderProps['style']` 使用 `KumiStyle`（`CSSProperties & KumiThemeVariables`），配合 `createThemeVariables()` / `createCustomThemeOverrides()` / `createThemePreset()` 零强转传入。
6. **高阶容器与四大领域契约**：
   - `shell`：`TabGroup`（`onActiveIdChange` 对称受控、`allowCloseLast`、单一 `+` 按钮/菜单、纯旋转加载层与单标签尾操作定制）、`PanelGroup`（`keepMounted` Portal 保活、五区方向罗盘停靠拖拽、手柄提示、纯旋转加载层与 `Undo/Redo`）、`Workbench`（`TabbedWorkbench` 与 `SidebarWorkbench` 均统一支持可折叠/可拖拽调尺寸 `sidebar` + `rightPanel` + 纵向 `bottomPanel` + `statusBar`，配套 40px 像素对齐 `WorkbenchPanel`、`WorkbenchStatusBar` 与 `useWorkbench()` 钩子，以及 `flat` 零缝对齐与 `framed` 统一浮卡双表面模式）、`Content`（右键菜单、四边贴边无白缝拖拽调尺寸、阴影层级、滚动边缘阴影、延时磨砂纯旋转加载层 `loadingContent`/`dropContent`、最大化与 OS 文件拖入）、`TreeView` 与 `TreePathBar`（虚拟化 WAI-ARIA 树、typeahead、多选、内联创建/重命名、HTML5 拖放，以及复用同一 `TreeNodeData` 模型的横向路径面包屑与层级树弹层）、`CommandPalette`（多页栈式模糊命令面板、底部作用域菜单栏 `scopes`/`footerEnd`、`Ctrl+Tab` 切换、`placement="bottom"` 底部停靠与 `inputPosition="bottom"` 底部输入，以及纯旋转无闪烁加载态）、`ChatThread`（精简组合式频道对话与评论双形态、快捷反应表情、线程回复、置顶、输入态与独立 `<ChatComposer>` 插槽）与 `Annotator`（`@jeryfan/kumi/annotator` 统一空间选区与标注器：磁吸点选 DOM / 开放 Shadow DOM / 同源 iframe / `regions` / `hitTest` 非 DOM 文件热区、`>= 6px` 自由拖拽拉框与 `[0..1]` 归一化坐标、可选点位图钉 `pin`、`↑/↓` 父子层级游走、零依赖选区内容与图像裁剪引擎 `capture`（挂载 `item.capture` 含 PNG `dataUrl`/`blob`/文本/HTML，支持自定义同步/异步截图钩子）、可选胶囊缩略图预览 `showCapturePreview` 与透传 `capturing` 的 `renderPopover` 自定义插槽）。
   - `viewers`：`FileViewer`（`toolbar?: boolean | 'default' | 'embedded'`、`renderToolbar`、`rail?: boolean` 统一轨道显隐、纯旋转加载指示、HTML5 严格防失步净化与 SVG 安全对象 URL 隔离，配套对称受控 `PdfViewer.defaultPage` / `SlidesViewer.slide`+`defaultSlide` / `SpreadsheetViewer.activeSheet`+`defaultActiveSheet`）、`LogViewer`（虚拟化变高日志流、自动跟底与级别/搜索过滤）、`JsonViewer`（独立结构化 JSON 树/源码浏览，并通过同域 `jsonViewerPlugin()` 深度接入 `FileViewer` 嵌入式工具栏）与 `TraceViewer`（层级执行链路瀑布流、关键路径高亮、小地图刷选缩放与 Span 详情抽屉）。
   - `editors`：`Canvas`（`@jeryfan/kumi/canvas` 纯净自由无限空间画布：便签/笔记/图片/链接/Frame 画板/自定义卡片、8 向自由缩放、6px 磁吸参考线、四边锚点自由连线、框选多选悬浮条、发送到 AI 结构化上下文及纯视口原语 `viewport.ts`）、`Workflow`（`@jeryfan/kumi/workflow` 独立工作流编排套件，纯净 `Workflow*` 公开导出且零原子控件与同步协议越界，底层复用 `canvas/viewport.ts`：`portLabels={false}` 贴边微刻度端口与行内分支端口、关联边选中高亮、`container` 子图容器独立双触发子节点选择器与自动向右避让兄弟节点、`WorkflowToolbar` 顶部悬浮编排工具栏、`WorkflowInputFieldEditor` 8 大字段类型弹窗 Schema 构建器与纯转换器、7 大领域无关内置节点配置器、`WorkflowNodeDrawer` / `WorkflowRunPanel` / `WorkflowChecklist` / `WorkflowEnvPanel` / `VariableInspector` 统一 `appearance="floating"` 悬浮面板与 `WorkflowTemplateEditor` 行内变量芯片）、`CodeEditor`（零依赖多语言语法高亮编辑器、行号/诊断槽位、Unicode 安全查找替换与纯函数 `tokenizeCode` / `highlightCodeToHtml`）、`MarkdownEditor`（零依赖 Write/Split/Preview 编辑器、工具栏、`/` 块命令菜单、大纲目录与可注入 `renderPreview`）与 `PropertyInspector`（`values`/`defaultValues`/`onValuesChange` 对称受控、Schema 驱动属性检视器、14 类控件含 `variable`/`template` 上游变量与模板插值、折叠分组、脏值重置、数字拖拽 scrub 与事务回调）。
   - `ai`：`PromptComposer`（`layout="expanded" | "compact" | "auto"` 移动端单行胶囊 ↔ 桌面多行圆角展开、录音红点与计时、引用预览条、`+` 动作菜单、内建模型选择器与 `/`·`@` Combobox）、`MessageBubble`（独立消息气泡，精雕明暗立体边界、图文/文件卡片、微信/企微式引用回复与跳转、连续气泡圆角分组及原地无边框悬浮卡行内编辑重发）、`AgentProcessTimeline`（无框实时执行流时间线与卡片双视图，原生覆盖 `thinking` 实时微光折叠预览、`tool` 并发调用、`mcp` Server 命名空间、`subagent` 嵌套子步骤、`status` 里程碑及 `turnActive` 守卫与完成态自动折叠，不含审批流）、`AgentThread`、`ReasoningBlock` 与 `ToolCallCard`。
7. **RSC `'use client'` 边界**：纯工具、主题、Node 与 Worker 子路径统一登记在 `scripts/non-client-modules.mjs`（`NON_CLIENT_MODULES`），确保零客户端运行时且不输出 `'use client'`。
