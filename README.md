# `@jeryfan/kumi`

开箱即用的高阶 React 19 工作台与全格式文件预览组件库：专注于 **Workbench 骨架**、**多标签与分屏停靠**、**可增强内容容器**与**离线全格式预览器**，不重复造 `Button`、`Input` 或 `Menu`。

- **在线体验 Playground**：https://jeryfan.github.io/kumi/
- **React 19 原生**：纯 ESM、完整 TypeScript 严格类型（`Node16` / `NodeNext` / `Bundler`）、RSC `'use client'` 边界隔离。
- **零侵入样式**：所有默认样式运行在 CSS `@layer` 中，零 `!important`、零全局元素重置，支持无 `<KumiProvider>` 独立渲染、暗色模式、RTL、Tailwind CSS v4 与 `.kumi-shadcn-bridge`。
- **底层隔离**：第三方无头原语（`@base-ui/react`）完全封装在私有适配器层，绝不泄漏到公开类型或业务代码中。

---

## 安装

```bash
pnpm add @jeryfan/kumi react react-dom
```

按需安装可选 peer 依赖（零可选依赖即可使用 `TabGroup`、`PanelGroup`、`Workbench`、`Content`、`FileViewer` 内置文本/代码/图片/HTML/音视频、`NotebookViewer` 与 `viewer/sanitize`）：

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
import { createThemeVariables, getThemePresetVariables } from '@jeryfan/kumi/themes'

// 直接使用内置 8 套「柔丝调色板」（neutral / celadon / matcha / lavender / amber / champagne / glacier / pearl）
const presetVars = getThemePresetVariables('celadon', 'light')
// 或按需覆写语义 Token（含柔和聚焦环 --kumi-ring）
const customVars = createThemeVariables({ accent: '#25424e', ring: '#4b718a' })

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

### 1. `TabGroup`（`@jeryfan/kumi/tab-group` & `./tab-group/dnd`）

支持声明式与 Controller 两种模式、固定标签、预览态、内联重命名、两层加载反馈、溢出搜索、关闭按钮显隐策略（`auto` / `always` / `active` / `hover`）、单标签自定义图标与菜单（`tabAction="menu"` / `closeIcon` / `renderTabAction`），以及可选跨组拖拽排序（`SortableTabBar`）。

```tsx
import { TabGroup } from '@jeryfan/kumi/tab-group'

;<TabGroup
  items={tabs}
  activeId={activeId}
  onActiveChange={setActiveId}
  onClose={handleClose}
  closeButtonVisibility="auto"
  newTabButton
  onNewTab={handleNewTab}
  renderContent={(tab) => <EditorPane id={tab.id} />}
/>
```

### 2. `PanelGroup`（`@jeryfan/kumi/panel-group`）

支持任意嵌套水平/垂直分屏、Split ↔ Grouped 模式无损切换（通过 Portal 池保活滚动与表单状态）、五区罗盘拖拽停靠、面板最大化、布局 Undo/Redo 与 JSON 序列化恢复。

```tsx
import { createPanelController, PanelGroup } from '@jeryfan/kumi/panel-group'

const controller = createPanelController({
  initialRoot: {
    type: 'leaf',
    id: 'main',
    items: [{ id: 'doc-1', title: 'Spec.md', type: 'doc', params: { path: 'Spec.md' } }],
    activeItemId: 'doc-1'
  }
})

<PanelGroup
  controller={controller}
  preserveState
  renderContent={({ item }) => <DocumentPane item={item} />}
/>
```

### 3. `Workbench`（`@jeryfan/kumi/workbench`）

提供两套桌面级工作台形态：**`TabbedWorkbench`**（全宽顶栏标签页布局）与 **`SidebarWorkbench`**（全高左侧导航栏布局），配合 `WorkbenchRail`、`WorkbenchSidebar`（可拖拽调宽）、`WorkbenchTopBar` 与 `WorkbenchCanvas` 自由组合。

