# 技术栈基线与依赖策略

本文记录 `@jeryfan/kumi` 的技术栈选型、版本基线及后续接入重型引擎时的依赖隔离原则。开发规范见 [`AGENTS.md`](../../AGENTS.md)。

## 1. 核心技术栈

| 维度           | 选型                                                                                    | 说明                                                                                                                                                                                                                |
| :------------- | :-------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 运行时与包管理 | 消费端 `engines.node: ">=20"`；仓库开发 / CI 使用 Node `24`（`.nvmrc`）+ `pnpm@11.17.0` | 纯 ESM（`"type": "module"`），不阻断 Node 20/22 LTS 宿主安装                                                                                                                                                        |
| UI 框架        | React `^19.0.0` / `react-dom ^19.0.0`                                                   | 唯一必填 `peerDependencies`                                                                                                                                                                                         |
| 内部无头原语   | `@base-ui/react`（`^1.10.0`）                                                           | 仅在 `src/adapters/` 内按需封装语义化内部部件，不对外导出基础组件                                                                                                                                                   |
| 默认图标       | `lucide-react`（`^1.94.0`）                                                             | 开箱默认图标；未来组件落地时通过 slot/prop 支持宿主覆写（暂不预建全局图标注册表）                                                                                                                                   |
| 类型系统       | TypeScript `7.x`（严格模式）                                                            | `tsc -b tsconfig.json tsconfig.node.json tsconfig.worker.json` 分环境 `composite` 构建声明（`emitDeclarationOnly: true`），产出的 `.d.ts` 通过 `Node16` / `NodeNext` / `Bundler` 与 `--skipLibCheck false` 严格校验 |
| 构建与测试     | Vite `8.x`（Rolldown）+ Vitest `5.x`（jsdom）                                           | `build.rolldownOptions` + `preserveModules: true` + 自动 RSC `'use client'` 边界校验与传播                                                                                                                          |
| 样式体系       | 语义 CSS `@layer` + `--kumi-*` 变量                                                     | 零 `!important`、零全局 Preflight，附带 `@jeryfan/kumi/tailwind.css` 与 `.kumi-shadcn-bridge`                                                                                                                       |
| 工程门禁       | `oxfmt` + `oxlint --deny-warnings` + 自定义脚本                                         | `check:boundaries`、`check:craft`、`verify:pack`（多隔离沙盒）、`.githooks/pre-commit`（`tsc -b` 增量校验）、GitHub Actions CI                                                                                      |

## 2. 为什么选择 `@base-ui/react`

- **无样式、零冲突**：只处理无障碍、键盘交互、焦点管理与 Floating UI 定位，不附带视觉样式，与宿主 `shadcn/ui`、Tailwind 或自有设计系统零冲突。
- **单包维护**：无需拼装大量碎片化的 `@radix-ui/react-*` 分包。
- **`render` prop 组合模式**：避免 `asChild` 克隆合并带来的类型与透传隐患。
- **可替换隔离**：全仓仅允许 `src/adapters/` 引用 `@base-ui/*`，由 `scripts/check-boundaries.mjs` 自动拦截。

## 3. 重型引擎依赖策略（Optional Peer Dependencies）

已落地子路径与后续高阶能力统一遵守：

- **零依赖壳 + 独立子路径插件注册**：不要在共享壳组件内写可静态分析的 `import('pdfjs-dist')`（未安装 peer 的宿主在 Vite / Webpack / Turbopack 下仍会解析报错）。核心与 24 个零可选依赖子路径（含 `tab-group`、`panel-group`、`workbench`、`content`、`tree-view`、`command-palette`、`chat-thread`、`element-picker`、`viewer`、`viewer/sanitize`、`notebook`、`log-viewer`、`json-viewer`、`trace-viewer`、`image-annotator`、`canvas`、`workflow`、`code-editor`、`markdown-editor`、`inspector`、`ai`）均保持零 optional peer；重引擎拆分为独立子路径并显式声明 optional peer。
- **已落地 optional peer 矩阵**：
  - `@dnd-kit/core`、`@dnd-kit/sortable`、`@dnd-kit/utilities` → `@jeryfan/kumi/tab-group/dnd`
  - `marked` → `@jeryfan/kumi/markdown`
  - `mermaid` → `@jeryfan/kumi/mermaid`
  - `pdfjs-dist`（及可选 Node 辅助 `vite`）→ `@jeryfan/kumi/pdf`、`@jeryfan/kumi/pdf/vite`
  - `docx-preview` + `@zip.js/zip.js` → `@jeryfan/kumi/docx`
  - `@zip.js/zip.js` → `@jeryfan/kumi/slides`（含 `./slides/worker`）、`@jeryfan/kumi/spreadsheet`（含 `./spreadsheet/worker`，**纯 ESM OOXML 解析，不引入 npm `xlsx`**）、`@jeryfan/kumi/archive`
- **根入口纯净**：`@jeryfan/kumi` 根入口绝不导出任何依赖 optional peer 的重型组件。
- **可选 Peer 声明**：重依赖放入 `peerDependencies` 并设置 `peerDependenciesMeta.<pkg>.optional = true`，确保只装 `react` / `react-dom` 的宿主严格通过 `tsc --skipLibCheck false`。
- **Bundler-Agnostic 资产配置**：Worker、WASM、CMap 等资源不在核心组件内写死 `?worker` / `?url`，统一通过 `workerSrc` / `assetsBaseUrl` 等配置注入，并提供 `@jeryfan/kumi/pdf/vite` 支持本地零 CDN 托管，以及纯运行时无关的 `parser.ts` / `handler.ts` + 独立 `worker.ts`。
- **防御性安全**：涉及 HTML / SVG / Markdown / DOCX / PPTX / XLSX / ZIP 解析时，内建沙箱（`sandbox=""` 与 `allow-scripts` 双路径，绝不叠加 `allow-same-origin`）、CSP、协议白名单、纯 TS 流式 XML 解析器（禁 `DOMParser` 与 `DOCTYPE`/`ENTITY`）、流式字节计量防 ZIP Bomb 与 Shadow DOM 隔离。
