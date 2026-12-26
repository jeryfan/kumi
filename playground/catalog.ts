// Typed catalog of all 27 @jeryfan/kumi component modules grouped by the 4 architecture domains (playground-only).

export type ComponentDomainId = 'shell' | 'viewers' | 'editors' | 'ai'

export type ComponentDemoId =
  | 'tab-group'
  | 'panel-group'
  | 'workbench'
  | 'content'
  | 'tree-view'
  | 'command-palette'
  | 'chat-thread'
  | 'element-picker'
  | 'file-viewer'
  | 'log-viewer'
  | 'json-viewer'
  | 'trace-viewer'
  | 'image-annotator'
  | 'canvas'
  | 'workflow'
  | 'code-editor'
  | 'markdown-editor'
  | 'inspector'
  | 'ai'

export interface ComponentCatalogItem {
  readonly id: ComponentDemoId
  readonly domain: ComponentDomainId
  readonly title: string
  readonly titleZh: string
  readonly subpath: string
  readonly summaryZh: string
  readonly summaryEn: string
  readonly keywords: readonly string[]
}

export interface DomainGroupMeta {
  readonly id: ComponentDomainId
  readonly labelZh: string
  readonly labelEn: string
}

export const DOMAIN_GROUPS: readonly DomainGroupMeta[] = [
  { id: 'shell', labelZh: '工作台壳 · Shell', labelEn: 'Shell' },
  { id: 'viewers', labelZh: '文件与浏览 · Viewers', labelEn: 'Viewers' },
  { id: 'editors', labelZh: '开发者工作面 · Editors', labelEn: 'Editors' },
  { id: 'ai', labelZh: 'AI 交互表面 · AI', labelEn: 'AI' }
]

