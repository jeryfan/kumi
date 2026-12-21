# `FileViewer` 通用文件预览体系规划

- **组件名**：`FileViewer`（及配套独立格式预览组件与插件矩阵）
- **公开子路径**：
  - 核心壳与共享原语（零 optional peer）：
    - `@jeryfan/kumi/viewer`（`FileViewer`、`createViewerRegistry`、共享工具栏/舞台/查找/灯箱原语、Lifecycle Hooks 及 4 个零依赖内置格式插件）
    - `@jeryfan/kumi/viewer/sanitize`（Server-Safe 共享消毒原语：Phase 1 交付 `isSafeViewerUrl`，Phase 2 补齐白名单 HTML 解析器 `sanitizeHtml` / `sanitizeMarkdownHtml`）
    - `@jeryfan/kumi/viewer.css`（与下方分格式样式一同聚合进 `@jeryfan/kumi/styles.css`）
  - 按需扩展格式子路径（独立声明 optional peer，均同时导出独立组件与插件工厂，并附对应按需 `.css`）：
    - `@jeryfan/kumi/markdown`、`@jeryfan/kumi/markdown.css`
    - `@jeryfan/kumi/mermaid`、`@jeryfan/kumi/mermaid.css`
    - `@jeryfan/kumi/notebook`、`@jeryfan/kumi/notebook.css`（零 optional peer）
    - `@jeryfan/kumi/pdf`、`@jeryfan/kumi/pdf.css`、`@jeryfan/kumi/pdf/vite`（Node Build 辅助）
    - `@jeryfan/kumi/docx`、`@jeryfan/kumi/docx.css`
    - `@jeryfan/kumi/slides`、`@jeryfan/kumi/slides.css`、`@jeryfan/kumi/slides/worker`（Web Worker）
    - `@jeryfan/kumi/spreadsheet`、`@jeryfan/kumi/spreadsheet.css`、`@jeryfan/kumi/spreadsheet/worker`（Web Worker）
    - `@jeryfan/kumi/archive`、`@jeryfan/kumi/archive.css`
- **归属领域**：`viewers`（各期落地时在 `scripts/check-boundaries.mjs` 的 `COMPONENT_DOMAINS` 登记对应组件目录为 `'viewers'`）
- **状态**：`Planned`
- **范围边界**：本体系聚焦**只读文件、富文本、图表、专业文档、办公套件与压缩包预览**；明确**暂不纳入** `diff` 对比视图、交互式终端/实时日志流、AI 会话/Agent 任务流与协同批注评审。
- **遵循约束**：[`AGENTS.md`](../../AGENTS.md)、[`docs/architecture/tech-stack.md`](../architecture/tech-stack.md)、[`docs/architecture/layering-and-api.md`](../architecture/layering-and-api.md)、[`docs/architecture/styling-and-theming.md`](../architecture/styling-and-theming.md)

---

## 1. 定位与双形态消费

文件预览是典型的**高状态复杂度、强安全边界、重资产治理**高阶能力——涉及多格式路由、缩放拖拽、页内查找、缩略图/大纲侧轨、Worker 离线解析、大文件门限与不可信内容沙箱，天然适合作为 `@jeryfan/kumi` 的独立 npm 能力持续演进。

体系同时提供**两种等价消费形态**，所有扩展格式共用同一套渲染内核：

| 消费形态                                | 典型用法                                                                                          | 适用场景                                                                                                                                                       |
| :-------------------------------------- | :------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **形态 A：统一分发壳 `<FileViewer />`** | `<FileViewer resource={resource} registry={viewerRegistry} />`                                    | 文件浏览器、`TabGroup` 预览标签、`PanelGroup` 伴生卡片——按 MIME、扩展名或自定义匹配器自动派发渲染器，统一承接工具栏、查找条、加载/错误/过大/不支持态与取消竞态 |
| **形态 B：独立格式组件**                | `<PdfViewer source={...} />`、`<MarkdownViewer source={...} />`、`<DocxViewer source={...} />` 等 | 宿主已知固定格式、不希望引入分发注册表，直接按子路径引入单一预览器（如 `@jeryfan/kumi/pdf`）并按需配置 `workerSrc` / 工具栏                                    |

每个扩展子路径均固定导出两项主入口：

- 独立组件：`<PdfViewer />`、`<DocxViewer />`、`<SlidesViewer />`、`<SpreadsheetViewer />`、`<MarkdownViewer />`、`<MermaidViewer />`、`<ArchiveViewer />`、`<NotebookViewer />`；
- 插件工厂：`pdfViewerPlugin(options)`、`docxViewerPlugin(options)`、`slidesViewerPlugin(options)`、`spreadsheetViewerPlugin(options)`、`markdownViewerPlugin(options)`、`mermaidViewerPlugin(options)`、`archiveViewerPlugin(options)`、`notebookViewerPlugin(options)`。

---

## 2. 架构边界、目录规划与 Optional Peer 隔离

严格遵守 `@jeryfan/kumi` 的 `L0 (utils / themes) → L1 (adapters / provider) → L2 (components/*)` 单向 DAG：

### 2.1 硬性隔离铁律与共享适配层前置项

1. **零跨领域耦合**：`viewers` 域绝不静态 `import` `shell` 域（`tab-group` / `panel-group`）；同属 `viewers` 域的格式插件仅允许单向引用 `src/components/viewer/` 的共享协议与舞台原语。
2. **零“子路径内部条件 optional peer”**：严禁在任何共享壳或单格式子路径内写可静态分析的 `import('optional-peer')`（未安装该 peer 的宿主在 Vite/Webpack/Turbopack 下仍会构建失败）。因此：
   - `@jeryfan/kumi/viewer` 与 `@jeryfan/kumi/notebook` 保持**零 optional peer**；
   - `@jeryfan/kumi/markdown` 仅依赖 `marked`（代码高亮与数学公式通过宿主回调 `highlightCode?` / `renderMath?` 注入，不在 `./markdown` 内引入 `highlight.js` / `katex` peer）；
   - 并在 `scripts/check-boundaries.mjs` 升级支持扫描动态 `ImportExpression`，机械拦截违规动态导入。
