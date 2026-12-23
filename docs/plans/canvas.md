# `Canvas` 无限节点工作流画布规划

- **组件名**：`Canvas`
- **公开子路径**：
  - `@jeryfan/kumi/canvas`（主入口，零 optional peer）
  - `@jeryfan/kumi/canvas.css`（同时聚合进 `@jeryfan/kumi/styles.css`）
- **归属领域**：`editors`（在 `scripts/check-boundaries.mjs` 登记 `COMPONENT_DOMAINS.set('canvas', 'editors')`）
- **状态**：`Shipped`
- **遵循约束**：[`AGENTS.md`](../../AGENTS.md)、[`docs/architecture/layering-and-api.md`](../architecture/layering-and-api.md)、[`docs/architecture/styling-and-theming.md`](../architecture/styling-and-theming.md)

---

## 1. 定位与核心场景

`Canvas` 是面向 AI 工作流编排（Coze / FlowGram / Dify 风格）、节点管线与多模态创作空间的**高阶无限画布引擎**，零外部可选依赖、开箱即用：

- **无限缩放与平移视口**：双层自适应点阵背景、光标锚定缩放（`Ctrl/Cmd + Wheel` 与触控板双指捏合）、Firefox `deltaMode` 归一化平移、中键 / `Space` 临时抓手拖拽、选择（`V`）与抓手（`H`）模式切换。
- **结构化类型节点卡片**：语义色图标徽章、标题/副标题、运行态脉冲与耗时胶囊（`idle | running | success | error | skipped`）、折叠/展开、自定义节点体（`registry` 强类型渲染或 `renderNode` 回调）、多输入/多输出具名端口（支持分支端口如 `True` / `False`）、可选右下角拖拽调宽。
- **交互式磁吸连线与边中点插入**：动态贝塞尔 / 折线路径、端口类型与连接数校验、防自环与重复连线、运行态流动虚线、**悬停/选中连线中点浮出 `+`（在连线上原子插入新节点）与 `×`（断开连线）操作钮**。
- **工程级编辑体验**：框选多选（Marquee）、多选协同拖拽、实时磁吸对齐参考线（Snap Hairlines）、可选网格吸附、纯 TS 分层 DAG 自动排版（`autoLayout`，支持 `LR` / `TB` 且安全处理环与多连通分量）、拖拽合并 Undo/Redo 历史栈、全套键盘快捷键与 `serialize` / `deserialize` 持久化。
- **精致悬浮交互件**：底部居中磨砂控制坞（模式切换、添加节点、自动排版、网格吸附、撤销/重做、缩放预设、适应画布、小地图开关）、右下角可点击/拖拽视口框的交互式小地图（`CanvasMinimap`），以及画布/节点右键菜单（遵循 `contextMenu?: boolean` 与结构兼容 `CanvasMenuItem` 契约，零 `.d.ts` 私有类型泄漏）。

---

## 2. 目录规划与边界约束

```text
src/components/canvas/
├── index.ts              # 显式具名导出（零 export *，零 optional peer）
├── types.ts              # 全量公开类型、CanvasSlot、CanvasLabels、CanvasMenuItem
├── geometry.ts           # 纯数学：视口坐标变换、贝塞尔/折线路径与中点计算、磁吸对齐计算、框选相交
├── layout.ts             # 纯 TS 分层 DAG 自动布局（LR / TB，环与孤立节点安全）
├── registry.ts           # createCanvasRegistry<TNodeMap>() 强类型节点注册表
├── controller.ts         # createCanvasController<TNodeMap>() SSR-safe 状态核（Undo/Redo、序列化、批处理）
├── CanvasEdges.tsx       # SVG 连线层、临时连线预览、箭头定义、流动动画、边中点 + / × 悬浮控件
├── CanvasNodeCard.tsx    # 节点卡片外壳、状态徽章、端口热区与连接交互、折叠与缩放手柄
├── CanvasControls.tsx    # 底部磨砂控制坞（复用 DropdownMenuAdapter / TooltipAdapter）
├── CanvasMinimap.tsx     # 右下角交互式缩略小地图
├── Canvas.tsx            # 主画布入口（双模式：Controller 驱动 + 声明式受控/非受控）
├── canvas.css            # @layer components.kumi（零 !important，仅派生自 --kumi-*）
├── controller.test.ts    # 状态核、Undo/Redo、连接校验、自动布局、序列化单测
└── Canvas.test.tsx       # 渲染、拖拽、连线、中点插入、键盘快捷键、无头/RTL/单测
```

### 架构不变量

- 仅依赖 `L0`（`src/utils/`、`src/themes/`）与 `L1`（`src/adapters/`、`src/provider/`），严禁跨领域导入 `shell` / `viewers` / `ai`。
- 公开类型 `CanvasMenuItem` 采用独立语义命名与结构兼容定义，绝不在 `.d.ts` 中引用 `../adapters/*`。
- 画布世界坐标系容器固定 `dir="ltr"`，外围控制坞、小地图与弹层遵循 `useKumi().dir`（RTL 安全）。
- 根节点在 `!unstyled` 时输出 `data-kumi-scope=""`，支持 `unstyled`、`classNames?: Partial<Record<CanvasSlot, string>>`、`labels` 英文默认文案覆写、`ref` 与标准 `HTMLAttributes` 透传。

---

## 3. 验收标准（DoD）

1. `pnpm run check`（格式化、边界、Craft、构建、全量 TS、Oxlint 零警告、Vitest 全绿）。
2. `pnpm run verify:pack` 将 `@jeryfan/kumi/canvas` 纳入零 peer 矩阵（`Node16` / `NodeNext` / `Bundler`、`skipLibCheck: false`）全绿。
3. Playground 新增 `#/canvas`（**Flow Canvas**）工作区并接入 Task View，实机 Chromium 验证浅色/暗色/丝绸主题、拖拽节点、连线、中点插入、自动排版、小地图导航、工作流运行动画与零控制台报错，完成至少两轮独立审计与精修打磨。
