# `@jeryfan/kumi`

开箱即用的高阶 React 19 组件库：专注于工作台结构、侧面板、全格式预览器、编辑器与 AI 交互表面，而不是重复造 `Button`、`Input` 或 `Menu`。

> 已完成核心基础设施及三大高阶组件全期交付：`TabGroup`、`PanelGroup` 与 `FileViewer`（含按需扩展格式插件矩阵），详见 [`docs/plans/README.md`](docs/plans/README.md)。

## 核心特点

- **单包 `@jeryfan/kumi`**：高阶组件走扁平子路径 `@jeryfan/kumi/<component>`，根入口保持轻量。
- **第三方基础组件完全隔离**：底层无头原语 `@base-ui/react` 被锁死在私有 `src/adapters/` 内，不对外导出通用原子基础件；替换底层库无需改动自研高阶组件或公开 API。
- **零侵入样式**：全部样式置于 `@layer theme.kumi` / `@layer theme.kumi-bridge` / `@layer components.kumi`，零 `!important`、零全局重置，提供 Tailwind CSS v4 映射与 `.kumi-shadcn-bridge`。
- **可选且可嵌套的 `<KumiProvider>`**：不包也能开箱使用；透传 `ref` / HTML 属性，支持嵌套继承与统一 `dir` / `density`，并将弹层 Portal 锁定在作用域内。
- **无内置 i18n 引擎**：组件提供简洁英文默认文案并通过可选 `labels` prop 交由宿主对接国际化方案。

## 当前可用入口

- **核心与主题**：`@jeryfan/kumi`、`@jeryfan/kumi/provider`、`@jeryfan/kumi/themes`（Server-Safe）
- **工作台壳（`shell`）**：
  - `TabGroup`：`@jeryfan/kumi/tab-group`、可选拖拽子路径 `@jeryfan/kumi/tab-group/dnd`
  - `PanelGroup`：`@jeryfan/kumi/panel-group`
  - `Workbench`：`@jeryfan/kumi/workbench`（`TabbedWorkbench` / `SidebarWorkbench`）
  - `Content`：`@jeryfan/kumi/content`（普通与高级内容表面容器）
- **文件预览体系（`viewers`）**：
  - 核心壳与消毒原语：`@jeryfan/kumi/viewer`、`@jeryfan/kumi/viewer/sanitize`（Server-Safe）
  - 扩展格式插件与独立组件：`@jeryfan/kumi/markdown`、`@jeryfan/kumi/mermaid`、`@jeryfan/kumi/notebook`、`@jeryfan/kumi/pdf`（含 `./pdf/vite`）、`@jeryfan/kumi/docx`、`@jeryfan/kumi/slides`（含 `./slides/worker`）、`@jeryfan/kumi/spreadsheet`（含 `./spreadsheet/worker`）、`@jeryfan/kumi/archive`

```tsx
import '@jeryfan/kumi/styles.css'
import { KumiProvider, useKumi } from '@jeryfan/kumi'
import { createThemeVariables } from '@jeryfan/kumi/themes'

const themeVars = createThemeVariables({ accent: '#4f46e5', accentFg: '#ffffff' })
// 可直接传给 <KumiProvider style={themeVars}>，无需 as CSSProperties 强转
```

Tailwind CSS v4 / shadcn/ui 宿主：

```css
@import 'tailwindcss';
@import '@jeryfan/kumi/styles.css';
@import '@jeryfan/kumi/tailwind.css';
```

在容器上附加 `className="kumi-shadcn-bridge"` 即可将 `--kumi-*` 自动映射到宿主的 shadcn CSS Color 变量（Tailwind v4 / 新版 oklch）。

## 文档

- 开发规范：[`AGENTS.md`](AGENTS.md)
- 组件规划索引：[`docs/plans/README.md`](docs/plans/README.md)
- 架构总地图：[`docs/architecture/README.md`](docs/architecture/README.md)
- 技术栈基线：[`docs/architecture/tech-stack.md`](docs/architecture/tech-stack.md)
- 分层、适配器隔离与 API 契约：[`docs/architecture/layering-and-api.md`](docs/architecture/layering-and-api.md)
- 样式、Tokens 与主题桥接：[`docs/architecture/styling-and-theming.md`](docs/architecture/styling-and-theming.md)

## 常用脚本

```bash
pnpm install             # 安装依赖并自动配置 .githooks/pre-commit（仓库开发建议 Node 24，见 .nvmrc）
pnpm dev                 # 启动框架验证 playground
pnpm check               # format / boundaries / craft / script tests / build / tsc / lint / test
pnpm verify:pack         # 隔离沙盒真实 pack 并校验 tarball、RSC、TS 消费、Node ESM 与 Tailwind v4
pnpm playground:build    # 构建 playground 静态产物（输出至 dist-playground/）
```

## License

[MIT](./LICENSE)
