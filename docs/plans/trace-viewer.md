# `TraceViewer`（`@jeryfan/kumi/trace-viewer`）

- **状态**：`Shipped`
- **领域**：`viewers`
- **零可选依赖**：是（无 optional peer dependencies）

## 设计目标

为 AI Agent 编排、工作流运行与分布式链路追踪提供开箱即用的层级瀑布流（Waterfall）浏览与检视组件：

1. **严格行对齐的树形瀑布流**：采用统一 CSS Grid 行（左 Span 树 + 可拖拽/键盘调宽分隔条 + 右毫秒刻度瀑布流），彻底杜绝双滚动容器错位。
2. **关键路径与自身耗时**：内置去重、环路防御、合并子区间计算真实 `selfTimeMs` 与端到端关键路径（Critical Path）高亮。
3. **小地图时间窗缩放**：顶部 30px 概览条支持水平拖拽刷选缩放区间与一键 Reset Zoom。
4. **结构化 Span 详情抽屉**：点击任意 Span 展开底部详情（`Overview` / `Input / Output` / `Events`），支持通过 `renderPayload` 无缝组合 `@jeryfan/kumi/json-viewer` 深度检视输入输出负载。
5. **无障碍与契约合规**：WAI-ARIA `treegrid` + roving `tabIndex` 键盘导览、受控/非受控状态、`unstyled` + `classNames`、`labels` 国际文案覆写、RTL 与 `prefers-reduced-motion`。
