# 样式分层、Tokens 与 Tailwind v4 / shadcn 桥接

## 1. CSS `@layer` 分层原则

`@jeryfan/kumi` 所有样式表遵守以下硬约束：

1. **零 `!important`**：绝不使用 `!important` 抢权重，保证宿主 CSS / Tailwind 工具类随时可覆盖默认值。
2. **零全局元素污染**：绝不修改裸 `html`、`body`、`*`、`button` 等全局元素；基础盒模型、排版与 `color-scheme` 严格限定在 `[data-kumi-scope]` 作用域内（不在 `:root` 声明 `color-scheme`）。
3. **作用域与表面背景解耦**：`[data-kumi-scope]` 只设置字体、文本色、抗锯齿、`color-scheme` 与 `box-sizing`，**不强涂 `background-color: var(--kumi-bg)`**；每个 `L2` 组件在 `!unstyled` 时应在自身根节点挂上 `data-kumi-scope=""` 以保障无 `<KumiProvider>` 时独立渲染一致。
4. **固定层序**：每个样式文件声明：
   ```css
   @layer properties, theme, theme.kumi, theme.kumi-bridge, base, components, utilities;
   ```
   - 默认 Design Tokens（`:root, :host`、`[data-theme="dark"]`、`.dark`）放在 `@layer theme.kumi`（支持 Shadow DOM 宿主）
   - `.kumi-shadcn-bridge` 放在其后的独立子层 `@layer theme.kumi-bridge`：当挂载在与 `.dark` 同一元素或 `.dark` 内层容器上时，无论 `@import` 顺序如何均确定性覆盖默认变量（注意：CSS `@layer` 无法阻止内层后代 `.dark` 覆盖祖先继承来的 `--kumi-*`）
   - 组件默认样式与弹层定位层级（如 `.kumi-tooltip-positioner`、`[data-kumi-portal-host]`）放在 `@layer components.kumi`

## 2. CSS 消费模式

- **开箱全量模式**：`@jeryfan/kumi/styles.css` 定位为全量样式合集（聚合 `tokens.css`、`base.css` 及全部 25 个已落地组件默认样式），一行引入即可使用。
- **按需粒度模式**：仅使用少数组件或配合 `unstyled` 时，按需引入 `@jeryfan/kumi/tokens.css` + `@jeryfan/kumi/base.css` + 对应 `@jeryfan/kumi/<component>.css`。

| 入口                         | 内容                                                                        | 适用场景                      |
| :--------------------------- | :-------------------------------------------------------------------------- | :---------------------------- |
| `@jeryfan/kumi/styles.css`   | `tokens.css` + `base.css` + 全部 25 个组件样式聚合                          | 开箱即用默认主题与样式        |
| `@jeryfan/kumi/tokens.css`   | 仅 `--kumi-*` 变量与作用域 `color-scheme`                                   | 仅需要变量或自定义组合        |
| `@jeryfan/kumi/base.css`     | `[data-kumi-scope]`、作用域细滚动条、`[data-kumi-portal-host]` 与适配器样式 | 配合按需组件 CSS 使用         |
| `@jeryfan/kumi/tailwind.css` | Tailwind v4 `@theme inline` + `.kumi-shadcn-bridge`                         | Tailwind v4 或 shadcn/ui 宿主 |

## 3. `--kumi-*` 语义变量规范

`src/tokens.css` 与 `src/themes/tokens.ts`（`KUMI_THEME_TOKEN_KEYS`）保持一一同步，涵盖 26 个变量：

- **表面与文本**：`--kumi-bg`、`--kumi-surface`、`--kumi-surface-subtle`、`--kumi-surface-hover`、`--kumi-border`、`--kumi-border-strong`、`--kumi-fg`、`--kumi-fg-muted`
- **强调、交互轮廓与状态**：`--kumi-accent` / `--kumi-accent-fg`、`--kumi-ring`（柔和聚焦/选中/停靠指示色，默认中性主题为克制的深青灰蓝 `#4b718a` / `#7ba3be`，避免纯黑硬框）、`--kumi-danger`、`--kumi-success`、`--kumi-warning`、`--kumi-info`
- **尺寸与排版**：`--kumi-radius-sm/md/lg`、`--kumi-shadow-sm/md`、`--kumi-font-sans/mono`
- **层级**：`--kumi-z-panel`（`20`）、`--kumi-z-modal`（`40`）、`--kumi-z-popover`（`50`）、`--kumi-z-tooltip`（`70`），保持稳定层序 `panel (20) < modal (40) < popover (50) < tooltip (70)`

暗色模式（`[data-theme="dark"]` / `.dark` 作用在 `[data-kumi-scope]` 自身或祖先）切换 `color-scheme: dark`，并联动 `[data-kumi-scope]` 内的细滚动条与表单控件配色（不污染宿主全局滚动条）。局部覆盖可直接将 `createThemeVariables()` 或按需调色板预设 `getThemePresetVariables(presetId, mode)`（来自 `@jeryfan/kumi/themes`，Server-Safe，内置 `neutral`、`warm-paper` 与 7 套 Tender Silk 共 9 套亮/暗双模式预设）传给 `<KumiProvider style={...}>`，无需任何类型强转。

## 4. 弹层与 Portal 样式契约

- `[data-kumi-portal-host]` 采用 `position: absolute; top: 0; left: 0; width: 0; height: 0;`（零 Flex/Grid 流占位，且 `z-index: auto` 不建立新层叠上下文）。
- 浮层 `z-index` 必须设置在 Floating UI 定位器元素（如 `.kumi-tooltip-positioner`）上，而非内部 `Popup` 元素上，确保盖过 `--kumi-z-panel` 等工作台面板。

## 5. Tailwind CSS v4 与 shadcn/ui 接入

```css
@import 'tailwindcss';
@import '@jeryfan/kumi/styles.css';
@import '@jeryfan/kumi/tailwind.css';
```

- 可直接使用 `bg-kumi-bg`、`bg-kumi-surface`、`text-kumi-fg-muted`、`border-kumi-ring`、`text-kumi-success`、`text-kumi-warning`、`text-kumi-info`、`text-kumi-danger`、`border-kumi-border`、`rounded-kumi-md` 等无冲突工具类。
- **shadcn/ui 桥接**：将 `className="kumi-shadcn-bridge"` 挂载在与 `.dark` 相同元素或其内层容器上，即可将 `--kumi-*` 映射到 `--background`、`--foreground`、`--card`、`--muted`、`--accent`、`--muted-foreground`、`--border`、`--input`、`--primary`、`--primary-foreground`、`--ring`、`--destructive`。
- **格式说明**：`.kumi-shadcn-bridge` 面向 **CSS Color 值格式**（Tailwind CSS v4 / 新版 shadcn oklch）；旧版 shadcn 的裸 HSL 通道格式（如 `0 0% 100%`）需在宿主侧自行包一层 `hsl(var(--background))`。
