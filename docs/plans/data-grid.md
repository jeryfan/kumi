# `DataGrid` 高性能交互数据表格规划

- **组件名**：`DataGrid`
- **公开子路径**：
  - `@jeryfan/kumi/data-grid`（主入口，零 optional peer）
  - `@jeryfan/kumi/data-grid.css`（同时聚合进 `@jeryfan/kumi/styles.css`）
- **归属领域**：`editors`（在 `scripts/check-boundaries.mjs` 登记 `COMPONENT_DOMAINS.set('data-grid', 'editors')`）
- **状态**：`Shipped`
- **遵循约束**：[`AGENTS.md`](../../AGENTS.md)、[`docs/architecture/layering-and-api.md`](../architecture/layering-and-api.md)、[`docs/architecture/styling-and-theming.md`](../architecture/styling-and-theming.md)

---

## 1. 定位与核心价值

`DataGrid` 是面向数据运营台、多维表格（Linear / Feishu Base / Airtable 风格）、资产清单与批处理工作台的高阶虚拟化数据表格组件（零外部可选依赖）：

- **高性能行虚拟化**：内置前缀和变高虚拟滚动视窗（支持展开行实时 `ResizeObserver` 高度测量与过滤缩容防白屏钳位），支持万级数据平滑滚动且零外部虚拟列表依赖。
- **列工程能力**：拖拽与键盘（`role="separator"`）调整列宽（含指针捕获与 `Escape`/失焦取消守卫）、单列/多列排序（`Shift+Click` 多级排序与缺失值恒居末尾）、左右固定列（Sticky Pinning 含 RTL 适配滚动边缘阴影）、连续多选不透明列显隐浮层（`PopoverAdapter`）。
- **检索、筛选与选择**：内置轻量工具栏（快速搜索过滤、密度切换、列显隐、导出回调插槽、选中行批量操作条），支持单选/多选、`Shift+Click` 区间连选与表头三态全选。
- **行内编辑与键盘网格导航**：支持单元格 `Arrow` 键漫游、`Home`/`End`、`Enter` / 双击进入行内编辑（受控 `onCellCommit`，兼容 CJK IME `isComposing` 守卫）、`Escape` 取消编辑、可选行展开详情抽屉（`renderExpandedRow`）。
- **无头与设计一致性**：完整支持 `unstyled`、`classNames?: Partial<Record<DataGridSlot, string>>`、`labels` 英文默认文案覆写、RTL 逻辑属性、浅色/暗色与全套 Tender Silk 主题。

---

## 2. 目录规划

```text
src/components/data-grid/
├── index.ts             # 显式具名导出（零 export *，零 optional peer）
├── types.ts             # DataGridColumn<T>、排序/筛选/选区状态、DataGridSlot、DataGridLabels
├── gridUtils.ts         # 稳定排序、筛选、粘性列偏移计算、虚拟窗口切片纯函数
├── DataGrid.tsx         # 主组件实现（虚拟滚动、列宽拖拽、键盘导航、行内编辑、行展开）
├── data-grid.css        # @layer components.kumi（零 !important，仅消费 --kumi-*）
└── DataGrid.test.tsx    # 虚拟化、排序、筛选、列宽拖拽、区间多选、行内编辑与键盘单测
```

---

## 3. 验收标准（DoD）

1. `pnpm run check` 与 `pnpm run verify:pack`（将 `@jeryfan/kumi/data-grid` 纳入零 peer 矩阵）全绿。
2. Playground 集成真实业务数据工作区（如 `#/data` 或运营台视图），验证大数据集流畅滚动、排序、固定列、列宽拖拽、行内编辑、批量选择、浅/暗色与主题切换，并完成独立审计与 Chromium 视觉验收。