3. **Portal、弹层与基础控件收口在 `src/adapters/`**：`viewers` 目录严禁直接 `import @base-ui/*`；Phase 1 按需沉淀 `src/adapters/{Portal,DropdownMenu,ModalOverlay}.tsx`（见 [`docs/plans/README.md`](README.md)），并同步 `--kumi-z-modal: 40` 至 `tokens.css` / `tokens.ts`，确保 `LightboxOverlay` 内的焦点捕获、`Escape` 关闭与内部按钮 Tooltip 层级闭环。

### 2.2 `src/components/viewer/` 共享原语模块（按真实消费者分期落地）

- **Phase 1 随壳落地**：
  - **`ViewerToolbar`**：响应式预览工具栏，内置文件名/格式徽标、缩放与翻页区、自定义 `toolbarStart`/`toolbarEnd`，通过 `ResizeObserver` 在窄屏自动将溢出按钮收进 `DropdownMenu`。
  - **`ZoomableStage`**：通用缩放平移舞台（放大/缩小/适应宽度/适应页面/原始尺寸、滚轮与双指缩放、拖拽平移、旋转、`dir="rtl"` 兼容）。
  - **`ViewerFindBar`**：页内渐进查找浮条（关键词输入、大小写切换、上一处/下一处、命中计数 `3 / 12`、`Enter`/`Shift+Enter`/`Escape` 快捷键）。
  - **`LightboxOverlay`**：全屏沉浸式检视层（基于 `ModalOverlay` + `ZoomableStage`；`ModalOverlay` 封装 `@base-ui/react/dialog` 已自带 `Dialog.Portal`，无需再叠套 `Portal.tsx`）。
  - **`ViewerStateView`**：统一状态视图（Loading、Error + Retry、Too Large 体积超限提示与外部打开/下载入口、Unsupported 兜底下载卡片）。
- **按消费者延迟落地（消除 Phase 1 YAGNI）**：
  - **`ViewerOutlineRail`**（Phase 2 随 `MarkdownViewer` 落地，Phase 3 供 `PdfViewer` 书签复用）：可折叠目录大纲侧轨。
  - **`ViewerThumbnailRail`**（Phase 3 随 `PdfViewer` 落地，Phase 4 供 `SlidesViewer` 复用）：虚拟化分页缩略图侧轨。

### 2.3 子路径、样式与 Optional Peer 完整矩阵

| 子路径                             | 配套样式            | 运行环境    | Optional Peer Dependencies                        | 主导出（组件 + 插件工厂）                                                                                      | 计划分期  |
| :--------------------------------- | :------------------ | :---------- | :------------------------------------------------ | :------------------------------------------------------------------------------------------------------------- | :-------: |
| `@jeryfan/kumi/viewer`             | `./viewer.css`      | Client      | 无（零可选依赖）                                  | `FileViewer`、`createViewerRegistry`、共享原语、Hooks、`builtinViewerPlugins`（`text`/`image`/`media`/`html`） |  Phase 1  |
| `@jeryfan/kumi/viewer/sanitize`    | —                   | Server-Safe | 无（零可选依赖）                                  | `isSafeViewerUrl`（Phase 1）、`sanitizeHtml` / `sanitizeMarkdownHtml`（Phase 2）                               | Phase 1–2 |
| `@jeryfan/kumi/markdown`           | `./markdown.css`    | Client      | `marked`（高亮/数学走纯回调）                     | `MarkdownViewer`、`markdownViewerPlugin`                                                                       |  Phase 2  |
| `@jeryfan/kumi/mermaid`            | `./mermaid.css`     | Client      | `mermaid`                                         | `MermaidViewer`、`mermaidViewerPlugin`                                                                         |  Phase 2  |
| `@jeryfan/kumi/notebook`           | `./notebook.css`    | Client      | 无（Markdown/数学走纯回调）                       | `NotebookViewer`、`notebookViewerPlugin`                                                                       |  Phase 2  |
| `@jeryfan/kumi/pdf`                | `./pdf.css`         | Client      | `pdfjs-dist`                                      | `PdfViewer`、`pdfViewerPlugin`                                                                                 |  Phase 3  |
| `@jeryfan/kumi/pdf/vite`           | —                   | Node Build  | `vite`（按需）                                    | `kumiPdfAssetsPlugin`                                                                                          |  Phase 3  |
| `@jeryfan/kumi/docx`               | `./docx.css`        | Client      | `docx-preview`、`@zip.js/zip.js`                  | `DocxViewer`、`docxViewerPlugin`                                                                               |  Phase 3  |
| `@jeryfan/kumi/slides`             | `./slides.css`      | Client      | `@zip.js/zip.js`                                  | `SlidesViewer`、`slidesViewerPlugin`                                                                           |  Phase 4  |
| `@jeryfan/kumi/slides/worker`      | —                   | Web Worker  | `@zip.js/zip.js`                                  | `createSlidesWorkerHandler` / Worker 入口                                                                      |  Phase 4  |
| `@jeryfan/kumi/spreadsheet`        | `./spreadsheet.css` | Client      | `@zip.js/zip.js`（纯 ESM OOXML，不用 npm `xlsx`） | `SpreadsheetViewer`、`spreadsheetViewerPlugin`                                                                 |  Phase 4  |
| `@jeryfan/kumi/spreadsheet/worker` | —                   | Web Worker  | `@zip.js/zip.js`                                  | `createSpreadsheetWorkerHandler` / Worker 入口                                                                 |  Phase 4  |
| `@jeryfan/kumi/archive`            | `./archive.css`     | Client      | `@zip.js/zip.js`                                  | `ArchiveViewer`、`archiveViewerPlugin`                                                                         |  Phase 4  |

### 2.4 目录规划与构建 / TS / 门禁边界

