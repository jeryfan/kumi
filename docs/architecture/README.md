# Kumi 架构总地图

本目录记录 `@jeryfan/kumi` 的技术栈基线、包内分层架构、适配器隔离与样式方案。开发与协作规范见 [`AGENTS.md`](../../AGENTS.md)。

## 1. 权威文档导航

| 文档                                               | 职责（单概念）                                                                   |
| :------------------------------------------------- | :------------------------------------------------------------------------------- |
| [`AGENTS.md`](../../AGENTS.md)                     | 开发规范：命名、导入导出、类型与 `// Why:`、样式与组件契约、门禁与 Git 纪律      |
| [`tech-stack.md`](tech-stack.md)                   | 技术栈选型、版本基线、`@base-ui/react` 理由与可选重引擎依赖策略                  |
| [`layering-and-api.md`](layering-and-api.md)       | L0→L2 单向 DAG、`src/adapters/` 隔离层、四大领域、组件目录规范与 API 契约        |
| [`styling-and-theming.md`](styling-and-theming.md) | CSS `@layer` 分层、`--kumi-*` 变量表、主题生成器、Tailwind v4 与 shadcn 桥接方案 |

## 2. 改动前必读路由表

| 改动类型                                          | 动手前必读                                                   | 改动后必跑                                                              |
| :------------------------------------------------ | :----------------------------------------------------------- | :---------------------------------------------------------------------- |
| 新增或重构 `src/components/` 高阶组件             | `layering-and-api.md`、`styling-and-theming.md`、`AGENTS.md` | `pnpm run check` + `pnpm run verify:pack`                               |
| 新增或替换 `src/adapters/` 第三方原语封装         | `layering-and-api.md`、`tech-stack.md`                       | `pnpm run check` + `pnpm run verify:pack`                               |
| 调整公开导出 `package.json` `exports`             | `layering-and-api.md`、`AGENTS.md §3`                        | `pnpm run check` + `pnpm run verify:pack`                               |
| 修改 `--kumi-*` 变量、`tailwind.css` 或主题生成器 | `styling-and-theming.md`                                     | `pnpm run check` + `pnpm run verify:pack` + `pnpm run playground:build` |
| 修改构建脚本或门禁脚本（`scripts/`）              | 本页与 `AGENTS.md §6`                                        | `pnpm run check` + `pnpm run verify:pack`                               |

## 3. 七条机检架构不变量

|  #  | 不变量                                                                                                                                                                                                                                                                                              | 强制门禁                           |
| :-: | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------- |
|  1  | **单包扁平导出**：包名 `@jeryfan/kumi`，`package.json#exports` 为唯一事实源（自动派生 `vite.config.ts` 入口与 `verify:pack` 清单），与 `package.json#files` 严格对齐                                                                                                                                | `check:boundaries` + `verify:pack` |
|  2  | **禁对外导出通用基础原子组件**：`src/components/` 与 `exports` 拦截原子控件黑名单                                                                                                                                                                                                                   | `check:boundaries`                 |
|  3  | **私有目录隔离**：`src/adapters/` 与 `src/utils/` 严禁出现在 `package.json` `exports` 或 `src/index.ts`                                                                                                                                                                                             | `check:boundaries` + `verify:pack` |
|  4  | **第三方原语仅限适配器层**：全仓仅 `src/adapters/` 允许 `import` / 动态 `import()` / `import()` 类型引用 `@base-ui/*`（连 `src/provider/` 也须通过适配器接入）                                                                                                                                      | `check:boundaries`                 |
|  5  | **L0 → L1 → L2 单向无环 & 四域隔离**：`L0`（`utils`/`themes`）零 React/DOM；`L1`（`adapters`/`provider`）不依赖 `L2`；`src/components/` 已登记 `shell` / `viewers` / `editors` / `ai` 全部四域共 25 个目录，四域互不交叉导入                                                                        | `check:boundaries`                 |
|  6  | **CSS 零 `!important`、零硬编码色值与作用域隔离**：组件样式严禁 `!important`、无作用域全局重置、硬编码 hex 及原始 `rgba(...)`（统由 `--kumi-*` 与 `color-mix()` 派生），置于 `@layer theme.kumi` / `@layer theme.kumi-bridge` / `@layer components.kumi`，兼容 Tailwind v4 与 `.kumi-shadcn-bridge` | `check:boundaries` + `verify:pack` |
|  7  | **RSC 边界、React 19 纯度、显式具名导出与 `// Why:` 纪律**：非客户端子路径由共享 `scripts/non-client-modules.mjs` 统一声明并通过零 peer 与多沙盒 `verify:pack` 验证；禁 `export *`；禁组件 render 期直接写 `useRef.current`；非 `as const` 断言与吞错 `catch` 必附 `// Why:`                        | `check:craft` + `verify:pack`      |