```tsx
import {
  TabbedWorkbench,
  WorkbenchCanvas,
  WorkbenchRail,
  WorkbenchSidebar,
  WorkbenchTopBar
} from '@jeryfan/kumi/workbench'

;<TabbedWorkbench
  surface="framed"
  topBar={<WorkbenchTopBar center={tabBar} trailing={actions} />}
  rail={<WorkbenchRail items={navItems} activeId={section} onActiveIdChange={setSection} />}
  sidebar={<WorkbenchSidebar open={sidebarOpen}>{explorer}</WorkbenchSidebar>}
>
  <WorkbenchCanvas>{mainContent}</WorkbenchCanvas>
</TabbedWorkbench>
```

### 4. `Content`（`@jeryfan/kumi/content`）

通用与增强型内容表面容器：默认零开销表面布局（`surface` / `padding` / `radius` / `shadow` / `bordered` / `maxWidth` / `header` / `footer`），按需开启**右键上下文菜单**（`contextMenuItems` / `getContextMenuItems`）、**四边拖拽调尺寸**（`resizable={['left']}`）、**滚动边缘阴影**（`scrollShadow`）、**延时加载层**（`loading`）、**最大化**（`maximizable`）与 **OS 文件拖入**（`onFileDrop`）。

```tsx
import { Content } from '@jeryfan/kumi/content'

;<Content
  surface="default"
  padding="md"
  radius="md"
  shadow="sm"
  bordered
  scrollable
  scrollShadow
  resizable={['left']}
  defaultWidth={280}
  maximizable
  contextMenuItems={menuItems}
  onFileDrop={handleDropFiles}
>
  {inspectorBody}
</Content>
```

### 5. `FileViewer` 与全格式预览插件（`@jeryfan/kumi/viewer` 等）

内置文本/代码/图片/SVG/音视频/安全沙箱 HTML，通过插件注册表按需挂载 Markdown、Mermaid、Jupyter Notebook、离线 PDF（配 `@jeryfan/kumi/pdf/vite` 零 CDN 托管资源）、DOCX（Shadow DOM 隔离与外链追踪剥离）、PPTX、XLSX/CSV 与 ZIP 压缩包浏览。支持 `toolbar="embedded"`、`renderToolbar` 与 `rail?: boolean`。

```tsx
import { createViewerRegistry, builtinViewerPlugins, FileViewer } from '@jeryfan/kumi/viewer'
import { markdownViewerPlugin } from '@jeryfan/kumi/markdown'
import { pdfViewerPlugin } from '@jeryfan/kumi/pdf'
import { slidesViewerPlugin } from '@jeryfan/kumi/slides'
import { spreadsheetViewerPlugin } from '@jeryfan/kumi/spreadsheet'

const registry = createViewerRegistry()
  .use(builtinViewerPlugins())
  .use(markdownViewerPlugin())
  .use(pdfViewerPlugin({ workerSrc: '/assets/kumi-pdf/pdf.worker.min.mjs' }))
  .use(slidesViewerPlugin())
  .use(spreadsheetViewerPlugin())

<FileViewer resource={resource} registry={registry} toolbar="embedded" />
```

---

## 导出子路径总览

- **核心与主题**：`@jeryfan/kumi`、`@jeryfan/kumi/provider`、`@jeryfan/kumi/themes`（Server-Safe）
- **工作台壳（`shell`）**：`@jeryfan/kumi/tab-group`、`@jeryfan/kumi/tab-group/dnd`、`@jeryfan/kumi/panel-group`、`@jeryfan/kumi/workbench`、`@jeryfan/kumi/content`
- **文件预览（`viewers`）**：`@jeryfan/kumi/viewer`、`@jeryfan/kumi/viewer/sanitize`（Server-Safe）、`@jeryfan/kumi/markdown`、`@jeryfan/kumi/mermaid`、`@jeryfan/kumi/notebook`、`@jeryfan/kumi/pdf`、`@jeryfan/kumi/pdf/vite`（Node）、`@jeryfan/kumi/docx`、`@jeryfan/kumi/slides`、`@jeryfan/kumi/slides/worker`（Worker）、`@jeryfan/kumi/spreadsheet`、`@jeryfan/kumi/spreadsheet/worker`（Worker）、`@jeryfan/kumi/archive`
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