```text
src/components/
├── viewer/                        # Phase 1：零依赖统一分发壳与共享原语
│   ├── index.ts                   # 显式具名导出（零 export *）
│   ├── types.ts                   # ViewerSource / ViewerResource / ViewerPlugin / Slots / Labels
│   ├── source.ts                  # source 解析、AbortController 竞态取消、maxBytes 预检与流式实测校验
│   ├── sanitize.ts                # Server-Safe 共享消毒原语（Phase 1: isSafeViewerUrl/静态链接改写；Phase 2: sanitizeHtml/sanitizeMarkdownHtml）
│   ├── xml.ts                     # Phase 4：纯 TS 流式 XML 分词/解析器（零 DOMParser 依赖，浏览器/Worker/Node 通用，拒绝 DOCTYPE/ENTITY）
│   ├── registry.ts                # createViewerRegistry（优先级匹配、MIME/扩展名解析）
│   ├── context.tsx                # 内部 ViewerContext + useViewerToolbarActions / useViewerStatus / useViewerFindMatch
│   ├── FileViewer.tsx             # 统一入口壳
│   ├── ViewerToolbar.tsx          # 响应式工具栏与溢出收折
│   ├── ZoomableStage.tsx          # 缩放平移舞台
│   ├── ViewerFindBar.tsx          # 页内查找条
│   ├── LightboxOverlay.tsx        # 全屏灯箱
│   ├── ViewerStateView.tsx        # Loading / Error / TooLarge / Unsupported
│   ├── ViewerOutlineRail.tsx      # Phase 2 随 MarkdownViewer 落地
│   ├── ViewerThumbnailRail.tsx    # Phase 3 随 PdfViewer 落地
│   ├── builtins/                  # 4 个零依赖内置格式插件
│   │   ├── TextViewer.tsx         # 纯文本 / JSON / 源码高亮回调挂点 / 行号与换行切换
│   │   ├── ImageViewer.tsx        # 位图与安全 SVG（<img> 隔离）+ 缩放/旋转/灯箱
│   │   ├── MediaViewer.tsx        # Audio / Video 原生播放器 + 元信息展示
│   │   └── HtmlViewer.tsx         # 默认 sandbox="" 沙箱 <iframe srcDoc> + 源码/渲染切换
│   └── viewer.css                 # @layer components.kumi
├── markdown/                      # Phase 2（单向复用 ../viewer/sanitize.ts）
├── mermaid/                       # Phase 2
├── notebook/                      # Phase 2（零 optional peer，单向复用 ../viewer/sanitize.ts）
├── pdf/                           # Phase 3（含 vite.ts Node 构建辅助入口）
├── docx/                          # Phase 3
├── slides/                        # Phase 4（parser.ts/handler.ts 运行时无关供单测，worker.ts 极薄入口）
├── spreadsheet/                   # Phase 4（parser.ts/handler.ts 运行时无关供单测，worker.ts 极薄入口）
└── archive/                       # Phase 4
```

**构建、TypeScript 与门禁精确同步清单**：

- **二级子路径 `tsconfig.app.json` 映射（严守 TS 单通配符规则）**：TypeScript `compilerOptions.paths` 每个模式键至多允许一个 `*`（写 `*/*` 会触发 `TS5061`）。将 `tsconfig.app.json` 现有通配扩展为 `"@jeryfan/kumi/*": ["./src/components/*/index.ts", "./src/components/*.ts"]`——单个 `*` 在 TS 中天然跨 `/` 匹配，可同时解析目录入口（`tab-group/dnd` → `index.ts`）与单文件二级入口（`viewer/sanitize.ts`、`pdf/vite.ts`、`slides/worker.ts`），保持单文件命名完全匹配 `scripts/check-boundaries.mjs` 的 `NODE_HELPER_FILE_RE`（`/^src\/components\/[^/]+\/(?:vite|assets)\.ts$/`）；产物声明路径为 `dist/components/pdf/vite.d.ts`（符合 `rootDir: "src"` 与 `B5-export-missing`）。二级子路径落地时同步更新 `docs/architecture/layering-and-api.md` 的扁平路径说明。
- **Node 与 WebWorker 类型严格隔离（`composite` 工程引用 + 运行时无关解析层）**：
  - **禁止单测直接导入 `worker.ts`**：将 PPTX/XLSX 的纯解析与消息处理逻辑收口在运行时无关的 `parser.ts` / `handler.ts`（零 `DedicatedWorkerGlobalScope` 全局，归 `tsconfig.json` 编译并由 Vitest 直接单测）；`worker.ts` 仅保留 ~10 行薄入口绑定 `self.addEventListener('message', ...)`，避免在 `tsconfig.test.json` 中因单测 `import` 把 `worker.ts` 拉入 `lib: ["DOM"]`；
  - `tsconfig.json`、`tsconfig.app.json` 与 `tsconfig.test.json` 均排除 `src/components/*/worker.ts`；`tsconfig.json` 与 `tsconfig.app.json` 同步排除 `src/components/*/vite.ts`；
  - **Phase 3**：新增 `tsconfig.node.json`（开启 `"composite": true`、独立 `tsBuildInfoFile`、`"references": [{ "path": "./tsconfig.json" }]`、引入 `node` 类型、`vite` 声明为 optional peer），在 `package.json` 的 `build` / `tsc` 脚本中改为 `tsc -b tsconfig.json tsconfig.node.json --force`，同步更新 `.githooks/pre-commit`（`tsc -b` 工程清单）与 `package.json#scripts.format`（将 `tsconfig.node.json` 纳入 `oxfmt`），并在 `verify-pack.mjs` 为 `@jeryfan/kumi/pdf/vite` 新增链接 `vite` + `@types/node` 的独立 Node 沙盒；
  - **Phase 4**：新增 `tsconfig.worker.json`（开启 `"composite": true`、独立 `tsBuildInfoFile`、`"references": [{ "path": "./tsconfig.json" }]`、`"lib": ["ES2023", "WebWorker"]`），同样追加至 `package.json` 的 `build`/`tsc`（保留 `--force`）、`.githooks/pre-commit` 与 `format` 清单，并在 `verify-pack.mjs` 纳入 Worker 沙盒校验；Worker 内 XML 解析统一使用零 `DOMParser` 依赖的纯 TS 流式解析器 `src/components/viewer/xml.ts`。
