# `@jeryfan/kumi`

开箱即用的高阶 React 19 工作台、全格式文件预览、视觉标注、自由画布、工作流编排与 AI 交互组件库：覆盖 **Workbench / 多标签 / 分屏停靠 / 虚拟树 / 命令面板 / 元素点选器**、**离线全格式预览 / 视觉图片标注 / 虚拟日志流 / JSON 浏览器 / 链路瀑布图**、**自由空间画布 `Canvas` / 独立工作流编排 `Workflow` / 代码与 Markdown 编辑器**与 **Agent 对话套件**，不重复造 `Button`、`Input` 或 `Menu`。

- **在线体验 Playground**：https://jeryfan.github.io/kumi/
- **React 19 原生**：纯 ESM、完整 TypeScript 严格类型（`Node16` / `NodeNext` / `Bundler`）、RSC `'use client'` 边界隔离。
- **零侵入样式**：所有默认样式运行在 CSS `@layer` 中，零 `!important`、零全局元素重置，支持无 `<KumiProvider>` 独立渲染、暗色模式、RTL、Tailwind CSS v4 与 `.kumi-shadcn-bridge`。
- **底层隔离**：第三方无头原语（`@base-ui/react`）完全封装在私有适配器层，绝不泄漏到公开类型或业务代码中。

---

## 安装

```bash
pnpm add @jeryfan/kumi react react-dom
```

按需安装可选 peer 依赖（**24 个核心子路径零可选依赖即可开箱运行**，包括 `TabGroup`、`PanelGroup`、`Workbench`、`Content`、`TreeView`、`CommandPalette`、`ChatThread`、`ElementPicker`、`FileViewer` 内置预览、`NotebookViewer`、`LogViewer`、`JsonViewer`、`TraceViewer`、`ImageAnnotator`、`Canvas`、`Workflow`、`CodeEditor`、`MarkdownEditor`、`PropertyInspector`、`AI Suite` 与 `viewer/sanitize`）：

| 功能子路径                                               | 需安装的可选 Peer 依赖                                   |
| :------------------------------------------------------- | :------------------------------------------------------- |
| `@jeryfan/kumi/tab-group/dnd`                            | `@dnd-kit/core` `@dnd-kit/sortable` `@dnd-kit/utilities` |
| `@jeryfan/kumi/markdown`                                 | `marked`                                                 |
| `@jeryfan/kumi/mermaid`                                  | `mermaid`                                                |
| `@jeryfan/kumi/pdf`（含 `./pdf/vite`）                   | `pdfjs-dist`（Vite 插件需 `vite`）                       |
| `@jeryfan/kumi/docx`                                     | `docx-preview` `@zip.js/zip.js`                          |
| `@jeryfan/kumi/slides`（含 `./slides/worker`）           | `@zip.js/zip.js`                                         |
| `@jeryfan/kumi/spreadsheet`（含 `./spreadsheet/worker`） | `@zip.js/zip.js`                                         |
| `@jeryfan/kumi/archive`                                  | `@zip.js/zip.js`                                         |

---

## 样式与主题接入

### 1. 标准项目（开箱全量样式）

```tsx
import '@jeryfan/kumi/styles.css'
import { KumiProvider } from '@jeryfan/kumi'
import {
  createCustomThemeOverrides,
  createThemePreset,
  createThemeVariables,
  getThemePresetVariables
} from '@jeryfan/kumi/themes'

// 直接使用内置 9 套双模式调色板，或基于任意预设派生自定义命名主题
const studioPreset = createThemePreset({
  id: 'studio-cobalt',
  name: 'Studio Cobalt',
  extends: 'warm-paper',
  accent: '#2563eb'
})
const presetVars = getThemePresetVariables(studioPreset, 'light')
const customVars = createThemeVariables(
  createCustomThemeOverrides({ mode: 'light', accent: '#2563eb', radius: 'round' })
)

export function App({ children }: { children: React.ReactNode }) {
  return (
    <KumiProvider data-theme="light" density="comfortable" style={{ ...presetVars, ...customVars }}>
      {children}
    </KumiProvider>
  )
}
```

> 不包裹 `<KumiProvider>` 时所有组件同样可以独立渲染；按需瘦身时可改用 `@jeryfan/kumi/tokens.css` + `@jeryfan/kumi/base.css` + 对应 `@jeryfan/kumi/<component>.css`，或传 `unstyled` + `classNames` 完全无头定制。

