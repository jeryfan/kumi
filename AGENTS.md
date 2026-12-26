# 开发规范（`@jeryfan/kumi`）

本文件**只约束开发与协作规范**（命名、导入导出、类型安全、样式编写、组件契约、测试、门禁与 Git 纪律）。技术栈选型、分层架构与样式方案见 `docs/architecture/`。

## 1. 文档索引

- 架构总地图与机检不变量：[`docs/architecture/README.md`](docs/architecture/README.md)
- 技术栈基线与可选依赖策略：[`docs/architecture/tech-stack.md`](docs/architecture/tech-stack.md)
- 目录分层、适配器隔离与 API 契约：[`docs/architecture/layering-and-api.md`](docs/architecture/layering-and-api.md)
- 样式分层、Tokens 与主题桥接：[`docs/architecture/styling-and-theming.md`](docs/architecture/styling-and-theming.md)

## 2. 目录与文件命名规范

- **单概念文件**：一个文件只承担一个清晰职责，避免巨型杂糅文件，也不为单行 helper 过度拆分。
- **顶部职责注释**：每个源码文件顶部用 1–2 行注释说明职责与边界（标注是否内部私有）。
- **自顶向下声明顺序**：`imports` → 导出类型 → 公共入口 → 按调用顺序排列的内部 helper；常量紧贴首个使用者上方。
- **命名约定**：
  - 组件目录、CSS 文件、公开子路径：`kebab-case`
  - React 组件文件：`PascalCase.tsx`
  - 工具与 Hook 文件：`camelCase.ts`
  - 单元测试文件：与源码同级，命名为 `*.test.ts` / `*.test.tsx`

## 3. 模块导入导出与边界纪律

- **纯 ESM 与显式后缀**：库源码 `src/` 内所有相对导入必须带 `.js` 后缀（如 `./tokens.js`）。
- **显式具名导出**：所有 `index.ts` 必须使用显式具名导出，**禁止 `export *`**。
- **私有目录禁导出**：`src/adapters/` 与 `src/utils/` 仅限包内使用，**严禁**写入 `package.json` `exports` 或从 `src/index.ts` 再导出。
- **第三方基础组件隔离**：**严禁**在 `src/adapters/` 之外直接 `import` `@base-ui/react`（或 `@base-ui/*`）；适配器坚持“按需薄封装、语义化内部部件”，不提前批量搬运未使用的组件。
- **组件领域登记**：新增 `src/components/<name>/` 时，必须同步在 `scripts/check-boundaries.mjs` 的 `COMPONENT_DOMAINS` 中登记其归属领域（`shell` / `viewers` / `editors` / `ai`）。
- **禁造通用基础原子组件**：不新增 `button`、`input`、`checkbox`、`select`、`dialog`、`menu`、`tooltip` 等通用原子控件目录或对外导出。
- **禁引入重型样式库与旧原语库**：禁止引入 `@radix-ui/*`、`antd`、`@mui/material`、`@mantine/*`、`@chakra-ui/*` 或 `electron`。
- **宿主无关纯净性**：`src/` 禁止导入宿主业务状态、RPC 协议或 Node 内置模块（显式构建辅助文件 `*/vite.ts`、`*/assets.ts` 除外）。
- **RSC 边界**：纯工具、主题与 worker 模块禁止引用客户端运行时或 DOM 全局；客户端模块保持 `'use client';` 边界清晰。

## 4. 类型安全、错误处理与 `// Why:` 纪律

- **禁用不安全写法**：禁止 `any`、非空断言 `!` 与 `const enum`；类型导入统一使用 `import type`；禁止在 React 组件/Hook 的 render 主体直接写 `useRef.current`（须在 `useIsomorphicLayoutEffect` 或事件回调内同步，由 `check:craft` 强制校验）。
- **断言与吞错注释**：每一处非 `as const` 的 `as` 类型断言，以及未重新抛错的吞错 `catch` 块，都必须紧邻附简短 `// Why:` 说明原因（纯 lint 抑制注释不算解释）。
- **禁止静默降级**：缺失能力或非法入参必须显式报错或返回受控状态，不得返回伪成功掩盖问题。
- **禁止生产 Mock/Demo**：严禁在 `src/` 中放入 `*mock*` / `*demo*` 文件或 `?demo=` / `demoMode` 分支；测试夹具仅限 `*.test.*`、`*.spec.*`、`fixtures/`、`test-support/`。

## 5. 样式编写与组件契约

- **零 `!important`、零全局重置、零硬编码色值**：所有 `src/**/*.css` 禁止使用 `!important`，禁止编写 `*` / `html` / `body` / `button` 等无作用域全局规则；`src/components/**/*.css` 禁止使用硬编码 hex（`#...`）与原始 `rgba(...)`（统由 `--kumi-*` 与 `color-mix()` 派生并放入对应 `@layer`，由 `check:boundaries` 强制校验）。
- **作用域与底色解耦**：纯作用域标记 `[data-kumi-scope]` 仅负责字体、文本色、`color-scheme` 与 `box-sizing`，不得强涂页面级背景色；每个 `L2` 组件根节点在 `!unstyled` 时须自带 `data-kumi-scope=""` 以保证无 `<KumiProvider>` 时独立渲染一致。
- **开箱即用**：所有组件必须在不包裹 `<KumiProvider>` 时也能使用默认配置独立渲染；`<KumiProvider>` 透传 `ref` 与标准 `HTMLAttributes<HTMLDivElement>`，嵌套包裹时继承外层未覆写的配置，覆写视觉作用域时自动创建独立 `[data-kumi-portal-host]`。
- **不做内置 i18n 引擎**：组件内置简洁英文默认文案（含 ARIA 标签），需要多语言时由宿主通过组件可选 `labels` prop（支持 `string` 或格式化回调）传入覆写。
- **无头定制契约**：可视化组件必须支持 `unstyled?: boolean`（剥离默认 `.kumi-*` 类名，保留语义结构、ARIA 与键盘行为）、强类型 `classNames?: Partial<Record<Slot, string>>`（覆盖语义槽位），并正确透传 `ref` 与 `...rest`。
- **受控与非受控对称**：有状态组件统一成对提供受控与非受控属性（如 `value` / `defaultValue` / `onValueChange`）。
- **数据外置**：组件只接收标准数据并通过回调通知变化，不耦合特定路由或状态管理库。

## 6. 测试、提交门禁与 Git 纪律

- **测试卫生**：React 组件测试必须显式调用 `afterEach(cleanup)`，避免 jsdom 节点跨用例泄漏；核心工具、适配器边界与组件关键交互均需覆盖单测。
- **必跑门禁**：
  - `pnpm run check`：依次校验 `format`、`check:boundaries`、`check:craft`、`test:scripts`、`build`、`tsc`（app/test）、`lint`、`test`。
  - `pnpm run verify:pack`：变更公开导出、依赖、CSS 入口或构建配置时必跑。
  - `pnpm run playground:build`：变更 `playground/` 或 Tailwind 桥接样式时必跑。
- **文档同提交同步**：凡涉及目录边界、公开导出、技术栈或样式契约的改动，须在同一提交内同步更新 `docs/architecture/` 与本文。
- **Git 安全**：严格使用 `git add <path>` 精准暂存，提交遵循 Conventional Commits；禁止 `git add -A`、`git add .`、`git reset --hard`、`git checkout .`、`git clean -fd`、`--no-verify` 或未经确认执行 `git push`。