- **完整 `NON_CLIENT_MODULES` 清单与分期多沙盒门禁**：
  - 抽出 `vite.config.ts` 与 `verify-pack.mjs` 共享的 `NON_CLIENT_MODULES` 清单，按分期**完整**登记全部 4 个非客户端入口：`components/viewer/sanitize`（Phase 1）、`components/pdf/vite`（Phase 3）、`components/slides/worker` 与 `components/spreadsheet/worker`（Phase 4），确保 `create-vite-config.mjs` 不误注入 `'use client';` 且通过 RSC 门禁；
  - Phase 1 在 `verifyNodeEsmSmoke` 中实跑 `isSafeViewerUrl`，Phase 2 追加实跑 `sanitizeHtml` / `sanitizeMarkdownHtml` 并将 `verify-pack.mjs` 升级为双层沙盒（零 peer 核心矩阵 + 按插件装齐对应 peer 的独立沙盒）。

---

## 3. 统一数据输入、插件协议与 TypeScript API 契约

### 3.1 统一数据源与资源描述

所有预览器共享同一套判别联合数据源 `ViewerSource`，由壳层统一负责异步加载、字节上限预检与实测（`maxBytes`）以及快速切换时的 `AbortController` 竞态取消：

```ts
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type ViewerResolvedSource =
  /** 调用方自有 URL；若持有 Blob 希望由 FileViewer 管理 ObjectURL 生命周期，请直接传 kind: 'blob'（避免 React 19 StrictMode 双挂载误释放） */
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'bytes'; readonly bytes: Uint8Array | ArrayBuffer }
  | { readonly kind: 'blob'; readonly blob: Blob }

export type ViewerSource =
  | ViewerResolvedSource
  | {
      readonly kind: 'loader'
      readonly load: (signal: AbortSignal) => Promise<ViewerResolvedSource>
    }

export interface ViewerResource {
  readonly id?: string
  readonly name: string
  readonly mimeType?: string
  readonly extension?: string
  readonly size?: number
  readonly source: ViewerSource
  readonly meta?: Readonly<Record<string, unknown>>
}

export type ViewerStatus = 'idle' | 'loading' | 'ready' | 'error' | 'too-large' | 'unsupported'
```

### 3.2 插件协议、生命周期 Hooks 与注册表

插件在渲染组件内通过声明式 Hooks（`useViewerToolbarActions`、`useViewerStatus`）向壳层同步工具栏动作与状态，内部经 `useEffect` 生命周期注册与自动清理，**严禁在 `render()` 阶段调用命令式 `setState`**：

```ts
export interface ViewerCapabilities {
  readonly zoom?: boolean
  readonly rotate?: boolean
  readonly find?: boolean
  readonly outline?: boolean
  readonly thumbnails?: boolean
  readonly fullscreen?: boolean
  readonly sourceToggle?: boolean
}

export interface ViewerToolbarAction {
  readonly id: string
  readonly label: string
  readonly icon?: ReactNode
  readonly active?: boolean
  readonly disabled?: boolean
  readonly priority?: 'primary' | 'overflow'
  readonly onSelect: () => void
}

export interface ViewerRenderContext {
  readonly resource: ViewerResource
  readonly resolvedSource: ViewerResolvedSource
  readonly zoom: number
  readonly setZoom: (next: number) => void
  readonly findOpen: boolean
  readonly findQuery: string
  readonly findCaseSensitive: boolean
  readonly onOpenResource?: (resource: ViewerResource) => void
  readonly labels: FileViewerLabels
  readonly unstyled: boolean
}

export interface ViewerFindMatchReport {
  readonly currentIndex: number
  readonly totalMatches: number
  readonly onNext?: () => void
  readonly onPrevious?: () => void
}

export declare function useViewerToolbarActions(actions: readonly ViewerToolbarAction[]): void
export declare function useViewerStatus(status: ViewerStatus, error?: Error): void
export declare function useViewerFindMatch(report: ViewerFindMatchReport | null): void

export interface ViewerPlugin {
  readonly id: string
  readonly priority?: number
  readonly capabilities?: ViewerCapabilities
  readonly maxBytes?: number
  /** 挂载瞬间的初始状态（如 PDF/DOCX/Worker 插件设为 'loading'，杜绝阶段 1→阶段 2 间 1 帧 ready 闪烁） */
  readonly initialStatus?: 'loading' | 'ready'
  readonly canHandle: (resource: ViewerResource) => boolean
  readonly render: (ctx: ViewerRenderContext) => ReactNode
}

export interface ViewerRegistry {
  use(plugin: ViewerPlugin | readonly ViewerPlugin[]): ViewerRegistry
  resolve(resource: ViewerResource): ViewerPlugin | null
  list(): readonly ViewerPlugin[]
}
```

- `createViewerRegistry()` 返回链式可组合注册表；匹配时按 `priority` 降序、同优先级按后注册覆盖先注册。
- 未传 `registry` 时，`<FileViewer />` 默认启用 `builtinViewerPlugins()`（`text` / `image` / `media` / `html`）。

### 3.3 `FileViewerProps`、7 个结构性槽位与样式契约