### 2. Tailwind CSS v4 与 shadcn/ui 宿主

```css
@import 'tailwindcss';
@import '@jeryfan/kumi/styles.css';
@import '@jeryfan/kumi/tailwind.css';
```

在容器上附加 `className="kumi-shadcn-bridge"` 即可将 `--kumi-*` 自动映射到宿主的 shadcn CSS Color 变量。

---

## 组件速览与快速上手

### 工作台壳（`shell`）

- **`TabGroup`**（`@jeryfan/kumi/tab-group` & `./tab-group/dnd`）：声明式与 Controller 双模式、固定标签、预览态、内联重命名、两层加载反馈、溢出搜索、关闭按钮显隐策略（`auto` / `always` / `active` / `hover`）、单标签尾操作定制与可选跨组拖拽排序（`SortableTabBar`）。
- **`PanelGroup`**（`@jeryfan/kumi/panel-group`）：任意嵌套水平/垂直分屏、Split ↔ Grouped 无损切换（Portal 池保活滚动与表单状态）、五区罗盘停靠、面板最大化、布局 Undo/Redo 与 JSON 序列化恢复。
- **`Workbench`**（`@jeryfan/kumi/workbench`）：`TabbedWorkbench`（全宽顶栏标签页形态）与 `SidebarWorkbench`（全高左侧导航栏 + 可选折叠/可调宽 `rightPanel` 三栏形态），自由组合 `WorkbenchRail`、`WorkbenchSidebar`、`WorkbenchTopBar` 与 `WorkbenchCanvas`。
- **`Content`**（`@jeryfan/kumi/content`）：普通表面容器与按需增强层——右键菜单、四边贴边无白缝拖拽调尺寸（`resizable`）、卡片阴影（`shadow`）、滚动边缘阴影（`scrollShadow`）、延时磨砂加载层（`loading`）、最大化（`maximizable`）与 OS 文件拖入（`onFileDrop`）。
- **`TreeView`**（`@jeryfan/kumi/tree-view`）：虚拟化 WAI-ARIA 树视图与横向路径面包屑树（`TreePathBar`），支持多选/范围选、字母跳查（typeahead）、过滤高亮、内联创建与重命名、右键菜单与 HTML5 拖放重排。
- **`CommandPalette`**（`@jeryfan/kumi/command-palette`）：多页栈式模糊命令面板（`CommandPalette`），支持底部作用域栏、分组快捷键、嵌套子页、无闪烁加载态、空态自定义、无阻塞键盘导览与受控/非受控打开状态。
- **`ChatThread`**（`@jeryfan/kumi/chat-thread`）：频道群聊（`variant="channel"`）与对象评论（`variant="comments"`）双形态对话流与输入器，支持分组消息、快捷表情反应、线程回复、置顶、编辑删除、输入态指示与 `@`/`#` 自动补全。
- **`ElementPicker`**（`@jeryfan/kumi/element-picker`）：网页与文档元素点选与上下文采集器，支持悬浮高亮框选、开放 Shadow DOM / 同源 iframe 穿透（`pierceShadowDom`）、非 DOM 文件热区接入（`hitTest`）、`↑/↓` 父子层级游走、编号多选、悬浮指令胶囊批注（支持 `renderPopover` 自定义覆写）与结构化 CSS 选择器/盒模型快照提取。

```tsx
import { TabGroup } from '@jeryfan/kumi/tab-group'
import { createPanelController, PanelGroup } from '@jeryfan/kumi/panel-group'
import { TreeView } from '@jeryfan/kumi/tree-view'
import { CommandPalette } from '@jeryfan/kumi/command-palette'

const controller = createPanelController({
  initialRoot: {
    type: 'leaf',
    id: 'main',
    items: [{ id: 'doc-1', title: 'Spec.md', type: 'doc', params: { path: 'Spec.md' } }],
    activeItemId: 'doc-1'
  }
})

;<PanelGroup
  controller={controller}
  preserveState
  renderContent={({ item }) => <DocumentPane item={item} />}
/>
```

### 文件与结构化浏览（`viewers`）