export const COMPONENT_CATALOG: readonly ComponentCatalogItem[] = [
  // Shell (8)
  {
    id: 'tab-group',
    domain: 'shell',
    title: 'TabGroup',
    titleZh: '多标签容器',
    subpath: '@jeryfan/kumi/tab-group',
    summaryZh: '固定/预览/加载态、关闭策略、溢出搜索、右键菜单与可选 DnD 排序',
    summaryEn: 'Pinned/preview/loading tabs, close visibility, overflow search, menus, and DnD',
    keywords: ['tabs', 'tabbar', 'dnd', 'sortable', 'loading']
  },
  {
    id: 'panel-group',
    domain: 'shell',
    title: 'PanelGroup',
    titleZh: '分屏停靠',
    subpath: '@jeryfan/kumi/panel-group',
    summaryZh: 'Split ↔ Grouped 状态保活、五区罗盘停靠、最大化与 Undo/Redo',
    summaryEn: 'Split/Grouped portal pooling, 5-zone dock compass, maximize, and Undo/Redo',
    keywords: ['split', 'pane', 'dock', 'layout', 'portal']
  },
  {
    id: 'workbench',
    domain: 'shell',
    title: 'Workbench',
    titleZh: '工作台骨架',
    subpath: '@jeryfan/kumi/workbench',
    summaryZh:
      'SidebarWorkbench 与 TabbedWorkbench 双形态，含四区可调宽面板、pixel-aligned 40px 顶栏与底部状态栏',
    summaryEn:
      'SidebarWorkbench & TabbedWorkbench with resizable rail/sidebar/bottom/right panels and status bar',
    keywords: ['sidebar', 'rail', 'layout', 'shell', 'rightPanel', 'bottomPanel', 'statusBar']
  },
  {
    id: 'content',
    domain: 'shell',
    title: 'Content',
    titleZh: '内容表面',
    subpath: '@jeryfan/kumi/content',
    summaryZh: '卡片阴影、四边拖拽调尺寸、右键菜单、滚动边缘阴影、加载层与文件拖入',
    summaryEn: 'Elevation shadows, 4-edge resize, context menu, scroll shadows, loading, file drop',
    keywords: ['card', 'surface', 'resize', 'shadow', 'context-menu']
  },
  {
    id: 'tree-view',
    domain: 'shell',
    title: 'TreeView',
    titleZh: '虚拟树视图',
    subpath: '@jeryfan/kumi/tree-view',
    summaryZh: 'WAI-ARIA 虚拟化树、横向路径文件树（TreePathBar）、多选、过滤高亮、内联重命名与拖放',
    summaryEn:
      'Virtualized WAI-ARIA tree, horizontal TreePathBar breadcrumb popovers, multi-select, rename, DnD',
    keywords: ['tree', 'files', 'explorer', 'hierarchy', 'breadcrumb', 'path']
  },
  {
    id: 'command-palette',
    domain: 'shell',
    title: 'CommandPalette',
    titleZh: '命令面板',
    subpath: '@jeryfan/kumi/command-palette',
    summaryZh: '多页栈式模糊搜索、底部分类作用域栏、底部抽屉停靠与无文本加载态',
    summaryEn:
      'Multi-page fuzzy palette, bottom scope bar, bottom sheet placement, and spinner loading',
    keywords: ['cmdk', 'search', 'palette', 'shortcuts', 'scopes']
  },
  {
    id: 'chat-thread',
    domain: 'shell',
    title: 'ChatThread',
    titleZh: '频道评论',
    subpath: '@jeryfan/kumi/chat-thread',
    summaryZh: '频道群聊 / 对象评论双形态、表情反应、线程回复、置顶与 @/# 补全',
    summaryEn: 'Channel & comments variants, reactions, thread replies, pins, and @/# mentions',
    keywords: ['chat', 'comments', 'im', 'thread', 'reactions']
  },
  {
    id: 'element-picker',
    domain: 'shell',
    title: 'ElementPicker',
    titleZh: '元素点选器',
    subpath: '@jeryfan/kumi/element-picker',
    summaryZh: '悬浮高亮框选页面元素、↑/↓ 父子层级游走、多选编号批注与结构化 DOM 上下文提取',
    summaryEn:
      'Live hover/click UI element picker, ↑/↓ DOM hierarchy walk, inline notes, and structured context capture',
    keywords: ['picker', 'inspect', 'selector', 'dom', 'visual-context', 'overlay']
  },

  // Viewers (13 modules represented across 5 focused playgrounds)
  {
    id: 'file-viewer',
    domain: 'viewers',
    title: 'FileViewer',
    titleZh: '全格式预览',
    subpath: '@jeryfan/kumi/viewer',
    summaryZh: '统一注册 Markdown/Mermaid/Notebook/JSON/HTML/SVG/PDF/DOCX/PPTX/XLSX/ZIP 离线预览',
    summaryEn:
      'Unified previewer with Markdown, Mermaid, Notebook, JSON, HTML, SVG, PDF, DOCX, PPTX, XLSX, ZIP',
    keywords: ['pdf', 'docx', 'pptx', 'xlsx', 'markdown', 'mermaid', 'notebook', 'archive', 'zip']
  },
  {
    id: 'log-viewer',
    domain: 'viewers',
    title: 'LogViewer',
    titleZh: '虚拟日志流',
    subpath: '@jeryfan/kumi/log-viewer',
    summaryZh: '变高虚拟滚动、级别筛选、搜索高亮、JSON 详情展开与自动跟底',
    summaryEn: 'Variable-height virtualized logs, level filters, JSON expansion, and auto-follow',
    keywords: ['logs', 'console', 'stream', 'terminal']
  },
  {
    id: 'json-viewer',
    domain: 'viewers',
    title: 'JsonViewer',
    titleZh: 'JSON 浏览',
    subpath: '@jeryfan/kumi/json-viewer',
    summaryZh: '树形/源码切换、路径键值搜索高亮、键排序与一键复制 JSONPath',
    summaryEn: 'Tree/raw modes, path/value search highlight, key sort, and JSONPath copy',
    keywords: ['json', 'tree', 'payload', 'inspector']
  },
  {
    id: 'trace-viewer',
    domain: 'viewers',
    title: 'TraceViewer',
    titleZh: '链路瀑布图',
    subpath: '@jeryfan/kumi/trace-viewer',
    summaryZh: '层级耗时瀑布流、关键路径高亮、小地图刷选缩放与 Span 详情抽屉',
    summaryEn:
      'Hierarchical waterfall timeline, critical path, minimap brush zoom, and span drawer',
    keywords: ['trace', 'waterfall', 'spans', 'telemetry', 'observability']
  },
  {
    id: 'image-annotator',
    domain: 'viewers',
    title: 'ImageAnnotator',
    titleZh: '视觉标注器',
    subpath: '@jeryfan/kumi/image-annotator',
    summaryZh:
      '归一化 [0..1] 矢量矩形/箭头/编号图钉/自由画笔、评论弹层、缩放撤销与结构化 JSON 导出',
    summaryEn:
      'Normalized [0..1] rect, arrow, numbered pin comments, freehand draw, undo/redo, zoom, and JSON export',
    keywords: ['image', 'annotate', 'markup', 'pin', 'review', 'screenshot', 'feedback']
  },

  // Editors (5)
  {
    id: 'canvas',
    domain: 'editors',
    title: 'Canvas',
    titleZh: '自由画布',
    subpath: '@jeryfan/kumi/canvas',
    summaryZh:
      '无限自由空间画布、便签/笔记/图片/链接/Frame 画板、8 向拉伸、磁吸参考线、框选连线与发送到 AI',
    summaryEn:
      'Infinite freeform spatial canvas with stickies, notes, images, links, frames, 8-way resize, snap guides, and Send to AI',
    keywords: ['canvas', 'whiteboard', 'board', 'sticky', 'frame', 'spatial', 'moodboard']
  },
  {
    id: 'workflow',
    domain: 'editors',
    title: 'Workflow',
    titleZh: '工作流编排',
    subpath: '@jeryfan/kumi/workflow',
    summaryZh: '独立节点编排画布、子图容器、拖线加节点、小地图、变量芯片编辑器与悬浮可调宽运行抽屉',
    summaryEn:
      'Independent workflow node orchestration, subgraph containers, edge-drop add, variable chips, and floating resizable drawer',
    keywords: ['workflow', 'graph', 'nodes', 'dag', 'flow', 'orchestration']
  },
  {
    id: 'code-editor',
    domain: 'editors',
    title: 'CodeEditor',
    titleZh: '代码编辑',
    subpath: '@jeryfan/kumi/code-editor',
    summaryZh: '零依赖多语言语法高亮、诊断标记槽位、智能缩进与查找替换',
    summaryEn: 'Zero-dep syntax highlighting, diagnostics gutter, smart indent, and find/replace',
    keywords: ['code', 'editor', 'syntax', 'typescript', 'diagnostics']
  },
  {
    id: 'markdown-editor',
    domain: 'editors',
    title: 'MarkdownEditor',
    titleZh: 'MD 编辑',
    subpath: '@jeryfan/kumi/markdown-editor',
    summaryZh: 'Write / Split / Preview 三模式、/ 块命令菜单、实时目录大纲与预览注入',
    summaryEn: 'Write/Split/Preview modes, / slash commands, live outline, and custom preview',
    keywords: ['markdown', 'docs', 'writing', 'outline']
  },
  {
    id: 'inspector',
    domain: 'editors',
    title: 'PropertyInspector',
    titleZh: '属性检视',
    subpath: '@jeryfan/kumi/inspector',
    summaryZh: '14 类无原生表单控件、数字拖拽 scrub、上游变量与模板插值、脏值重置',
    summaryEn: '14 schema-driven controls, number scrub, variable/template fields, and dirty reset',
    keywords: ['properties', 'form', 'schema', 'scrub', 'controls']
  },

  // AI (1 suite, 6 components)
  {
    id: 'ai',
    domain: 'ai',
    title: 'AI Suite',
    titleZh: 'Agent 套件',
    subpath: '@jeryfan/kumi/ai',
    summaryZh:
      'PromptComposer（移动单行↔桌面多行与语音）、MessageBubble（图文/文件/引用与无损编辑）、AgentProcessTimeline（思考/工具/MCP/子代理）与 AgentThread',
    summaryEn:
      'Dual-form PromptComposer, MessageBubble (media/quote/lossless edit), AgentProcessTimeline (Thinking/Tool/MCP/Subagent), and AgentThread',
    keywords: [
      'agent',
      'llm',
      'reasoning',
      'tool',
      'mcp',
      'prompt',
      'bubble',
      'quote',
      'voice',
      'streaming'
    ]
  }
]

export const DEFAULT_COMPONENT_ID: ComponentDemoId = 'tab-group'

export function getCatalogItem(id: string): ComponentCatalogItem {
  return COMPONENT_CATALOG.find((item) => item.id === id) ?? COMPONENT_CATALOG[0]
}