```ts
export type FileViewerSlot = 'root' | 'toolbar' | 'findBar' | 'rail' | 'stage' | 'state' | 'empty'

export type FileViewerClassNames = Partial<Record<FileViewerSlot, string>>

export interface FileViewerLabels {
  readonly toolbar: string
  readonly loading: string
  readonly retry: string
  readonly download: string
  readonly zoomIn: string
  readonly zoomOut: string
  readonly fitWidth: string
  readonly fitPage: string
  readonly actualSize: string
  readonly rotateClockwise: string
  readonly fullscreen: string
  readonly exitFullscreen: string
  readonly find: string
  readonly findPlaceholder: string
  readonly findPrevious: string
  readonly findNext: string
  readonly closeFind: string
  readonly toggleOutline: string
  readonly toggleThumbnails: string
  readonly moreActions: string
  readonly unsupportedTitle: string
  readonly unsupportedDescription: string
  readonly tooLargeTitle: string
  readonly tooLargeDescription: (sizeText: string, limitText: string) => string
  readonly errorTitle: string
}

export interface FileViewerProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'resource'
> {
  readonly resource?: ViewerResource | null
  readonly registry?: ViewerRegistry
  readonly zoom?: number
  readonly defaultZoom?: number
  readonly onZoomChange?: (zoom: number) => void
  /** 只读状态输出，供外层 TabGroup / PanelGroup 同步标题栏微指示 */
  readonly onStatusChange?: (status: ViewerStatus, error?: Error) => void
  /** 是否显示工具栏（默认 true，避免 hideToolbar={false} 双重否定） */
  readonly toolbar?: boolean
  readonly toolbarStart?: ReactNode
  readonly toolbarEnd?: ReactNode
  readonly maxBytes?: number
  readonly onDownload?: (resource: ViewerResource) => void
  readonly onOpenResource?: (resource: ViewerResource) => void
  readonly emptyState?: ReactNode
  readonly renderLoading?: (resource: ViewerResource) => ReactNode
  readonly renderError?: (error: Error, retry: () => void) => ReactNode
  readonly renderUnsupported?: (resource: ViewerResource) => ReactNode
  readonly labels?: Partial<FileViewerLabels>
  readonly unstyled?: boolean
  readonly classNames?: FileViewerClassNames
  readonly ref?: Ref<HTMLDivElement>
}

/** 8 个独立格式预览组件（<PdfViewer>/<MarkdownViewer>/<DocxViewer> 等）共同遵循的基础 Props 契约 */
export interface StandaloneViewerProps extends Omit<
  FileViewerProps,
  'resource' | 'registry' | 'renderUnsupported'
> {
  readonly source: ViewerSource
  readonly name?: string
  readonly size?: number
}
```

**两阶段 Loading 契约（防插件自驱加载时卸载死锁与 1 帧闪烁）**：

- **阶段 1（`resource.source` 尚未解析完成、`resolvedSource` 尚不存在）**：插件尚未挂载，壳层直接在舞台区渲染 `renderLoading?.(resource)` 或内置 `ViewerStateView`（配合常驻 `role="status"` + `aria-live="polite"` 区域与舞台 `aria-busy="true"`）。
- **阶段 2（插件已挂载，且通过 `initialStatus: 'loading'` 或 `useViewerStatus('loading')` 报告异步解析中，如 PDF / DOCX / Worker）**：插件可在定义上声明 `initialStatus: 'loading'` 避免阶段 1 → 阶段 2 切换时的 1 帧 `loading → ready → loading` 闪烁（每次 `resource` 或 `attemptKey` 变更时重置为插件初始态）；且**严禁卸载已挂载的插件**（否则插件清理触发 `AbortController.abort()` / `worker.terminate()` 导致永久死锁）。壳层必须将插件保持挂载在同级 `<div inert>` 中，并在兄弟覆层渲染 `renderLoading` / `ViewerStateView`（纯 CSS 基线 `opacity: 1` + `animation-fill-mode: backwards` 渐入，`prefers-reduced-motion: reduce` 下同时设置 `animation-duration: 0.01ms; animation-delay: 0ms;`），舞台挂 `aria-busy="true"`。
- **失败重试（`retry()`）**：当阶段 1 或阶段 2 报告 `error` 时，调用 `retry()` 递增内部 `attemptKey`，干净重跑 `source.load` 或重挂插件。

**样式契约**：

- 公开 `classNames` 收口为 7 个核心结构槽位，工具栏分段（`toolbar-start`/`toolbar-center`/`toolbar-end`/`title`/`badge`）与各状态视图挂稳定 `data-slot="..."` 属性；
- 全部样式置于 `@layer components.kumi`，零 `!important`，全量消费 `--kumi-*` 变量；
- `<FileViewer>` 及全部独立格式组件根节点在 `!unstyled` 时统一输出 `data-kumi-scope=""`。

---

## 4. 与 `TabGroup` 的解耦集成范式

`TabGroup`（`shell` 域）与 `FileViewer`（`viewers` 域）完全正交、互不静态依赖。`TabTypeDefinition.render` 直接通过 `ctx.controller` 驱动打开新标签（零循环类型推导），且外层 `TabGroup` 默认 `loadingOverlay={false}`——`FileViewer` 自己渲染内容区加载视图，仅通过 `onStatusChange` 同步外层标签栏微指示，**天然零双层 Loading**：

```tsx
import {
  TabGroup,
  createTabController,
  createTabRegistry,
  type TabStatus
} from '@jeryfan/kumi/tab-group'
import {
  FileViewer,
  builtinViewerPlugins,
  createViewerRegistry,
  type ViewerResource,
  type ViewerStatus
} from '@jeryfan/kumi/viewer'
import { markdownViewerPlugin } from '@jeryfan/kumi/markdown'
import { pdfViewerPlugin } from '@jeryfan/kumi/pdf'
import { archiveViewerPlugin } from '@jeryfan/kumi/archive'

const viewerRegistry = createViewerRegistry()
  .use(builtinViewerPlugins())
  .use(markdownViewerPlugin())
  .use(pdfViewerPlugin({ workerSrc: '/assets/pdf.worker.min.mjs', cMapUrl: '/assets/cmaps/' }))
  .use(archiveViewerPlugin())

function mapViewerStatusToTabStatus(status: ViewerStatus): TabStatus {
  if (status === 'loading') return 'loading'
  if (status === 'error') return 'error'
  return 'idle'
}

interface WorkbenchTabMap {
  file: { resource: ViewerResource }
  settings: { section: string }
}

const tabRegistry = createTabRegistry<WorkbenchTabMap>()
  .register('file', {
    title: ({ resource }) => resource.name,
    dedupeKey: ({ resource }) => resource.id ?? resource.name,
    render: ({ tab, actions, controller }) => (
      <FileViewer
        resource={tab.params.resource}
        registry={viewerRegistry}
        onStatusChange={(status) => actions.setStatus(mapViewerStatusToTabStatus(status))}
        onOpenResource={(child) =>
          controller.open({ type: 'file', params: { resource: child }, preview: true })
        }
      />
    )
  })
  .register('settings', {
    title: 'Settings',
    dedupeKey: () => 'settings',
    render: ({ tab }) => <SettingsPage section={tab.params.section} />
  })

const tabController = createTabController({ registry: tabRegistry })

export function WorkbenchTabs() {
  return <TabGroup controller={tabController} variant="pill" />
}
```