- **`FileViewer` 与格式插件**（`@jeryfan/kumi/viewer` 等）：内置文本/代码/图片/SVG/音视频/安全沙箱 HTML，通过注册表按需挂载 Markdown、Mermaid、Jupyter Notebook、JSON（`jsonViewerPlugin()`）、离线 PDF（配 `@jeryfan/kumi/pdf/vite` 零 CDN 托管资源）、DOCX（Shadow DOM 隔离与外链追踪剥离）、PPTX、XLSX/CSV 与 ZIP 压缩包浏览；支持 `toolbar="embedded"`、`renderToolbar` 与 `rail?: boolean`。
- **`LogViewer`**（`@jeryfan/kumi/log-viewer`）：高性能虚拟化变高日志流浏览器（`ResizeObserver` 动态测高），支持级别筛选、实时搜索、JSON 结构化详情展开、环形缓冲安全自动跟底、换行切换与一键复制。
- **`JsonViewer`**（`@jeryfan/kumi/json-viewer`）：零依赖交互式 JSON 树与源码视图，支持路径/键值搜索与精准高亮、键名排序、循环引用安全序列化、层级展开/折叠与一键复制 JSON Path / 值；亦可经 `jsonViewerPlugin()` 无缝嵌入 `FileViewer`。
- **`TraceViewer`**（`@jeryfan/kumi/trace-viewer`）：层级执行链路与耗时瀑布流浏览器，支持合并子区间计算真实自身耗时、关键路径高亮、小地图刷选与键盘缩放、可调宽树形时间轴以及可组合 `JsonViewer` 的 Span 详情抽屉。
- **`ImageAnnotator`**（`@jeryfan/kumi/image-annotator`）：零依赖归一化 `[0..1]` 矢量图片与截图批注器，支持矩形、箭头、编号图钉（附锚定评论弹层与 Resolve 状态）、自由画笔、缩放、撤销重做、可选标注侧栏与结构化 JSON 导出。

```tsx
import { createViewerRegistry, builtinViewerPlugins, FileViewer } from '@jeryfan/kumi/viewer'
import { jsonViewerPlugin } from '@jeryfan/kumi/json-viewer'
import { markdownViewerPlugin } from '@jeryfan/kumi/markdown'
import { pdfViewerPlugin } from '@jeryfan/kumi/pdf'

const registry = createViewerRegistry()
  .use(builtinViewerPlugins())
  .use(jsonViewerPlugin())
  .use(markdownViewerPlugin())
  .use(pdfViewerPlugin({ workerSrc: '/assets/kumi-pdf/pdf.worker.min.mjs' }))

;<FileViewer resource={resource} registry={registry} toolbar="embedded" />
```

### 开发者工作面（`editors`）

- **`Canvas`**（`@jeryfan/kumi/canvas`）：纯粹的无限自由空间画布，支持便签（6 色明暗调色板）、结构化笔记、图片卡片、链接卡片、Frame 画板（拖动自动联动内部卡片）、8 向自由缩放、6px 磁吸参考线、四边锚点贝塞尔连线、框选多选悬浮操作条与「Send to AI」结构化 Markdown 上下文导出。
- **`Workflow`**（`@jeryfan/kumi/workflow`）：独立的工作流节点编排与调试套件（底层复用 `canvas/viewport.ts` 视口原语），支持子图容器（`Iteration` / `Loop` 双触发添加子节点与自动避让下游兄弟节点）、拖线加节点、内联分支端口、小地图、跨标签页实时协作、DAG 拓扑校验、行内彩色变量芯片编辑器（`WorkflowTemplateEditor`）、8 大字段类型构建器、7 大通用内置节点配置器（不内置 LLM 节点）、浮层配置与运行抽屉（`WorkflowNodeDrawer`、`WorkflowRunPanel`、`WorkflowChecklist`、`WorkflowEnvPanel`、`VariableInspector`）。
- **`CodeEditor`**（`@jeryfan/kumi/code-editor`）：零依赖多语言语法高亮代码编辑器，支持行号与错误/警告诊断槽位、智能缩进与括号自动补全、内联查找替换、工具栏与纯函数 `tokenizeCode` / `highlightCodeToHtml`。
- **`MarkdownEditor`**（`@jeryfan/kumi/markdown-editor`）：零依赖 Markdown 编辑器，支持 Write / Split / Preview 三模式、格式工具栏、`/` 块命令菜单、可交互复选框、实时目录大纲（`OutlinePanel`）与自定义 `renderPreview` 注入。
- **`PropertyInspector`**（`@jeryfan/kumi/inspector`）：Schema 驱动属性检视器，内置 14 类控件（含数字标签拖拽 scrub、`DropdownMenu` 选择器、滑块、开关、色板、标签、键值对、上游变量选择器 `variable` 与 `{{node.field}}` 模板插值 `template`），支持折叠分组、实时筛选、脏状态追踪与单项/批量重置以及 Undo 事务钩子。

