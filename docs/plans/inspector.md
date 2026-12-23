# `PropertyInspector`（`@jeryfan/kumi/inspector`）

- **状态**：`Shipped`
- **领域**：`editors`
- **零可选依赖**：是（无 optional peer dependencies）

## 设计目标

为工作流画布、IDE、设计工具与配置面板提供开箱即用的结构化属性检视器，无需在每个业务页面重复手写节点/对象表单：

1. **多类型内建字段**：`text`、`textarea`、`code`、`number`（支持单位后缀与水平拖拽 scrub 调值）、`slider`、`boolean`（`role="switch"`）、`select`（走 `L1` `DropdownMenuAdapter` 隔离暗色与 Portal 作用域）、`color`（色板 + hex 输入）、`tags`、`kv`（键值对列表）、`readonly` 与 `custom`。
2. **折叠分组与实时筛选**：支持分组折叠状态受控/非受控；输入搜索词时自动匹配分组名、字段名、字段键与描述并临时展开命中分组。
3. **脏状态追踪与一键重置**：对比 `defaultValue` 自动渲染左侧柔和强调色修改条与单项 Reset 按钮，并在工具栏汇总修改数与「Reset all」操作。
4. **事务与校验闭环**：提供 `onFieldFocus` / `onFieldBlur` 钩子以衔接 `Canvas` 等控制器的 Undo/Redo 事务边界；支持字段级 `validate`（`error` / `warning`）与条件 `hidden` 谓词。
5. **契约合规**：无 `<KumiProvider>` 独立渲染、`unstyled` + 强类型 `classNames`、`labels` 国际文案覆写、完整 RTL 逻辑属性与 `prefers-reduced-motion`。