---

## 5. 离线资产策略与纵深安全基线

### 5.1 Bundler-Agnostic 离线资产策略（零默认 CDN）

- 核心组件与插件严禁写死 Vite 专有语法（`?worker`、`?url`），也不得默认向公网 CDN 发请求（确保内网、桌面端与严格 CSP 环境可用）。
- 全部 Worker / WASM / CMap / 标准字体资产统一经配置注入：`workerSrc?: string | (() => Worker)`、`assetsBaseUrl?: string`、`cMapUrl?: string`、`standardFontDataUrl?: string`。
- Vite 用户可按需启用 `@jeryfan/kumi/pdf/vite`（`kumiPdfAssetsPlugin()`）在开发与构建期自动拷贝 `pdfjs-dist` 静态资产。

### 5.2 各格式安全与运行时不变量

| 风险面                                                        | 强制防线                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| :------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`HtmlViewer`（不可信 HTML）**                               | 按 `allowScripts?: boolean`（默认 `false`）明确分叉且**永久禁止**同时出现 `allow-same-origin` 与 `allow-scripts`：**① 默认静态模式（`allowScripts: false`）**：`<iframe sandbox="" referrerPolicy="no-referrer" srcDoc={...} />` + 静态 CSP `default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none';`；因主流浏览器未实现 `navigate-to`，在写入 `srcDoc` 前经 `sanitize.ts` 对 `<a href>` / `<area href>` 做静态链接策略处理（保留页内 `#` 锚点，阻断静默外网导航），且不依赖失效的 `postMessage` 脚本。**② 显式交互模式（`allowScripts: true`）**：`<iframe sandbox="allow-scripts" referrerPolicy="no-referrer" />` + CSP 放开 `script-src 'unsafe-inline'` 并挂载 `postMessage` 外链桥接（父窗严格校验 `event.source === iframe.contentWindow` 并经 `isSafeViewerUrl` 过滤）。 |
| **`MarkdownViewer` 与 `./viewer/sanitize`**                   | Server-Safe 消毒器（`src/components/viewer/sanitize.ts`，由 `HtmlViewer`/`MarkdownViewer`/`NotebookViewer` 单向复用）明确锁定安全边界：**扁平安全标签白名单 + 彻底丢弃注释与 `<script>/<style>/<svg>/<math>/<noscript>/<template>/<xmp>/<iframe>` 及其内容体 + 基于解析 Token 重新序列化并转义全部文本与属性**（不试图手写完整 HTML5 树构建器以规避 mXSS）；`isSafeViewerUrl` 先剔除 ASCII 控制字符并解码实体，拒绝协议相对 `//`、`\\`、`/\\`，按 RFC 3986 放行首个 `/`/`?`/`#` 前不含 `:` 的相对路径（涵盖 `../a.md`、`images/foo.png`、`/docs/a`）以及 `http:`/`https:`/`mailto:`/`tel:` 与位图 `data:image/{png,jpeg,webp,gif}`，严格拦截 `javascript:`/`vbscript:`/`data:text/html`/`data:image/svg+xml`。                                                                                                                     |
| **`NotebookViewer`**                                          | `text/html` 输出强制经 `../viewer/sanitize` 的 `sanitizeHtml` 消毒；`image/svg+xml` 输出强制经 `<img>` 隔离渲染，不内联插入 DOM。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **`MermaidViewer`**                                           | 强制 `securityLevel: 'strict'`，禁止 `eval` / `new Function`；使用**模块级串行渲染队列**包裹 `mermaid.initialize({ securityLevel: 'strict', theme }) + mermaid.render(...)` 避免亮/暗双实例并发覆盖全局配置；将 React 19 `useId()` 产出的 `«r0»` / `:` 字符清洗为 `[a-zA-Z0-9_-]` 再传给 `mermaid.render`（防 `querySelector` 抛 `DOMException`）；挂载前消毒 SVG，剥离 `<script>`、`foreignObject` 可执行标签、`<a href>`/`<a xlink:href>`、裸 `href`、`on*` 事件属性、`<use>`、`<animate>`、`<set>` 与危险 `<style>`。                                                                                                                                                                                                                                                                                                           |
| **SVG 图片（`ImageViewer`）**                                 | 默认通过 `<img src={objectUrl} />` 隔离渲染而非内联 DOM；`FileViewer` 仅创建并释放自己由 `Blob` / `bytes` 生成的内部 ObjectURL，严禁在 StrictMode 下误释放调用方 URL。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **ZIP 家族（`Docx` / `Slides` / `Spreadsheet` / `Archive`）** | 1) 在**流式解压过程中实时计量** `maxUncompressedBytes`、`maxCompressionRatio` 与 `maxEntryCount`（绝不轻信可伪造的 ZIP 中央目录头）；2) 严格拦截 Zip-Slip（含 `..`、绝对路径、UNC 路径、`\0` 字节）；3) 纯 TS 流式 XML 解析器 `src/components/viewer/xml.ts` 在分词层直接拒绝 `<!DOCTYPE` / `<!ENTITY`（防 Billion Laughs 实体膨胀且零 `DOMParser` 依赖）；4) `DocxViewer` 在**流式 ZIP 预检阶段**过滤 `word/_rels/*.rels` 中的 `TargetMode="External"` 外部图片关系（在挂入 DOM 前即阻断追踪像素请求），并将 `docx-preview` 运行时注入的 `<style>` 隔离在 **Shadow DOM** 内（通过继承 Light DOM 的 `--kumi-*` 变量对齐主题）；5) `SpreadsheetViewer` 基于 `@zip.js/zip.js` + `xml.ts` 实现纯 ESM OOXML 解析并使用 `Object.create(null)` / `Map` 存储表名与单元格（**不引入存在未修补高危 CVE 的 npm `xlsx`**）。                  |
| **并发竞态、Worker 与大文件门限**                             | `maxBytes` 同时校验可选预检字段 `resource.size` 与**实际解析后的真实字节长度**（拉取 `kind: 'url'` 时经 `response.body.getReader()` 流式计字节，超限立即 `abort()` 防伪造/缺失 `Content-Length` OOM；以及 `bytes.byteLength` / `blob.size` / UTF-8 编码长度）；`resource` 切换或卸载时立即 `AbortController.abort()`，对同步 CPU 解析中的 Web Worker 直接调用 `worker.terminate()`；向 Worker 传输二进制前按类型安全拷贝（`bytes instanceof ArrayBuffer ? bytes.slice(0) : bytes.slice().buffer`），绝不转移并 neuter 调用方持有的 `ArrayBuffer`。                                                                                                                                                                                                                                                                                 |

