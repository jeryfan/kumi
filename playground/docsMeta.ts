// Structured documentation metadata (import paths, peer requirements, code snippets, and API props tables) for all @jeryfan/kumi components (playground-only).
import type { ComponentDemoId } from './catalog.js'

export interface PropDocRow {
  readonly id: string
  readonly prop: string
  readonly type: string
  readonly defaultValue: string
  readonly descriptionZh: string
  readonly descriptionEn: string
}

export interface ComponentDocMeta {
  readonly id: ComponentDemoId
  readonly peerBadgeZh: string
  readonly peerBadgeEn: string
  readonly importStatement: string
  readonly slots: readonly string[]
  readonly usageCode: string
  readonly props: readonly PropDocRow[]
}

export const COMPONENT_DOCS_META: Readonly<Record<ComponentDemoId, ComponentDocMeta>> = {
  'tab-group': {
    id: 'tab-group',
    peerBadgeZh: '零必选依赖 · 可选 @dnd-kit',
    peerBadgeEn: 'Zero peers · optional @dnd-kit',
    importStatement: "import { TabGroup, createTabController } from '@jeryfan/kumi/tab-group'",
    slots: [
      'root',
      'tabBar',
      'tabList',
      'tab',
      'closeButton',
      'actionsButton',
      'panel',
      'panelLoading'
    ],
    usageCode: `import { TabGroup, createTabController } from '@jeryfan/kumi/tab-group'

const controller = createTabController({
  initialTabs: [
    { id: 'overview', title: 'Overview', pinned: true },
    { id: 'tokens', title: 'tokens.css', dirty: true }
  ]
})

export function WorkspaceTabs() {
  return (
    <TabGroup
      controller={controller}
      variant="chrome"
      closeButtonVisibility="auto"
      loadingOverlay
      renderContent={({ tab }) => <div>Active: {tab.title}</div>}
    />
  )
}`,
    props: [
      {
        id: 'controller',
        prop: 'controller',
        type: 'TabControllerHandle<TMap>',
        defaultValue: '—',
        descriptionZh: '受控或命令式多标签控制器，支持 open / close / pin / reorder',
        descriptionEn: 'Imperative tab controller supporting open, close, pin, and reorder'
      },
      {
        id: 'variant',
        prop: 'variant',
        type: "'chrome' | 'underline' | 'pill'",
        defaultValue: "'chrome'",
        descriptionZh: '标签栏视觉风格变体',
        descriptionEn: 'Visual presentation style of the tab strip'
      },
      {
        id: 'closeButtonVisibility',
        prop: 'closeButtonVisibility',
        type: "'always' | 'auto' | 'active' | 'hover'",
        defaultValue: "'auto'",
        descriptionZh: '标签关闭按钮显隐策略（兼容触屏降级）',
        descriptionEn: 'Visibility policy for tab close buttons with touch fallback'
      },
      {
        id: 'loadingOverlay',
        prop: 'loadingOverlay',
        type: 'boolean',
        defaultValue: 'false',
        descriptionZh: '开启后为 loading 标签渲染同级 inert 遮罩与纯旋转指示器',
        descriptionEn: 'Enables sibling inert overlay and spinner-only indicator for loading tabs'
      },
      {
        id: 'contextMenu',
        prop: 'contextMenu',
        type: 'boolean',
        defaultValue: 'true',
        descriptionZh: '是否在标签项上启用右键上下文菜单（永不拦截正文区域）',
        descriptionEn: 'Enables context menu on tab items without intercepting viewport body'
      }
    ]
  },
  'panel-group': {
    id: 'panel-group',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement:
      "import { PanelGroup, createPanelController } from '@jeryfan/kumi/panel-group'",
    slots: ['root', 'branch', 'divider', 'panel', 'panelHeader', 'panelBody', 'panelLoading'],
    usageCode: `import { PanelGroup, createPanelController } from '@jeryfan/kumi/panel-group'

const controller = createPanelController({
  initialRoot: {
    type: 'leaf',
    id: 'main',
    activeItemId: 'doc-1',
    items: [{ id: 'doc-1', type: 'doc', title: 'README.md' }]
  }
})

export function SplitWorkspace() {
  return (
    <PanelGroup
      controller={controller}
      draggable
      preserveState
      renderContent={({ item }) => <div>{item.title}</div>}
    />
  )
}`,
    props: [
      {
        id: 'controller',
        prop: 'controller',
        type: 'PanelControllerHandle',
        defaultValue: '—',
        descriptionZh: '布局树控制器，提供 split / dock / setLayoutMode / undo / redo / serialize',
        descriptionEn:
          'Layout tree controller with split, dock, layout mode, undo/redo, and serialization'
      },
      {
        id: 'preserveState',
        prop: 'preserveState',
        type: 'boolean',
        defaultValue: 'true',
        descriptionZh: '通过 Portal 池在 Split ↔ Grouped 切换与停靠重排时保持子树状态不卸载',
        descriptionEn: 'Preserves subtree DOM state across Split/Grouped switches and dock moves'
      },
      {
        id: 'draggable',
        prop: 'draggable',
        type: 'boolean',
        defaultValue: 'false',
        descriptionZh: '启用五区罗盘停靠拖拽（上/下/左/右/中）与标签拖出',
        descriptionEn: 'Enables 5-zone dock compass dragging and pane tear-out'
      },
      {
        id: 'loadingOverlay',
        prop: 'loadingOverlay',
        type: 'boolean',
        defaultValue: 'false',
        descriptionZh: '为 loading 面板项开启同级 inert 纯旋转加载遮罩',
        descriptionEn: 'Enables sibling inert spinner-only overlay for loading panel items'
      }
    ]
  },
  workbench: {
    id: 'workbench',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement:
      "import { SidebarWorkbench, TabbedWorkbench, WorkbenchRail, WorkbenchSidebar, WorkbenchCanvas, WorkbenchPanel, WorkbenchStatusBar, useWorkbench } from '@jeryfan/kumi/workbench'",
    slots: ['root', 'topBar', 'rail', 'sidebar', 'main', 'bottomPanel', 'rightPanel', 'statusBar'],
    usageCode: `import {
  SidebarWorkbench,
  WorkbenchRail,
  WorkbenchSidebar,
  WorkbenchCanvas,
  WorkbenchPanel,
  WorkbenchStatusBar
} from '@jeryfan/kumi/workbench'

export function StudioAppShell() {
  return (
    <SidebarWorkbench
      surface="flat"
      rail={<WorkbenchRail items={railItems} />}
      sidebar={<WorkbenchSidebar title="Explorer" resizable>…</WorkbenchSidebar>}
      bottomPanel={<WorkbenchPanel title="Output">…</WorkbenchPanel>}
      rightPanel={<WorkbenchPanel title="Outline">…</WorkbenchPanel>}
      statusBar={<WorkbenchStatusBar leading="main" trailing="UTF-8" />}
    >
      <WorkbenchCanvas header={<span>StudioShell.tsx</span>}>Main editor</WorkbenchCanvas>
    </SidebarWorkbench>
  )
}`,
    props: [
      {
        id: 'surface',
        prop: 'surface',
        type: "'framed' | 'flat'",
        defaultValue: "'framed'",
        descriptionZh: 'flat 为零缝隙 1px 像素对齐桌面 IDE 网格，framed 为统一圆角浮卡式工作区',
        descriptionEn:
          'Zero-gap pixel-aligned desktop IDE hairlines (flat) or harmonized rounded cards (framed)'
      },
      {
        id: 'bottomPanel',
        prop: 'bottomPanel / bottomPanelResizable',
        type: 'ReactNode / boolean',
        defaultValue: 'undefined / true',
        descriptionZh: '双布局通用的可折叠、纵向可拖拽/键盘调高底部面板（如终端、输出与问题列表）',
        descriptionEn:
          'Collapsible and vertically resizable bottom drawer shared by both SidebarWorkbench and TabbedWorkbench'
      },
      {
        id: 'rightPanel',
        prop: 'rightPanel / rightPanelResizable',
        type: 'ReactNode / boolean',
        defaultValue: 'undefined / true',
        descriptionZh: '双布局通用的可折叠、横向可拖拽/键盘调宽右侧辅助面板',
        descriptionEn:
          'Collapsible and horizontally resizable trailing auxiliary panel on both layouts'
      },
      {
        id: 'workbenchPanel',
        prop: 'WorkbenchPanel / WorkbenchStatusBar',
        type: 'Components',
        defaultValue: '—',
        descriptionZh:
          '统一对齐 40px 头部基线的辅助面板组件与 26px 底部状态栏（含 useWorkbench 上下文钩子）',
        descriptionEn:
          'Pixel-aligned 40px-header auxiliary panel, 26px desktop status bar, and useWorkbench() hook'
      }
    ]
  },
  content: {
    id: 'content',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement: "import { Content } from '@jeryfan/kumi/content'",
    slots: ['root', 'header', 'body', 'inner', 'footer', 'loading', 'dropOverlay'],
    usageCode: `import { Content } from '@jeryfan/kumi/content'

export function ElevatedCard() {
  return (
    <Content
      elevation="md"
      scrollShadow
      resizable={['right', 'bottom']}
      loading={false}
      onFilesDrop={(files) => console.log(files)}
    >
      Scrollable content body
    </Content>
  )
}`,
    props: [
      {
        id: 'elevation',
        prop: 'elevation',
        type: "'none' | 'sm' | 'md' | 'lg'",
        defaultValue: "'none'",
        descriptionZh: '卡片悬浮阴影层级',
        descriptionEn: 'Card surface elevation shadow level'
      },
      {
        id: 'resizable',
        prop: 'resizable',
        type: "boolean | readonly ('top' | 'right' | 'bottom' | 'left')[]",
        defaultValue: 'false',
        descriptionZh: '按边缘列表精细控制四向拖拽调尺寸',
        descriptionEn: 'Granular 4-edge drag-to-resize control'
      },
      {
        id: 'scrollShadow',
        prop: 'scrollShadow',
        type: 'boolean',
        defaultValue: 'false',
        descriptionZh: '内容溢出时自动渲染顶部/底部柔和滚动边缘阴影',
        descriptionEn: 'Renders subtle top/bottom fade edges when content overflows'
      },
      {
        id: 'loading',
        prop: 'loading',
        type: 'boolean',
        defaultValue: 'false',
        descriptionZh: '延迟淡入的毛玻璃纯旋转加载层并保持正文 inert',
        descriptionEn: 'Delayed frosted spinner-only loading overlay with inert body'
      }
    ]
  },
  'tree-view': {
    id: 'tree-view',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement:
      "import { TreeView, TreePathBar, type TreeNodeData } from '@jeryfan/kumi/tree-view'",
    slots: ['root', 'list', 'row', 'chevron', 'icon', 'label', 'badge', 'empty'],
    usageCode: `import { TreeView, TreePathBar, type TreeNodeData } from '@jeryfan/kumi/tree-view'

const nodes: readonly TreeNodeData[] = [
  { id: 'src', label: 'src', children: [{ id: 'index', label: 'index.ts' }] }
]

export function FileTree() {
  return (
    <div className="flex flex-col">
      <TreePathBar nodes={nodes} activeId="index" rootLabel="repo" onSelect={console.log} />
      <TreeView
        nodes={nodes}
        defaultExpandedIds={['src']}
        selectionMode="multiple"
        onRename={(node, nextName) => console.log(node.id, nextName)}
      />
    </div>
  )
}`,
    props: [
      {
        id: 'nodes',
        prop: 'nodes',
        type: 'readonly TreeNodeData[]',
        defaultValue: '—',
        descriptionZh: '层级树节点数据源（支持懒加载、徽标、禁用与自定义图标）',
        descriptionEn: 'Hierarchical tree data supporting lazy loading, badges, and icons'
      },
      {
        id: 'selectionMode',
        prop: 'selectionMode',
        type: "'none' | 'single' | 'multiple'",
        defaultValue: "'single'",
        descriptionZh: '节点选择模式（支持 Shift/Cmd 范围多选与方向键巡航）',
        descriptionEn: 'Node selection mode with keyboard and modifier range support'
      },
      {
        id: 'searchQuery',
        prop: 'searchQuery',
        type: 'string',
        defaultValue: "''",
        descriptionZh: '关键字过滤并高亮命中字符，自动展开匹配路径',
        descriptionEn: 'Filters visible rows, highlights matches, and expands matching paths'
      },
      {
        id: 'onRename',
        prop: 'onRename',
        type: '(node: TreeNodeData, nextLabel: string) => void',
        defaultValue: 'undefined',
        descriptionZh: 'F2 / 右键触发内联重命名回调',
        descriptionEn: 'Callback invoked after F2 or context-menu inline rename'
      }
    ]
  },
  'command-palette': {
    id: 'command-palette',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement:
      "import { CommandPalette, type CommandItem, type CommandPaletteScope } from '@jeryfan/kumi/command-palette'",
    slots: [
      'root',
      'backdrop',
      'viewport',
      'popup',
      'header',
      'input',
      'body',
      'list',
      'item',
      'footer',
      'scopeBar',
      'scopeTab',
      'footerEnd'
    ],
    usageCode: `import { CommandPalette } from '@jeryfan/kumi/command-palette'

export function WorkspaceCommandMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      placement="bottom"
      inputPosition="bottom"
      scopes={[
        { id: 'all', label: 'All', badge: 12 },
        { id: 'commands', label: 'Commands', badge: 5 },
        { id: 'files', label: 'Files', badge: 7 }
      ]}
      items={[
        { id: 'theme', label: 'Switch Theme', scope: 'commands', shortcut: ['⌘', 'T'] },
        { id: 'tokens', label: 'src/tokens.css', scope: 'files' }
      ]}
    />
  )
}`,
    props: [
      {
        id: 'mode',
        prop: 'mode',
        type: "'modal' | 'inline'",
        defaultValue: "'modal'",
        descriptionZh: '弹窗浮层或内联嵌入式命令面板',
        descriptionEn: 'Modal dialog overlay or embedded inline palette surface'
      },
      {
        id: 'placement',
        prop: 'placement',
        type: "'top' | 'center' | 'bottom'",
        defaultValue: "'top'",
        descriptionZh: '弹窗模式下的停靠位置（支持底部停靠命令面板）',
        descriptionEn: 'Modal viewport alignment including bottom-docked command sheet'
      },
      {
        id: 'inputPosition',
        prop: 'inputPosition',
        type: "'top' | 'bottom'",
        defaultValue: "'top'",
        descriptionZh: '搜索框置于列表顶部或底部（适配底部触发的命令托盘）',
        descriptionEn: 'Places the combobox input above or below the results list'
      },
      {
        id: 'scopes',
        prop: 'scopes',
        type: 'readonly CommandPaletteScope[]',
        defaultValue: 'undefined',
        descriptionZh: '底部菜单作用域切换栏（支持 Ctrl+Tab 循环与方向键导航，不劫持 Tab）',
        descriptionEn: 'Bottom scope filter tabs with Ctrl+Tab cycling and WCAG-safe radiogroup'
      },
      {
        id: 'footerEnd',
        prop: 'footerEnd',
        type: 'ReactNode',
        defaultValue: 'undefined',
        descriptionZh: '底部菜单栏右侧扩展槽位（可放正则/大小写开关或快捷键提示）',
        descriptionEn: 'Trailing slot inside the footer bar beside the scope tabs'
      },
      {
        id: 'loading',
        prop: 'loading',
        type: 'boolean',
        defaultValue: 'false',
        descriptionZh: '异步搜索时展示顶部细条与居中纯旋转指示器（不闪烁空态）',
        descriptionEn: 'Shows top hairline progress and centered spinner without empty-state flash'
      }
    ]
  },
  'element-picker': {
    id: 'element-picker',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement:
      "import { ElementPicker, type ElementPickItem } from '@jeryfan/kumi/element-picker'",
    slots: [
      'root',
      'trigger',
      'overlay',
      'hoverBox',
      'hoverBadge',
      'selectionBox',
      'selectionBadge',
      'notePopover',
      'noteInput',
      'toolbar'
    ],
    usageCode: `import { ElementPicker, type ElementPickItem } from '@jeryfan/kumi/element-picker'
import { useRef, useState } from 'react'

export function VisualInspectorBar() {
  const stageRef = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<readonly ElementPickItem[]>([])
  return (
    <div ref={stageRef}>
      <ElementPicker
        mode="multiple"
        annotatable
        containerRef={stageRef}
        selected={picked}
        onSelectedChange={setPicked}
      />
    </div>
  )
}`,
    props: [
      {
        id: 'active',
        prop: 'active / defaultActive / onActiveChange',
        type: 'boolean',
        defaultValue: 'false',
        descriptionZh: '受控/非受控点选模式开关，激活后悬浮高亮 DOM 并拦截点击框选',
        descriptionEn:
          'Controlled/uncontrolled picking toggle with hover highlight and capture-phase click selection'
      },
      {
        id: 'mode',
        prop: 'mode',
        type: "'single' | 'multiple'",
        defaultValue: "'single'",
        descriptionZh: '单选立即完成或编号多选批量采集元素快照',
        descriptionEn: 'Single-pick completion or numbered multi-element capture'
      },
      {
        id: 'annotatable',
        prop: 'annotatable',
        type: 'boolean',
        defaultValue: 'false',
        descriptionZh: '选中元素后就地弹出微批注输入框，附带修改指令或 AI 提示词',
        descriptionEn:
          'Opens an inline anchored instruction popover immediately after picking an element'
      },
      {
        id: 'containerRef',
        prop: 'containerRef',
        type: 'RefObject<HTMLElement | null>',
        defaultValue: 'undefined',
        descriptionZh:
          '将可点选范围限定在指定容器内（省略时覆盖整页并自动忽略带 data-kumi-picker-ignore 元素）',
        descriptionEn: 'Scopes picking to a target subtree while respecting data-kumi-picker-ignore'
      },
      {
        id: 'renderPopover',
        prop: 'renderPopover',
        type: '(ctx: ElementPickerPopoverContext) => ReactNode',
        defaultValue: 'undefined',
        descriptionZh:
          '自定义批注浮层渲染槽位，透传 item / note / setNote / submit / cancel 替换内置命令胶囊',
        descriptionEn:
          'Custom popover render slot replacing the built-in command capsule with item, note, submit, and cancel controls'
      },
      {
        id: 'pierceShadowDom',
        prop: 'pierceShadowDom',
        type: 'boolean',
        defaultValue: 'true',
        descriptionZh:
          '自动穿透开放 Shadow DOM（如 DocxViewer、Web Components）及同源 iframe 并对齐高亮坐标',
        descriptionEn:
          'Recursively pierces open Shadow DOM roots and same-origin iframes with translated highlight bounds'
      },
      {
        id: 'hitTest',
        prop: 'hitTest',
        type: '(point: ElementPickerPoint) => ElementPickItem | null',
        defaultValue: 'undefined',
        descriptionZh:
          '自定义非 DOM 文件区域命中测试（如 PDF 文本块、Canvas 对象或幻灯片元素），返回 null 时回退 DOM 拾取',
        descriptionEn:
          'Custom virtual hit-test hook for non-DOM regions (PDF blocks, canvas objects, slides); falls back to DOM picking on null'
      }
    ]
  },
  'chat-thread': {
    id: 'chat-thread',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement: "import { ChatThread, type ChatMessage } from '@jeryfan/kumi/chat-thread'",
    slots: ['root', 'header', 'list', 'message', 'composer', 'threadDrawer'],
    usageCode: `import { ChatThread } from '@jeryfan/kumi/chat-thread'

export function TeamChannel() {
  return (
    <ChatThread
      variant="channel"
      messages={messages}
      currentUserId="u-1"
      onSendMessage={(draft) => console.log(draft.text)}
      onToggleReaction={(id, emoji) => console.log(id, emoji)}
    />
  )
}`,
    props: [
      {
        id: 'variant',
        prop: 'variant',
        type: "'channel' | 'comments'",
        defaultValue: "'channel'",
        descriptionZh: 'IM 频道群聊模式或文档/对象侧边评论流模式',
        descriptionEn: 'Team channel stream or compact object comments variant'
      },
      {
        id: 'messages',
        prop: 'messages',
        type: 'readonly ChatMessage[]',
        defaultValue: '—',
        descriptionZh: '消息时间线数组（支持表情反应、子线程回复、置顶与附件）',
        descriptionEn: 'Messages array with reactions, thread replies, pins, and attachments'
      },
      {
        id: 'onSendMessage',
        prop: 'onSendMessage',
        type: '(draft: ChatComposerSubmit) => void',
        defaultValue: 'undefined',
        descriptionZh: '提交消息回调（支持 @ 成员与 # 频道内联补全）',
        descriptionEn: 'Message submission callback with @mention and #channel completion'
      }
    ]
  },
  'file-viewer': {
    id: 'file-viewer',
    peerBadgeZh: '核心零依赖 · 格式插件按需可选',
    peerBadgeEn: 'Core zero-peer · optional format peers',
    importStatement: "import { FileViewer, createViewerRegistry } from '@jeryfan/kumi/viewer'",
    slots: ['root', 'toolbar', 'rail', 'viewport', 'pluginContent', 'state', 'findBar'],
    usageCode: `import { FileViewer, createViewerRegistry } from '@jeryfan/kumi/viewer'
import { createMarkdownPlugin } from '@jeryfan/kumi/markdown'
import { createMermaidPlugin } from '@jeryfan/kumi/mermaid'

const registry = createViewerRegistry({
  plugins: [createMarkdownPlugin(), createMermaidPlugin()]
})

export function DocumentPreview() {
  return (
    <FileViewer
      registry={registry}
      resource={{ id: 'readme', name: 'README.md', source: { kind: 'text', text: '# Hello Kumi' } }}
    />
  )
}`,
    props: [
      {
        id: 'registry',
        prop: 'registry',
        type: 'ViewerRegistry',
        defaultValue: 'defaultRegistry',
        descriptionZh: '按需注册的格式插件集合（Markdown/Mermaid/Notebook/PDF/DOCX/PPTX/XLSX/ZIP）',
        descriptionEn:
          'Composable plugin registry for document, diagram, office, and archive formats'
      },
      {
        id: 'resource',
        prop: 'resource',
        type: 'ViewerResource | null',
        defaultValue: 'null',
        descriptionZh: '待预览资源（支持 text / bytes / url 流式读取与 AbortController 防竞态）',
        descriptionEn: 'Preview resource supporting text, bytes, and race-safe streaming URLs'
      },
      {
        id: 'toolbar',
        prop: 'toolbar',
        type: 'boolean',
        defaultValue: 'true',
        descriptionZh: '控制顶部集成工具栏（缩放、查找、侧边目录开关、下载）显隐',
        descriptionEn: 'Toggles the integrated top toolbar (zoom, find, rail toggle, download)'
      }
    ]
  },
  'log-viewer': {
    id: 'log-viewer',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement: "import { LogViewer, type LogEntry } from '@jeryfan/kumi/log-viewer'",
    slots: ['root', 'toolbar', 'viewport', 'row', 'detail', 'footer'],
    usageCode: `import { LogViewer } from '@jeryfan/kumi/log-viewer'

export function BuildConsole({ entries }: { entries: readonly LogEntry[] }) {
  return <LogViewer entries={entries} defaultFollow height={420} />
}`,
    props: [
      {
        id: 'entries',
        prop: 'entries',
        type: 'readonly LogEntry[]',
        defaultValue: '—',
        descriptionZh: '结构化日志条目数组，支持级别着色与 JSON 详情展开',
        descriptionEn: 'Structured log entries with severity badges and JSON detail rows'
      },
      {
        id: 'defaultFollow',
        prop: 'defaultFollow',
        type: 'boolean',
        defaultValue: 'true',
        descriptionZh: '新日志到达时自动跟底，手动上滚自动暂停',
        descriptionEn: 'Auto-scrolls to newest entries and pauses cleanly on upward scroll'
      }
    ]
  },
  'json-viewer': {
    id: 'json-viewer',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement: "import { JsonViewer } from '@jeryfan/kumi/json-viewer'",
    slots: ['root', 'toolbar', 'tree', 'node', 'raw'],
    usageCode: `import { JsonViewer } from '@jeryfan/kumi/json-viewer'

export function PayloadInspector({ data }: { data: unknown }) {
  return <JsonViewer data={data} defaultExpandDepth={2} searchable />
}`,
    props: [
      {
        id: 'data',
        prop: 'data',
        type: 'unknown',
        defaultValue: '—',
        descriptionZh: '任意 JSON 兼容对象、数组或原始值（安全处理循环引用）',
        descriptionEn: 'Any JSON-compatible value with circular-reference protection'
      },
      {
        id: 'defaultExpandDepth',
        prop: 'defaultExpandDepth',
        type: 'number',
        defaultValue: '2',
        descriptionZh: '初始自动展开层级深度',
        descriptionEn: 'Initial tree expansion depth'
      }
    ]
  },
  'trace-viewer': {
    id: 'trace-viewer',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement: "import { TraceViewer, type TraceSpan } from '@jeryfan/kumi/trace-viewer'",
    slots: ['root', 'toolbar', 'minimap', 'list', 'row', 'bar', 'inspector'],
    usageCode: `import { TraceViewer } from '@jeryfan/kumi/trace-viewer'

export function RequestWaterfall({ spans }: { spans: readonly TraceSpan[] }) {
  return <TraceViewer spans={spans} showMinimap highlightCriticalPath />
}`,
    props: [
      {
        id: 'spans',
        prop: 'spans',
        type: 'readonly TraceSpan[]',
        defaultValue: '—',
        descriptionZh: '分布式追踪 Span 列表，自动构造成层级瀑布流与关键路径',
        descriptionEn: 'Trace spans automatically assembled into a hierarchical waterfall'
      },
      {
        id: 'highlightCriticalPath',
        prop: 'highlightCriticalPath',
        type: 'boolean',
        defaultValue: 'true',
        descriptionZh: '高亮端到端阻塞耗时最长的关键路径 Span',
        descriptionEn: 'Highlights spans lying on the end-to-end critical latency path'
      }
    ]
  },
  canvas: {
    id: 'canvas',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement:
      "import { Canvas, type CanvasItem, type CanvasEdge, type CanvasAiContextPayload } from '@jeryfan/kumi/canvas'",
    slots: [
      'root',
      'viewport',
      'grid',
      'world',
      'edgesLayer',
      'guidesLayer',
      'framesLayer',
      'itemsLayer',
      'item',
      'frame',
      'sticky',
      'note',
      'image',
      'link',
      'resizeHandle',
      'marquee',
      'selectionBar',
      'dock'
    ],
    usageCode: `import { Canvas, type CanvasItem, type CanvasEdge } from '@jeryfan/kumi/canvas'
import { useState } from 'react'

export function SpatialBoard() {
  const [items, setItems] = useState<readonly CanvasItem[]>([])
  const [edges, setEdges] = useState<readonly CanvasEdge[]>([])
  return (
    <Canvas
      items={items}
      onItemsChange={setItems}
      edges={edges}
      onEdgesChange={setEdges}
      onSendToAi={(ctx) => console.log(ctx.markdownContext)}
    />
  )
}`,
    props: [
      {
        id: 'items',
        prop: 'items / defaultItems / onItemsChange',
        type: 'readonly CanvasItem[]',
        defaultValue: '[]',
        descriptionZh:
          '支持 sticky / note / image / link / frame / custom 六类空间卡片的对称受控列表',
        descriptionEn:
          'Symmetric controlled/uncontrolled list of sticky, note, image, link, frame, and custom items'
      },
      {
        id: 'edges',
        prop: 'edges / defaultEdges / onEdgesChange',
        type: 'readonly CanvasEdge[]',
        defaultValue: '[]',
        descriptionZh: '自由卡片四边锚点拖拽连线与贝塞尔箭头集合',
        descriptionEn: 'Freeform Bezier connector arrows created by dragging from 4 card anchors'
      },
      {
        id: 'snapToGuides',
        prop: 'snapToGuides',
        type: 'boolean',
        defaultValue: 'true',
        descriptionZh: '拖拽卡片时 6px 磁吸对齐与参考线显示（按住 Alt 可临时绕过）',
        descriptionEn: 'Magnetic 6px alignment snapping with guide lines (hold Alt to bypass)'
      },
      {
        id: 'onSendToAi',
        prop: 'onSendToAi',
        type: '(payload: CanvasAiContextPayload) => void',
        defaultValue: 'undefined',
        descriptionZh:
          '多选卡片悬浮条显示「Send to AI」按钮，一键汇总选中卡片与连线语义为结构化 Markdown 上下文',
        descriptionEn:
          'Enables Send to AI action in the selection bar, emitting structured markdown context'
      }
    ]
  },
  workflow: {
    id: 'workflow',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement:
      "import { Workflow, WorkflowToolbar, WorkflowNodeDrawer, WorkflowInputFieldEditor, WorkflowHttpConfigEditor, WorkflowCodeConfigEditor, WorkflowIterationConfigEditor, WorkflowErrorHandlingSection, WorkflowRunPanel } from '@jeryfan/kumi/workflow'",
    slots: [
      'root',
      'viewport',
      'node',
      'edge',
      'controls',
      'minimap',
      'toolbar',
      'drawer',
      'resizeHandle'
    ],
    usageCode: `import {
  Workflow,
  WorkflowToolbar,
  WorkflowNodeDrawer,
  WorkflowInputFieldEditor,
  WorkflowErrorHandlingSection,
  inputFieldsToOutputSchemas,
  inputFieldsToRunFields,
  createWorkflowController,
  createWorkflowRegistry
} from '@jeryfan/kumi/workflow'

export function WorkflowStudio() {
  return (
    <div className="relative h-full w-full">
      <Workflow
        controller={controller}
        registry={registry}
        portLabels={false}
        nodeIconStyle="solid"
        controlsLayout="rail"
        showMinimap
      />
      <WorkflowToolbar
        running={isRunning}
        onRun={handleRunFlow}
        onStop={handleStopFlow}
        checklistActive={checklistOpen}
        onToggleChecklist={toggleChecklist}
        envActive={envOpen}
        onToggleEnv={toggleEnv}
        variablesActive={varsOpen}
        onToggleVariables={toggleVars}
      />
      <WorkflowNodeDrawer appearance="floating" resizable title="Start" onClose={handleClose}>
        <WorkflowInputFieldEditor
          fields={startFields}
          onChange={(next) => {
            setStartFields(next)
            controller.updateNode('start', { outputsSchema: inputFieldsToOutputSchemas(next, 'start') })
          }}
        />
      </WorkflowNodeDrawer>
    </div>
  )
}`,
    props: [
      {
        id: 'controller',
        prop: 'controller',
        type: 'CanvasControllerHandle',
        defaultValue: '—',
        descriptionZh: '画布状态与命令控制器（节点增删、连线、自动排版、Undo/Redo、DSL 序列化）',
        descriptionEn:
          'Graph state controller with node/edge mutations, auto-layout, undo/redo, and DSL serialization'
      },
      {
        id: 'input-field-editor',
        prop: 'WorkflowInputFieldEditor',
        type: '8 field types + Modal',
        defaultValue: '—',
        descriptionZh:
          'Start 节点字段构建器（短文本/段落/下拉/数字/勾选/单文件/文件列表/JSON 弹窗配置 + 系统变量，自动派生输出 Schema 与运行表单）',
        descriptionEn:
          'Start-node schema builder modal (8 typed fields including File & File List + System Variables) with schema/run-form converters'
      },
      {
        id: 'generic-node-editors',
        prop: 'WorkflowNodeEditors',
        type: '7 generic editors',
        defaultValue: '—',
        descriptionZh:
          '通用内置节点配置套件（HTTP 全量配置、Code、Iteration/Loop、Variable Aggregator/Assigner、End 输出映射与通用重试/Fail Branch；不内置 LLM 节点，留给宿主自由扩展）',
        descriptionEn:
          'Domain-agnostic built-in node editors (HTTP, Code, Iteration/Loop, Aggregator, Assigner, End, Error/Retry/Fail Branch); advanced nodes stay host-extensible'
      },
      {
        id: 'workflow-toolbar',
        prop: 'WorkflowToolbar',
        type: 'WorkflowToolbarProps',
        defaultValue: 'floating',
        descriptionZh:
          '顶部悬浮编排工具栏（Run/Stop 主按钮、Checklist 校验、ENV/CONV 变量与 Variables 检视切换）',
        descriptionEn:
          'Floating top studio orchestration toolbar with Run/Stop, Checklist, ENV/CONV, and Variables triggers'
      },
      {
        id: 'appearance',
        prop: 'appearance',
        type: "'docked' | 'floating'",
        defaultValue: "'docked'",
        descriptionZh:
          '统一支持悬浮圆角卡片或贴边停靠（覆盖 NodeDrawer、RunPanel、Checklist、EnvPanel 与 VariableInspector）',
        descriptionEn:
          'Unified floating card or docked mode across NodeDrawer, RunPanel, Checklist, EnvPanel, and VariableInspector'
      },
      {
        id: 'run-panel',
        prop: 'WorkflowRunPanel',
        type: 'WorkflowRunPanelProps',
        defaultValue: '—',
        descriptionZh:
          '支持 8 种输入控件（含本地/URL 单文件与文件列表）、4 标签执行追踪瀑布流与历史记录切换',
        descriptionEn:
          'Dynamic run form supporting all 8 field types (including local/URL File & File List), 4-tab tracing waterfall, and history'
      }
    ]
  },
  'code-editor': {
    id: 'code-editor',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement: "import { CodeEditor } from '@jeryfan/kumi/code-editor'",
    slots: ['root', 'toolbar', 'gutter', 'editor', 'findBar', 'statusBar'],
    usageCode: `import { CodeEditor } from '@jeryfan/kumi/code-editor'

export function SnippetEditor({ code, onChange }: { code: string; onChange: (v: string) => void }) {
  return <CodeEditor value={code} onValueChange={onChange} language="typescript" />
}`,
    props: [
      {
        id: 'language',
        prop: 'language',
        type: "'typescript' | 'javascript' | 'json' | 'css' | 'html' | 'python' | 'sql' | 'yaml' | 'markdown' | 'bash' | 'plain'",
        defaultValue: "'plain'",
        descriptionZh: '内置零依赖词法高亮语言',
        descriptionEn: 'Built-in zero-dependency syntax highlighting language'
      },
      {
        id: 'diagnostics',
        prop: 'diagnostics',
        type: 'readonly CodeEditorDiagnostic[]',
        defaultValue: '[]',
        descriptionZh: '行级诊断警告/错误槽位标记与悬浮提示',
        descriptionEn: 'Per-line diagnostic severity markers in the gutter'
      },
      {
        id: 'readOnly',
        prop: 'readOnly',
        type: 'boolean',
        defaultValue: 'false',
        descriptionZh: '只读文档展示模式（保留高亮、选词复制与行内查找）',
        descriptionEn: 'Read-only presentation mode preserving highlight, copy, and find'
      }
    ]
  },
  'markdown-editor': {
    id: 'markdown-editor',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement: "import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'",
    slots: ['root', 'toolbar', 'editor', 'preview', 'outline', 'slashMenu'],
    usageCode: `import { MarkdownEditor } from '@jeryfan/kumi/markdown-editor'
import { MarkdownViewer } from '@jeryfan/kumi/markdown'

export function DocAuthoring({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <MarkdownEditor
      value={value}
      onValueChange={onChange}
      defaultMode="split"
      renderPreview={(src) => <MarkdownViewer source={{ kind: 'text', text: src }} toolbar={false} />}
    />
  )
}`,
    props: [
      {
        id: 'defaultMode',
        prop: 'defaultMode',
        type: "'write' | 'split' | 'preview'",
        defaultValue: "'split'",
        descriptionZh: '纯写作、分屏实时预览或纯预览三态切换',
        descriptionEn: 'Initial write, side-by-side split, or preview mode'
      },
      {
        id: 'renderPreview',
        prop: 'renderPreview',
        type: '(markdown: string) => ReactNode',
        defaultValue: 'undefined',
        descriptionZh: '注入自定义 Markdown 渲染器（如 @jeryfan/kumi/markdown）',
        descriptionEn: 'Custom Markdown renderer injection for split/preview panes'
      }
    ]
  },
  'image-annotator': {
    id: 'image-annotator',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement:
      "import { ImageAnnotator, type ImageAnnotation } from '@jeryfan/kumi/image-annotator'",
    slots: [
      'root',
      'toolbar',
      'stage',
      'image',
      'overlay',
      'pin',
      'commentPopover',
      'sidebar',
      'zoomBar'
    ],
    usageCode: `import { ImageAnnotator, type ImageAnnotation } from '@jeryfan/kumi/image-annotator'
import { useState } from 'react'

export function DesignReviewStage({ src }: { readonly src: string }) {
  const [annotations, setAnnotations] = useState<readonly ImageAnnotation[]>([])
  return (
    <ImageAnnotator
      src={src}
      annotations={annotations}
      onAnnotationsChange={setAnnotations}
      showSidebar
      onExport={(items) => console.log(JSON.stringify(items, null, 2))}
    />
  )
}`,
    props: [
      {
        id: 'src',
        prop: 'src',
        type: 'string',
        defaultValue: '—',
        descriptionZh: '待标注图片地址或 data URI，覆盖层自动按归一化 [0..1] 比例锁定对齐',
        descriptionEn: 'Target image URL or data URI with locked normalized [0..1] vector overlay'
      },
      {
        id: 'annotations',
        prop: 'annotations / defaultAnnotations / onAnnotationsChange',
        type: 'readonly ImageAnnotation[]',
        defaultValue: '[]',
        descriptionZh: '支持 rect / arrow / pin / freehand 四类矢量标注的对称受控状态',
        descriptionEn:
          'Symmetric controlled/uncontrolled normalized annotations (rect, arrow, pin, freehand)'
      },
      {
        id: 'showSidebar',
        prop: 'showSidebar',
        type: 'boolean',
        defaultValue: 'false',
        descriptionZh: '展开右侧标注清单侧栏，与画布选中态和评论弹层双向联动',
        descriptionEn: 'Shows collapsible annotation sidebar synchronized with stage selection'
      },
      {
        id: 'onExport',
        prop: 'onExport',
        type: '(annotations: readonly ImageAnnotation[]) => void',
        defaultValue: 'undefined',
        descriptionZh: '提供后自动在工具栏显示 Export 按钮，导出标准化标注数据供协作或 AI 消费',
        descriptionEn: 'Renders toolbar Export action emitting normalized annotation JSON'
      }
    ]
  },
  inspector: {
    id: 'inspector',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement: "import { PropertyInspector } from '@jeryfan/kumi/inspector'",
    slots: ['root', 'header', 'section', 'field', 'control', 'footer'],
    usageCode: `import { PropertyInspector } from '@jeryfan/kumi/inspector'

export function TokenEditor() {
  return <PropertyInspector sections={sections} values={values} onChange={setValues} />
}`,
    props: [
      {
        id: 'sections',
        prop: 'sections',
        type: 'readonly InspectorSection[]',
        defaultValue: '—',
        descriptionZh: '声明式分组属性结构，内置 14 类无原生控件（含数字拖拽 scrub 与变量选择器）',
        descriptionEn:
          'Declarative sections with 14 non-native schema controls including number scrub'
      },
      {
        id: 'values',
        prop: 'values',
        type: 'InspectorValues',
        defaultValue: '—',
        descriptionZh: '当前属性值字典（配合 defaultValues 展示脏值标记与一键重置）',
        descriptionEn: 'Current values map with dirty tracking and per-field reset'
      }
    ]
  },
  ai: {
    id: 'ai',
    peerBadgeZh: '零必选依赖',
    peerBadgeEn: 'Zero required peers',
    importStatement:
      "import { AgentThread, PromptComposer, MessageBubble, AgentProcessTimeline, ReasoningBlock, ToolCallCard } from '@jeryfan/kumi/ai'",
    slots: [
      'root',
      'message',
      'bubble',
      'quote',
      'attachments',
      'process',
      'reasoning',
      'toolCall',
      'composer',
      'entityChip'
    ],
    usageCode: `import {
  AgentProcessTimeline,
  AgentThread,
  MessageBubble,
  PromptComposer
} from '@jeryfan/kumi/ai'

export function AgentWorkspace() {
  return (
    <div className="flex h-full flex-col">
      <AgentThread
        messages={messages}
        onQuoteMessage={setReplyingTo}
        onEditDraft={handleLosslessEdit}
      />
      <PromptComposer
        layout="auto"
        replyingTo={replyingTo}
        onCancelReply={() => setReplyingTo(null)}
        voiceState={voiceState}
        onVoiceToggle={toggleVoice}
        onSubmit={handleSubmit}
      />
    </div>
  )
}`,
    props: [
      {
        id: 'composer-layout',
        prop: 'PromptComposer.layout',
        type: "'expanded' | 'compact' | 'auto'",
        defaultValue: "'expanded'",
        descriptionZh:
          '桌面多行圆角卡 / 移动端 44px 单行胶囊（点击聚焦平滑展开）/ 按容器宽度自适应',
        descriptionEn:
          'Desktop multi-line card, 44px mobile pill (expands on focus), or responsive auto mode'
      },
      {
        id: 'composer-voice',
        prop: 'PromptComposer.voiceState',
        type: "'idle' | 'recording' | 'transcribing'",
        defaultValue: "'idle'",
        descriptionZh: '语音输入状态（录音三柱声波动画 + 取消/完成、转写态纯旋转指示器）',
        descriptionEn: 'Voice capture state with waveform indicator and transcribing spinner'
      },
      {
        id: 'bubble-edit',
        prop: 'MessageBubble.onEditSubmit',
        type: '(draft: EditableMessageDraft) => void',
        defaultValue: 'undefined',
        descriptionZh: '无损行内编辑提交，完整保留文本、图片/文件附件与微信/企微式引用块',
        descriptionEn:
          'Lossless inline edit submit preserving raw text, media attachments, and quote ref'
      },
      {
        id: 'timeline-steps',
        prop: 'AgentProcessTimeline.steps',
        type: 'readonly AgentProcessStep[]',
        defaultValue: '—',
        descriptionZh:
          '实时流式步骤：thinking / tool / mcp（含 Server 命名空间）/ subagent / status',
        descriptionEn:
          'Real-time steps covering thinking, parallel tools, MCP server namespace, subagents, and status'
      },
      {
        id: 'timeline-turnActive',
        prop: 'AgentProcessTimeline.turnActive',
        type: 'boolean',
        defaultValue: 'true',
        descriptionZh: '活跃轮次守卫：对话结束或中止时自动停止遗留步骤旋转并支持完成态折叠汇总',
        descriptionEn:
          'Guards against orphaned spinners after turn ends and drives auto-collapse summary'
      }
    ]
  }
}
