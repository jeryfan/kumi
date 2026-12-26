// Serene editorial overview page for @jeryfan/kumi with clean install bar and domain-grouped interactive component catalog (playground-only).
import { ArrowUpRight, Blocks, Bot, Check, Code2, Copy, Eye, Search } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  COMPONENT_CATALOG,
  DOMAIN_GROUPS,
  type ComponentCatalogItem,
  type ComponentDemoId,
  type ComponentDomainId
} from './catalog.js'
import { useStudioSettings } from './studioSettings.js'

const INSTALL_SNIPPETS: Readonly<Record<'pnpm' | 'npm' | 'yarn', string>> = {
  pnpm: 'pnpm add @jeryfan/kumi',
  npm: 'npm install @jeryfan/kumi',
  yarn: 'yarn add @jeryfan/kumi'
}

const DOMAIN_LABEL_ZH: Readonly<Record<ComponentDomainId, string>> = {
  shell: '工作台壳',
  viewers: '文件浏览与标注',
  editors: '编辑与空间画布',
  ai: 'AI 交互套件'
}

const SOFT_FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/25'

function DomainIcon({ domain }: { readonly domain: ComponentDomainId }): ReactNode {
  switch (domain) {
    case 'shell':
      return <Blocks size={13.5} aria-hidden="true" />
    case 'viewers':
      return <Eye size={13.5} aria-hidden="true" />
    case 'editors':
      return <Code2 size={13.5} aria-hidden="true" />
    case 'ai':
      return <Bot size={13.5} aria-hidden="true" />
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
  const { settings } = useStudioSettings()
  const isZh = settings.language === 'zh-CN'
  const [pkgMgr, setPkgMgr] = useState<'pnpm' | 'npm' | 'yarn'>('pnpm')
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const handleCopyInstall = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return
    void navigator.clipboard
      .writeText(INSTALL_SNIPPETS[pkgMgr])
      .then(() => {
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current)
        }
        setCopied(true)
        copyTimerRef.current = window.setTimeout(() => {
          setCopied(false)
          copyTimerRef.current = null
        }, 1400)
      })
      .catch(() => {
        // Why: clipboard write may be denied in sandboxed preview environments.
      })
  }

  return (
    <div className="h-full min-h-0 w-full overflow-y-auto bg-kumi-bg">
      <div className="mx-auto max-w-5xl space-y-12 px-6 py-12 md:px-10 md:py-14">
        {/* Serene Editorial Header */}
        <section className="space-y-5">
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight text-kumi-fg sm:text-[28px]">
              @jeryfan/kumi
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-relaxed text-kumi-fg-muted">
              {isZh
                ? '面向现代工作台、全格式文件浏览、视觉标注、自由画布、工作流与 AI Agent 的 React 19 高阶组件体系。'
                : 'Turnkey React 19 surfaces for workspaces, file viewers, visual markup, canvases, workflows, and AI agents.'}
            </p>
          </div>

          {/* Clean Install Bar + Quiet Search Trigger */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex h-9 items-center gap-1 rounded-lg border border-kumi-border/75 bg-kumi-surface p-1 shadow-xs">
              <div
                role="tablist"
                aria-label={isZh ? '包管理器' : 'Package manager'}
                className="inline-flex items-center rounded-md bg-kumi-surface-subtle/80 p-0.5"
              >
                {(['pnpm', 'npm', 'yarn'] as const).map((mgr) => {
                  const active = pkgMgr === mgr
                  return (
                    <button
                      key={mgr}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setPkgMgr(mgr)}
                      className={`h-6 rounded-[5px] px-2 font-mono text-[11px] font-medium transition-colors ${SOFT_FOCUS} ${
                        active
                          ? 'bg-kumi-surface text-kumi-fg shadow-xs'
                          : 'text-kumi-fg-muted hover:text-kumi-fg'
                      }`}
                    >
                      {mgr}
                    </button>
                  )
                })}
              </div>

              <code className="px-2.5 font-mono text-[12px] text-kumi-fg">
                {INSTALL_SNIPPETS[pkgMgr]}
              </code>

              <button
                type="button"
                onClick={handleCopyInstall}
                title={isZh ? '复制安装命令' : 'Copy install command'}
                aria-label={isZh ? '复制安装命令' : 'Copy install command'}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${SOFT_FOCUS}`}
              >
                {copied ? (
                  <Check size={13} className="text-kumi-success" aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenCommandPalette}
              className={`inline-flex h-9 items-center gap-2 rounded-lg border border-kumi-border/65 bg-kumi-surface-subtle/50 px-3 text-xs text-kumi-fg-muted transition-colors hover:border-kumi-border hover:bg-kumi-surface hover:text-kumi-fg ${SOFT_FOCUS}`}
            >
              <Search size={13} aria-hidden="true" />
              <span>{isZh ? '快速跳转' : 'Quick jump'}</span>
              <kbd className="rounded border border-kumi-border/70 bg-kumi-surface px-1.5 py-0.25 font-mono text-[10px]">
                ⌘K
              </kbd>
            </button>
          </div>
        </section>

        {/* Domain-Grouped Component Catalog */}
        <div className="space-y-10">
          {DOMAIN_GROUPS.map((group) => {
            const items: readonly ComponentCatalogItem[] = COMPONENT_CATALOG.filter(
              (item) => item.domain === group.id
            )
            return (
              <section key={group.id} className="space-y-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold tracking-tight text-kumi-fg">
                    <span className="text-kumi-fg-muted">
                      <DomainIcon domain={group.id} />
                    </span>
                    <span>{isZh ? DOMAIN_LABEL_ZH[group.id] : group.labelEn}</span>
                  </span>
                  <span className="font-mono text-[11px] text-kumi-fg-muted/70">
                    {items.length}
                  </span>
                  <span className="h-px flex-1 bg-kumi-border/55" aria-hidden="true" />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectComponent(item.id)}
                      className={`group flex flex-col justify-between gap-3 rounded-xl border border-kumi-border/70 bg-kumi-surface p-4 text-start transition-all duration-150 hover:-translate-y-px hover:border-kumi-border-strong/80 hover:shadow-kumi-sm ${SOFT_FOCUS}`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-baseline gap-1.5">
                            <span className="truncate text-[13.5px] font-semibold tracking-tight text-kumi-fg">
                              {item.title}
                            </span>
                            {isZh ? (
                              <span className="truncate text-[11.5px] text-kumi-fg-muted/85">
                                {item.titleZh}
                              </span>
                            ) : null}
                          </div>
                          <ArrowUpRight
                            size={13.5}
                            aria-hidden="true"
                            className="shrink-0 -translate-x-0.5 translate-y-0.5 text-kumi-fg-muted opacity-0 transition-all duration-150 group-hover:translate-x-0 group-hover:translate-y-0 group-hover:opacity-75"
                          />
                        </div>
                        <p className="line-clamp-2 text-[12px] leading-relaxed text-kumi-fg-muted">
                          {isZh ? item.summaryZh : item.summaryEn}
                        </p>
                      </div>

                      <code className="truncate font-mono text-[10.5px] text-kumi-fg-muted/75 transition-colors group-hover:text-kumi-ring">
                        {item.subpath}
                      </code>
                    </button>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}