---

## 6. 完整 4 期实施路线图与每期验收标准

### Phase 1 — 零依赖分发壳、共享舞台与 4 个内置格式（零新增依赖）

- **交付文件**：`src/components/viewer/{index.ts,types.ts,source.ts,sanitize.ts,registry.ts,context.tsx,FileViewer.tsx,ViewerToolbar.tsx,ZoomableStage.tsx,ViewerFindBar.tsx,LightboxOverlay.tsx,ViewerStateView.tsx,viewer.css}`、`src/components/viewer/builtins/{TextViewer.tsx,ImageViewer.tsx,MediaViewer.tsx,HtmlViewer.tsx}` 及测试；按需沉淀 `src/adapters/{Portal,DropdownMenu,ModalOverlay}.tsx` 并同步 `--kumi-z-modal: 40`；同步 `package.json#exports`（含 `./viewer/sanitize`）、`tsconfig.app.json` 单通配双解析路径、共享 `NON_CLIENT_MODULES` 清单与 `verifyNodeEsmSmoke`（实跑 `isSafeViewerUrl`）、`src/styles.css`、`scripts/check-boundaries.mjs`、`playground/`。
- **交付能力**：
  - `FileViewer` 统一壳、`createViewerRegistry`、`ViewerSource`（含 `loader` + `AbortController` 竞态取消 + `maxBytes` 预检与实测）、`useViewerToolbarActions` / `useViewerStatus` / `useViewerFindMatch`、两阶段 Loading（含阶段 2 同级 `inert` 保活防卸载死锁与 `renderLoading` 自定义加载视图）、Server-Safe `@jeryfan/kumi/viewer/sanitize`（`isSafeViewerUrl`）。
  - 共享原语：`ViewerToolbar` 响应式溢出收折、`ZoomableStage`、`ViewerFindBar`、`LightboxOverlay`、`ViewerStateView`。
  - 4 个零依赖内置格式：`TextViewer`（行号、自动换行、页内查找、大文本截断提示）、`ImageViewer`（缩放、旋转、网格透明底、灯箱、SVG `<img>` 隔离）、`MediaViewer`（音频/视频）、`HtmlViewer`（默认 `sandbox=""` 沙箱 `<iframe srcDoc>` + 源码/预览切换）。
  - Playground 新增独立预览演示页及与 `TabGroup` 联动的双注册表集成示例。
- **验收标准（DoD）**：
  - 单测覆盖：注册表优先级匹配、快速切换 `resource` 取消前序 `loader`、`maxBytes` 预检与真实字节长度双重拦截、`HtmlViewer` 默认 `sandbox=""` 且禁 `allow-same-origin`、`renderLoading` 渲染、无 `<KumiProvider>` 独立渲染（含 `data-kumi-scope`）、`unstyled` + 7 个 `FileViewerSlot`、`LightboxOverlay` 焦点捕获及嵌套暗色主题继承。
  - `pnpm run check`、`pnpm run verify:pack`（零 optional peer 三模式严格 TS）、`pnpm run playground:build` 全部通过。

### Phase 2 — 富文本、图表、Notebook 与多沙盒发包门禁升级（Optional Peers：`marked` / `mermaid`）

- **交付文件**：`src/components/markdown/`（含 `markdown.css`）、`src/components/mermaid/`、`src/components/notebook/`、`src/components/viewer/ViewerOutlineRail.tsx`，扩展 `src/components/viewer/sanitize.ts`（新增白名单 HTML 解析器 `sanitizeHtml` / `sanitizeMarkdownHtml`）及测试；升级 `scripts/check-boundaries.mjs`（补扫动态 `ImportExpression`）、`scripts/verify-pack.mjs`（升级双层多沙盒校验并在 `verifyNodeEsmSmoke` 中实跑 `sanitizeHtml` / `sanitizeMarkdownHtml`）；更新 `package.json`。
- **交付能力**：
  - `@jeryfan/kumi/markdown`（单向复用 `../viewer/sanitize.ts` 白名单 HTML 解析器）：GFM 表格/任务列表/脚注、标题锚点自动联动 `ViewerOutlineRail`、纯回调式代码高亮（`highlightCode?`）与数学公式（`renderMath?`）及自定义代码块钩子（宿主可委托 `mermaid` 块给 `MermaidViewer`）。
  - `@jeryfan/kumi/mermaid`：严格安全模式渲染、防并发初始化竞态、实例唯一 SVG ID、SVG 消毒、`ZoomableStage` 缩放与灯箱、图表/源码切换。
  - `@jeryfan/kumi/notebook`（零 optional peer，单向复用 `../viewer/sanitize.ts`）：`.ipynb` JSON 解析、Markdown/Code Cell 渲染、`text/html` 经 `sanitizeHtml` 消毒、`image/svg+xml` 经 `<img>` 隔离、纯回调接入外部 Markdown/数学公式渲染器。
