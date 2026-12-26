// Flagship documentation landing page for @jeryfan/kumi dogfooding TabGroup, CodeEditor, and Content (playground-only).
import { CodeEditor } from '@jeryfan/kumi/code-editor'
import { Content } from '@jeryfan/kumi/content'
import { TabGroup } from '@jeryfan/kumi/tab-group'
import { KUMI_THEME_PRESETS, type KumiThemePresetId } from '@jeryfan/kumi/themes'
import {
  ArrowRight,
  Blocks,
  Bot,
  Check,
  Code2,
  Copy,
  Eye,
  Layers,
  Moon,
  Search,
  Sparkles,
  Sun,
  Terminal
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import {
  COMPONENT_CATALOG,
  DOMAIN_GROUPS,
  type ComponentCatalogItem,
  type ComponentDemoId,
  type ComponentDomainId
} from './catalog.js'
import { COMPONENT_DOCS_META } from './docsMeta.js'
import { useStudioSettings } from './studioSettings.js'

interface ExportMatrixRow {
  readonly id: ComponentDemoId
  readonly title: string
  readonly domain: ComponentDomainId
  readonly subpath: string
  readonly peers: string
  readonly summary: string
}

const INSTALL_SNIPPETS: Readonly<Record<'pnpm' | 'npm' | 'yarn', string>> = {
  pnpm: 'pnpm add @jeryfan/kumi',
  npm: 'npm install @jeryfan/kumi',
  yarn: 'yarn add @jeryfan/kumi'
}

const QUICKSTART_CODE = `import '@jeryfan/kumi/styles.css'
import { KumiProvider } from '@jeryfan/kumi'
import { createThemePreset, getThemePresetVariables } from '@jeryfan/kumi/themes'
import { CommandPalette } from '@jeryfan/kumi/command-palette'

const studioBrand = createThemePreset({
  id: 'studio-brand',
  name: 'Studio Brand',
  extends: 'warm-paper',
  accent: '#2563eb'
})

export function App() {
  const vars = getThemePresetVariables(studioBrand, 'light')
  return (
    <KumiProvider style={vars}>
      <CommandPalette items={items} scopes={scopes} />
    </KumiProvider>
  )
}`

const PRESET_LABEL_ZH: Readonly<Record<KumiThemePresetId, string>> = {
  neutral: '中性默认',
  'warm-paper': '暖纸白',
  celadon: '天青',
  matcha: '抹茶',
  lavender: '丁香',
  amber: '暖杏',
  champagne: '香槟',
  glacier: '冰川',
  pearl: '珠灰'
}

function DomainBadgeIcon({ domain }: { readonly domain: ComponentDomainId }): ReactNode {
  switch (domain) {
    case 'shell':
      return <Blocks size={14} aria-hidden="true" />
    case 'viewers':
      return <Eye size={14} aria-hidden="true" />
    case 'editors':
      return <Code2 size={14} aria-hidden="true" />
    case 'ai':
      return <Bot size={14} aria-hidden="true" />
  }
}

export interface DocsHomePageProps {
  readonly onSelectComponent: (id: ComponentDemoId) => void
  readonly onOpenCommandPalette: () => void
}

export function DocsHomePage({
  onSelectComponent,
  onOpenCommandPalette
}: DocsHomePageProps): ReactNode {
  const { settings, resolvedTheme, updateSettings } = useStudioSettings()
  const isZh = settings.language === 'zh-CN'
  const [pkgTab, setPkgTab] = useState<'pnpm' | 'npm' | 'yarn'>('pnpm')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [matrixQuery, setMatrixQuery] = useState('')
  const [matrixDomain, setMatrixDomain] = useState<'all' | ComponentDomainId>('all')

  const copyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key)
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev))
      }, 1400)
    })
  }

  const matrixRows = useMemo<readonly ExportMatrixRow[]>(() => {
    const q = matrixQuery.trim().toLowerCase()
    return COMPONENT_CATALOG.map((item) => {
      const meta = COMPONENT_DOCS_META[item.id]
      return {
        id: item.id,
        title: isZh ? `${item.title} · ${item.titleZh}` : item.title,
        domain: item.domain,
        subpath: item.subpath,
        peers: isZh ? meta.peerBadgeZh : meta.peerBadgeEn,
        summary: isZh ? item.summaryZh : item.summaryEn
      }
    }).filter((row) => {
      if (matrixDomain !== 'all' && row.domain !== matrixDomain) return false
      if (!q) return true
      return (
        row.title.toLowerCase().includes(q) ||
        row.subpath.toLowerCase().includes(q) ||
        row.summary.toLowerCase().includes(q) ||
        row.peers.toLowerCase().includes(q)
      )
    })
  }, [isZh, matrixDomain, matrixQuery])

  return (
    <div className="h-full min-h-0 w-full overflow-y-auto bg-kumi-bg">
      <div className="mx-auto max-w-6xl space-y-10 px-6 py-10 md:px-10">
        {/* Editorial Hero */}
        <section className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-kumi-border bg-kumi-surface px-2.5 py-1 text-[11px] font-medium text-kumi-fg-muted">
              <Sparkles size={12} className="text-kumi-ring" aria-hidden="true" />
              <span>{isZh ? 'React 19 高阶组件库' : 'React 19 High-Order UI Kit'}</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-kumi-border bg-kumi-surface px-2.5 py-1 font-mono text-[11px] text-kumi-fg-muted">
              27 modules · 4 domains · CSS @layer
            </span>
          </div>

          <div className="max-w-3xl space-y-3">
            <h1 className="text-3xl font-semibold tracking-tight text-kumi-fg sm:text-4xl">
              {isZh
                ? '为工作台、文件预览、视觉标注、画布工作流与 AI Agent 而生的组件体系'
                : 'Crafted React 19 components for workspaces, viewers, visual markup, canvases, workflows & AI agents'}
            </h1>
            <p className="text-sm leading-relaxed text-kumi-fg-muted sm:text-[15px]">
              {isZh
                ? '@jeryfan/kumi 聚焦中大型桌面与 Web 应用中真正复杂的高阶交互面——零必选第三方 Peer、零 !important、完整无头插槽、开箱即用无需 Provider，并原生支持 Tailwind v4、9 套调色板与自定义主题派生。'
                : '@jeryfan/kumi focuses on the genuinely hard surfaces of modern web & desktop software — zero required peer dependencies, zero !important, unstyled headless slots, standalone rendering, 9 built-in palettes, and custom theme derivation.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onSelectComponent('workflow')}
              className="inline-flex h-9 items-center gap-2 rounded-kumi-md bg-kumi-accent px-4 text-xs font-medium text-kumi-accent-fg shadow-xs transition-opacity hover:opacity-92"
            >
              <span>{isZh ? '体验工作流编排 Workflow' : 'Explore Workflow'}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onSelectComponent('canvas')}
              className="inline-flex h-9 items-center gap-2 rounded-kumi-md border border-kumi-border-strong bg-kumi-surface px-4 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
            >
              <span>{isZh ? '体验自由画布 Canvas' : 'Try Freeform Canvas'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="inline-flex h-9 items-center gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface-subtle px-3.5 text-xs text-kumi-fg-muted transition-colors hover:border-kumi-border-strong hover:text-kumi-fg"
            >
              <Search size={13} aria-hidden="true" />
              <span>{isZh ? '快速搜索组件' : 'Search components'}</span>
              <kbd className="rounded border border-kumi-border bg-kumi-surface px-1.5 py-0.5 font-mono text-[10px]">
                ⌘K
              </kbd>
            </button>
          </div>
        </section>

        {/* Quick Install + Live Theme Studio Strip */}
        <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <Content
            shadow="sm"
            padding="none"
            className="flex flex-col overflow-hidden lg:col-span-7"
            header={
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-kumi-fg">
                  <Terminal size={13} className="text-kumi-fg-muted" aria-hidden="true" />
                  <span>{isZh ? '快速安装与自定义主题上手' : 'Installation & Custom Themes'}</span>
                </span>
                <button
                  type="button"
                  onClick={() => copyText('install', INSTALL_SNIPPETS[pkgTab])}
                  className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                >
                  {copiedKey === 'install' ? (
                    <Check size={11} className="text-kumi-success" aria-hidden="true" />
                  ) : (
                    <Copy size={11} aria-hidden="true" />
                  )}
                  <span>
                    {copiedKey === 'install'
                      ? isZh
                        ? '已复制'
                        : 'Copied'
                      : INSTALL_SNIPPETS[pkgTab]}
                  </span>
                </button>
              </div>
            }
          >
            <div className="flex h-full flex-col">
              <TabGroup
                variant="underline"
                size="sm"
                className="h-auto shrink-0"
                classNames={{ viewport: 'flex-none' }}
                activeId={pkgTab}
                onActiveChange={(next) => {
                  if (next === 'pnpm' || next === 'npm' || next === 'yarn') setPkgTab(next)
                }}
                items={[
                  { id: 'pnpm', title: 'pnpm', closable: false },
                  { id: 'npm', title: 'npm', closable: false },
                  { id: 'yarn', title: 'yarn', closable: false }
                ]}
                renderContent={(tab) => {
                  const cmd =
                    tab.id === 'npm'
                      ? INSTALL_SNIPPETS.npm
                      : tab.id === 'yarn'
                        ? INSTALL_SNIPPETS.yarn
                        : INSTALL_SNIPPETS.pnpm
                  return (
                    <div className="flex items-center justify-between gap-3 border-b border-kumi-border/70 bg-kumi-surface-subtle/60 px-4 py-2.5 font-mono text-xs text-kumi-fg">
                      <code>{cmd}</code>
                    </div>
                  )
                }}
              />
              <div className="min-h-[252px] flex-1 overflow-hidden">
                <CodeEditor
                  value={QUICKSTART_CODE}
                  language="typescript"
                  readOnly
                  toolbar={false}
                  statusBar={false}
                  className="h-full border-0"
                />
              </div>
            </div>
          </Content>

          <Content
            shadow="sm"
            padding="md"
            className="flex flex-col justify-between gap-4 lg:col-span-5"
            header={
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-kumi-fg">
                  <Layers size={13} className="text-kumi-fg-muted" aria-hidden="true" />
                  <span>
                    {isZh ? '实时调色板预设（9 套 + 自定义）' : 'Theme Presets (9 + Custom)'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({ themeMode: resolvedTheme === 'dark' ? 'light' : 'dark' })
                  }
                  className="inline-flex h-6 items-center gap-1 rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2 text-[11px] font-medium text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg"
                >
                  {resolvedTheme === 'dark' ? (
                    <Sun size={11} aria-hidden="true" />
                  ) : (
                    <Moon size={11} aria-hidden="true" />
                  )}
                  <span>
                    {resolvedTheme === 'dark' ? (isZh ? '浅色' : 'Light') : isZh ? '深色' : 'Dark'}
                  </span>
                </button>
              </div>
            }
          >
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-kumi-fg-muted">
                {isZh
                  ? '纯 CSS 变量令牌体系（@layer theme.kumi），支持在右上角「主题」面板使用取色器自由派生并保存命名主题，点击即刻切换全站预览：'
                  : 'Pure CSS variable tokens inside @layer theme.kumi. Click Theme in the top bar to craft and persist your own custom named presets with live color pickers:'}
              </p>
              <div className="grid grid-cols-3 gap-2">
                {Object.values(KUMI_THEME_PRESETS).map((preset) => {
                  const active = !settings.activeCustomThemeId && settings.themePreset === preset.id
                  const palette = resolvedTheme === 'dark' ? preset.dark : preset.light
                  const bgSwatch = palette.bg ?? (resolvedTheme === 'dark' ? '#0e0f12' : '#fafafa')
                  const surfaceSwatch =
                    palette.surface ?? (resolvedTheme === 'dark' ? '#15171b' : '#ffffff')
                  const ringSwatch =
                    palette.ring ?? (resolvedTheme === 'dark' ? '#7ba3be' : '#4b718a')
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        updateSettings({ themePreset: preset.id, activeCustomThemeId: null })
                      }
                      className={`flex flex-col gap-1.5 rounded-kumi-md border p-2 text-start transition-colors ${
                        active
                          ? 'border-kumi-ring bg-kumi-surface text-kumi-fg shadow-xs'
                          : 'border-kumi-border bg-kumi-surface-subtle/50 text-kumi-fg-muted hover:border-kumi-border-strong hover:text-kumi-fg'
                      }`}
                    >
                      <span className="flex items-center gap-1" aria-hidden="true">
                        <span
                          className="h-3 w-3 rounded-full border border-kumi-fg/15"
                          style={{ backgroundColor: bgSwatch }}
                        />
                        <span
                          className="h-3 w-3 rounded-full border border-kumi-fg/15"
                          style={{ backgroundColor: surfaceSwatch }}
                        />
                        <span
                          className="h-3 w-3 rounded-full border border-kumi-fg/20"
                          style={{ backgroundColor: ringSwatch }}
                        />
                      </span>
                      <span className="truncate text-[11px] font-medium">
                        {isZh ? PRESET_LABEL_ZH[preset.id] : preset.name}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          </Content>
        </section>

        {/* 4-Domain Component Directory */}
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-kumi-fg">
                {isZh ? '四大领域组件目录' : 'Four-Domain Component Directory'}
              </h2>
              <p className="mt-0.5 text-xs text-kumi-fg-muted">
                {isZh
                  ? '每个组件独立子路径按需引入，内置交互示例、源码片段与完整 API 参考'
                  : 'Tree-shakeable per-component subpaths with live interactive stages, code, and API docs'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {DOMAIN_GROUPS.map((group) => {
              const items: readonly ComponentCatalogItem[] = COMPONENT_CATALOG.filter(
                (item) => item.domain === group.id
              )
              return (
                <Content
                  key={group.id}
                  shadow="sm"
                  padding="md"
                  header={
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-kumi-fg">
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-kumi-sm border border-kumi-border bg-kumi-surface-subtle text-kumi-ring">
                          <DomainBadgeIcon domain={group.id} />
                        </span>
                        <span>{isZh ? group.labelZh : group.labelEn}</span>
                      </span>
                      <span className="rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted">
                        {items.length}
                      </span>
                    </div>
                  }
                >
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectComponent(item.id)}
                        className="group flex flex-col gap-0.5 rounded-kumi-md border border-transparent px-2.5 py-2 text-start transition-colors hover:border-kumi-border hover:bg-kumi-surface-subtle/80"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-xs font-medium text-kumi-fg group-hover:text-kumi-ring">
                            {item.title}
                          </span>
                          {isZh ? (
                            <span className="truncate text-[11px] text-kumi-fg-muted">
                              {item.titleZh}
                            </span>
                          ) : null}
                        </div>
                        <span className="line-clamp-1 text-[11px] text-kumi-fg-muted">
                          {isZh ? item.summaryZh : item.summaryEn}
                        </span>
                      </button>
                    ))}
                  </div>
                </Content>
              )
            })}
          </div>
        </section>

        {/* Subpath & Zero-Peer Matrix */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-kumi-fg">
                {isZh ? '子路径导出与依赖矩阵' : 'Subpath Exports & Peer Matrix'}
              </h2>
              <p className="mt-0.5 text-xs text-kumi-fg-muted">
                {isZh
                  ? '按领域或关键词筛选全部组件子路径，点击直达交互文档页'
                  : 'Filter every component subpath by domain or keyword and jump straight into its docs'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-kumi-md border border-kumi-border bg-kumi-surface p-0.5">
                {(['all', 'shell', 'viewers', 'editors', 'ai'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setMatrixDomain(d)}
                    className={`rounded-kumi-sm px-2 py-1 text-[11px] font-medium capitalize transition-colors ${
                      matrixDomain === d
                        ? 'bg-kumi-surface-subtle text-kumi-fg'
                        : 'text-kumi-fg-muted hover:text-kumi-fg'
                    }`}
                  >
                    {d === 'all' ? (isZh ? '全部' : 'All') : d}
                  </button>
                ))}
              </div>
              <label className="relative inline-flex items-center">
                <Search
                  size={12}
                  className="pointer-events-none absolute start-2.5 text-kumi-fg-muted"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={matrixQuery}
                  onChange={(e) => setMatrixQuery(e.target.value)}
                  placeholder={isZh ? '搜索子路径…' : 'Filter subpaths…'}
                  aria-label={isZh ? '搜索子路径' : 'Filter subpaths'}
                  className="h-7 w-44 rounded-kumi-md border border-kumi-border bg-kumi-surface ps-7 pe-2.5 text-xs text-kumi-fg placeholder:text-kumi-fg-muted focus-visible:border-kumi-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/35"
                />
              </label>
            </div>
          </div>

          <div className="max-h-[440px] overflow-auto rounded-kumi-lg border border-kumi-border bg-kumi-surface shadow-xs">
            <table className="w-full border-collapse text-start text-xs">
              <thead className="sticky top-0 z-10 border-b border-kumi-border bg-kumi-surface-subtle/95 backdrop-blur-xs">
                <tr>
                  <th className="w-[210px] px-3.5 py-2.5 text-start text-[11px] font-semibold text-kumi-fg-muted">
                    {isZh ? '组件' : 'Component'}
                  </th>
                  <th className="w-[100px] px-3.5 py-2.5 text-start text-[11px] font-semibold text-kumi-fg-muted">
                    {isZh ? '领域' : 'Domain'}
                  </th>
                  <th className="w-[240px] px-3.5 py-2.5 text-start text-[11px] font-semibold text-kumi-fg-muted">
                    {isZh ? '子路径导出' : 'Subpath Export'}
                  </th>
                  <th className="w-[190px] px-3.5 py-2.5 text-start text-[11px] font-semibold text-kumi-fg-muted">
                    {isZh ? '依赖策略' : 'Peers'}
                  </th>
                  <th className="px-3.5 py-2.5 text-start text-[11px] font-semibold text-kumi-fg-muted">
                    {isZh ? '核心能力' : 'Capabilities'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-kumi-border/75">
                {matrixRows.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-kumi-surface-subtle/50">
                    <td className="px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() => onSelectComponent(row.id)}
                        className="truncate text-start text-xs font-semibold text-kumi-fg hover:text-kumi-ring hover:underline"
                      >
                        {row.title}
                      </button>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span className="inline-flex items-center rounded-full border border-kumi-border bg-kumi-surface-subtle px-2 py-0.5 font-mono text-[10.5px] text-kumi-fg-muted uppercase">
                        {row.domain}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <code className="font-mono text-[11.5px] text-kumi-ring">{row.subpath}</code>
                    </td>
                    <td className="px-3.5 py-2.5 text-xs text-kumi-fg-muted">{row.peers}</td>
                    <td className="px-3.5 py-2.5 text-xs text-kumi-fg-muted">{row.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}