### AI 交互表面（`ai`）

- **`AI Suite`**（`@jeryfan/kumi/ai`）：提供 `PromptComposer`（移动端单行胶囊 ↔ 桌面多行圆角展开、语音态声波/取消、引用预览条、`+` 动作菜单、内建模型选择器与 `/`·`@` 补全）、`MessageBubble`（精雕明暗立体边界、图文网格、文件卡片、微信/企微式引用回复与无损行内编辑重发）、`AgentProcessTimeline`（无框实时执行流时间线与卡片双视图，覆盖 `thinking` / `tool` / `mcp` / `subagent` / `status`）、`AgentThread`、`ReasoningBlock` 与 `ToolCallCard`。

---

## 导出子路径总览

- **核心与主题**：`@jeryfan/kumi`、`@jeryfan/kumi/provider`、`@jeryfan/kumi/themes`（Server-Safe）
- **工作台壳（`shell`）**：`@jeryfan/kumi/tab-group`、`@jeryfan/kumi/tab-group/dnd`、`@jeryfan/kumi/panel-group`、`@jeryfan/kumi/workbench`、`@jeryfan/kumi/content`、`@jeryfan/kumi/tree-view`、`@jeryfan/kumi/command-palette`、`@jeryfan/kumi/chat-thread`、`@jeryfan/kumi/element-picker`
- **文件与结构化浏览（`viewers`）**：`@jeryfan/kumi/viewer`、`@jeryfan/kumi/viewer/sanitize`（Server-Safe）、`@jeryfan/kumi/markdown`、`@jeryfan/kumi/mermaid`、`@jeryfan/kumi/notebook`、`@jeryfan/kumi/pdf`、`@jeryfan/kumi/pdf/vite`（Node）、`@jeryfan/kumi/docx`、`@jeryfan/kumi/slides`、`@jeryfan/kumi/slides/worker`（Worker）、`@jeryfan/kumi/spreadsheet`、`@jeryfan/kumi/spreadsheet/worker`（Worker）、`@jeryfan/kumi/archive`、`@jeryfan/kumi/log-viewer`、`@jeryfan/kumi/json-viewer`、`@jeryfan/kumi/trace-viewer`、`@jeryfan/kumi/image-annotator`
- **开发者工作面（`editors`）**：`@jeryfan/kumi/canvas`、`@jeryfan/kumi/workflow`、`@jeryfan/kumi/code-editor`、`@jeryfan/kumi/markdown-editor`、`@jeryfan/kumi/inspector`
- **AI 交互表面（`ai`）**：`@jeryfan/kumi/ai`
- **样式**：`@jeryfan/kumi/styles.css`、`@jeryfan/kumi/tokens.css`、`@jeryfan/kumi/base.css`、`@jeryfan/kumi/tailwind.css` 以及各组件独立 `<component>.css`

---

## 文档与开发命令

- 开发规范：[`AGENTS.md`](AGENTS.md)
- 架构文档：[`docs/architecture/README.md`](docs/architecture/README.md)（[技术栈](docs/architecture/tech-stack.md) · [分层与 API](docs/architecture/layering-and-api.md) · [样式与主题](docs/architecture/styling-and-theming.md)）
- 规划文档：[`docs/plans/README.md`](docs/plans/README.md)

```bash
pnpm install             # 安装依赖并配置 .githooks/pre-commit（Node >= 20）
pnpm dev                 # 启动本地工作台 Playground
pnpm check               # format / boundaries / craft / script tests / build / tsc / lint / test
pnpm verify:pack         # 真实打包 + 多沙盒校验（零 peer / optional peer / Node / Worker / Tailwind v4）
pnpm playground:build    # 构建静态 Playground 至 dist-playground/
```

## License

[MIT](./LICENSE)