- **验收标准（DoD）**：
  - `sanitize.test.ts` 覆盖 mXSS 向量与 URL 协议白名单，且 `@jeryfan/kumi/viewer/sanitize` 在 `verifyNodeEsmSmoke` 纯 Node ESM 中实际执行通过（零 DOM 依赖、无 `'use client'`）。
  - 未安装 `marked`/`mermaid` 的宿主引入 `@jeryfan/kumi/viewer` 与 `@jeryfan/kumi/notebook` 严格通过 `verify:pack` 零 peer TS 矩阵；安装对应 peer 的沙盒通过 `markdown`/`mermaid` 校验；`pnpm run check` 与 `pnpm run playground:build` 全绿。

### Phase 3 — 专业文档与离线构建辅助（Optional Peers：`pdfjs-dist` / `docx-preview` / `@zip.js/zip.js` / `vite`）

- **交付文件**：`src/components/pdf/{index.ts,PdfViewer.tsx,plugin.ts,vite.ts,pdf.css}`、`src/components/docx/{index.ts,DocxViewer.tsx,plugin.ts,docx.css}`、`src/components/viewer/ViewerThumbnailRail.tsx`、`tsconfig.node.json`（`composite: true` + `references`）及测试；更新 `package.json`（`exports`、`optional peerDependencies`、`format` 清单及 `build`/`tsc` 使用 `tsc -b tsconfig.json tsconfig.node.json --force`）、`.githooks/pre-commit`、`tsconfig.json` 与 `tsconfig.app.json`（排除 `*/vite.ts`），并在共享 `NON_CLIENT_MODULES` 登记 `components/pdf/vite` 及在 `scripts/verify-pack.mjs` 为 `@jeryfan/kumi/pdf/vite` 新增独立 Node 沙盒（链接 `vite` + `@types/node`）。
- **交付能力**：
  - `@jeryfan/kumi/pdf`：虚拟化多页 Canvas + 文本选择层、页码跳转、`ViewerFindBar` 跨页检索、`ViewerThumbnailRail` 缩略图与 `ViewerOutlineRail` 书签、`ZoomableStage` 缩放/旋转、全配置 `workerSrc` / `cMapUrl` / `standardFontDataUrl`。
  - `@jeryfan/kumi/pdf/vite`：Vite 零配置静态资产复制插件，经独立 `tsconfig.node.json` 输出 `dist/components/pdf/vite.d.ts`，确保浏览器端 `.d.ts` 零 `/// <reference types="node" />`。
  - `@jeryfan/kumi/docx`：流式 ZIP 炸弹与 XML 实体预检 + `docx-preview` 渲染 + **Shadow DOM** 样式隔离（剥离远程追踪图）+ `ZoomableStage` 与页内查找。
- **验收标准（DoD）**：
  - `dist/components/pdf/vite.d.ts` 与浏览器 `.d.ts` 类型边界完全隔离；PDF Worker 缺失或路径无效时显式进入 `error` 状态并给出可操作提示（严禁静默降级或自动请求公网 CDN）。
  - DOCX 流式 ZIP 炸弹、XML 实体、Zip-Slip 与 Shadow DOM 隔离测试通过；`pnpm run check`、`pnpm run verify:pack`、`pnpm run playground:build` 全绿。

### Phase 4 — 办公套件 Worker、压缩包与全量多沙盒发包验收（Optional Peer：`@zip.js/zip.js`）

- **交付文件**：`src/components/viewer/xml.ts`、`src/components/slides/{index.ts,SlidesViewer.tsx,plugin.ts,parser.ts,handler.ts,worker.ts,slides.css}`、`src/components/spreadsheet/{index.ts,SpreadsheetViewer.tsx,plugin.ts,parser.ts,handler.ts,worker.ts,spreadsheet.css}`、`src/components/archive/{index.ts,ArchiveViewer.tsx,plugin.ts,archive.css}`、`tsconfig.worker.json`（`composite: true` + `references`）及测试；在 `tsconfig.json`、`tsconfig.app.json` 与 `tsconfig.test.json` 排除 `*/worker.ts`（单测只导入 `parser.ts` / `handler.ts`），在 `package.json` 的 `build`/`tsc`/`format`、`.githooks/pre-commit`、共享 `NON_CLIENT_MODULES`（登记 `components/slides/worker` 与 `components/spreadsheet/worker`）及 `verify-pack.mjs` Worker 沙盒完成同步。
- **交付能力**：
  - `@jeryfan/kumi/slides` + `@jeryfan/kumi/slides/worker`：基于 `@zip.js/zip.js` + `xml.ts` 的 PPTX 离线 Web Worker 解析（取消时 `worker.terminate()`、按类型安全拷贝缓冲区不 neuter 原数组），**明确限定预览范围为结构化文本、图片、基础表格与演讲者备注**（显式排除动画、SmartArt 与复杂矢量图表），搭配 `ViewerThumbnailRail` 缩略图与全屏演示模式。
  - `@jeryfan/kumi/spreadsheet` + `@jeryfan/kumi/spreadsheet/worker`：基于 `@zip.js/zip.js` 的纯 ESM OOXML（XLSX）与 CSV/TSV 离线 Web Worker 解析（无 npm `xlsx` CVE 风险、`Object.create(null)`/`Map` 防原型污染）、虚拟化二维网格、多 Sheet 切换、`ViewerFindBar` 单元格查找与列宽自适应。
  - `@jeryfan/kumi/archive`：ZIP 目录树浏览器（流式压缩率/字节/条目上限 + Zip-Slip 拦截），点击文件条目按需解压单文件并通过 `onOpenResource` 交由外层 `FileViewer`、`TabGroup` 或 `PanelGroup` 预览。
- **验收标准（DoD）**：
  - Worker 终止取消、输入缓冲区不 neuter、流式 ZIP 炸弹/Zip-Slip/XML 实体拦截、大表格虚拟滚动与 `ArchiveViewer → onOpenResource → TabGroup/PanelGroup` 端到端单测全绿。
  - 全部 4 期完成后更新 `docs/plans/viewer.md` 状态为 `Shipped`，并将最终落地的二级子路径矩阵、Node/Worker 类型边界与多沙盒发包机制同步回 `docs/architecture/`；`pnpm run check`、`pnpm run verify:pack`、`pnpm run playground:build` 全部通过。
