# `AI` 智能体对话与任务流套件规划

- **组件名**：`AgentThread`、`ReasoningBlock`、`ToolCallCard`、`PromptComposer`
- **公开子路径**：
  - `@jeryfan/kumi/ai`（主入口，零 optional peer）
  - `@jeryfan/kumi/ai.css`（同时聚合进 `@jeryfan/kumi/styles.css`）
- **归属领域**：`ai`（在 `scripts/check-boundaries.mjs` 登记 `COMPONENT_DOMAINS.set('ai', 'ai')`）
- **状态**：`Shipped`
- **遵循约束**：[`AGENTS.md`](../../AGENTS.md)、[`docs/architecture/layering-and-api.md`](../architecture/layering-and-api.md)、[`docs/architecture/styling-and-theming.md`](../architecture/styling-and-theming.md)

---

## 1. 定位与解耦架构

`@jeryfan/kumi/ai` 解锁 `kumi` 的第四个架构领域（`ai`），提供开箱即用、流式友好、完全不绑定后端协议的现代 AI Agent 界面原语组合：

1. **`AgentThread`**：智能贴底滚动对话容器（用户上滑浏览历史时自动暂停贴底并浮出“回到底部”胶囊按钮，流式输出时不抢夺用户滚动位置）、欢迎/引导提示词空态、按角色渲染的对话消息列表、消息级操作栏（复制、重新生成、编辑/分支回调、自定义扩展操作）、结构化分段渲染（文本/Markdown 注入、思考块、工具调用卡、可点击产物引用卡片）。
2. **`ReasoningBlock`**：可折叠思考/推理过程披露块，流式思考态展示细腻脉动与实时耗时（如 `Thinking · 2.4s` → `Thought for 4.8s`），收起/展开无生硬跳变。
3. **`ToolCallCard`**：结构化工具/函数调用卡片（`pending | running | success | error` 状态指示、工具名、摘要参数、耗时标签、可展开的参数与结果格式化面板、产物打开回调）。
4. **`PromptComposer`**：自适应高度多行输入工作栏（严格守卫 CJK IME `isComposing`，区分 `Enter` 提交与 `Shift+Enter` 换行）、附件预览托盘与文件选择/拖拽回调、底栏模型/模式插槽、发送与流式停止（Stop）一键切换。

### 严格域隔离（`ai` 绝不导入 `viewers`）

- `AgentThread` 通过可选 `renderMarkdown?: (content: string, message: AgentMessage) => ReactNode` 与 `onOpenArtifact?: (artifact: AgentArtifactRef) => void` 实现零耦合组合：默认内置干净轻量的纯文本/代码段落呈现；宿主在应用层可无缝注入 `@jeryfan/kumi/markdown` 渲染富文本，或通过 `PanelGroup` 将产物引用联动到右侧 `@jeryfan/kumi/viewer`。

---

## 2. 目录规划

```text
src/components/ai/
├── index.ts              # 显式具名导出（零 export *，零 optional peer）
├── types.ts              # AgentMessage、AgentMessagePart、ReasoningState、ToolCallItem、AgentArtifactRef、AiLabels、Slot 类型
├── ReasoningBlock.tsx    # 思考过程折叠披露组件
├── ToolCallCard.tsx      # 工具调用与输入/输出检查卡片
├── PromptComposer.tsx    # 自适应输入栏、附件托盘与发送/停止控制
├── AgentThread.tsx       # 贴底流式对话容器与消息编排主件
├── ai.css                # @layer components.kumi（零 !important，仅消费 --kumi-*）
└── AgentThread.test.tsx  # 流式贴底、折叠披露、IME 提交守卫、键盘与 ARIA、无头模式全量单测
```

---

## 3. 验收标准（DoD）

1. `pnpm run check` 与 `pnpm run verify:pack`（将 `@jeryfan/kumi/ai` 纳入零 peer 矩阵）全绿。
2. Playground 新增 `#/agent`（**Agent Studio**）工作区：通过 `PanelGroup` 将左侧 `@jeryfan/kumi/ai` 对话流与右侧 `@jeryfan/kumi/viewer` 实时产物预览联动，支持流式思考、多步工具调用、停止生成与产物切换，经至少两轮独立审计与 Chromium 视觉验收。
