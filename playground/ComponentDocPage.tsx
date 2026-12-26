// Structured Component Documentation page with header, copyable import bar, TabGroup (Preview | Code | API Reference), and Prev/Next pagination (playground-only).
import { CodeEditor } from '@jeryfan/kumi/code-editor'
import { TabGroup } from '@jeryfan/kumi/tab-group'
import { ArrowLeft, ArrowRight, Check, Code2, Copy, Eye, Search, Table2 } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  COMPONENT_CATALOG,
  DOMAIN_GROUPS,
  type ComponentCatalogItem,
  type ComponentDemoId
} from './catalog.js'
import { COMPONENT_DOCS_META } from './docsMeta.js'
import { useStudioSettings } from './studioSettings.js'

export interface ComponentDocPageProps {
  readonly item: ComponentCatalogItem
  readonly stage: ReactNode
  readonly onSelectComponent: (id: ComponentDemoId) => void
}

export function ComponentDocPage({
  item,
  stage,
  onSelectComponent
}: ComponentDocPageProps): ReactNode {
  const { settings } = useStudioSettings()
  const isZh = settings.language === 'zh-CN'
  const meta = COMPONENT_DOCS_META[item.id]
  const domainMeta = DOMAIN_GROUPS.find((g) => g.id === item.domain)
  const [activeDocTab, setActiveDocTab] = useState<'preview' | 'code' | 'api'>('preview')
  const [propQuery, setPropQuery] = useState('')
  const [copiedId, setCopiedId] = useState<'import' | 'code' | null>(null)

  useEffect(() => {
    setActiveDocTab('preview')
    setPropQuery('')
  }, [item.id])

  const copyText = (kind: 'import' | 'code', text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(kind)
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === kind ? null : prev))
      }, 1400)
    })
  }

  const catalogIdx = COMPONENT_CATALOG.findIndex((c) => c.id === item.id)
  const prevItem = catalogIdx > 0 ? COMPONENT_CATALOG[catalogIdx - 1] : null
  const nextItem =
    catalogIdx >= 0 && catalogIdx < COMPONENT_CATALOG.length - 1
      ? COMPONENT_CATALOG[catalogIdx + 1]
      : null

  const filteredProps = useMemo(() => {
    const q = propQuery.trim().toLowerCase()
    if (!q) return meta.props
    return meta.props.filter(
      (row) =>
        row.prop.toLowerCase().includes(q) ||
        row.type.toLowerCase().includes(q) ||
        row.descriptionZh.toLowerCase().includes(q) ||
        row.descriptionEn.toLowerCase().includes(q)
    )
  }, [meta.props, propQuery])

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-kumi-bg">
      {/* Compact Editorial Doc Header */}
      <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b border-kumi-border bg-kumi-surface/65 px-5 py-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-kumi-border bg-kumi-surface px-2 py-0.5 text-[10.5px] font-medium text-kumi-fg-muted">
              {isZh ? domainMeta?.labelZh : domainMeta?.labelEn}
            </span>
            <h1 className="text-base font-semibold tracking-tight text-kumi-fg">
              {item.title}
              {isZh ? (
                <span className="ms-1.5 text-sm font-normal text-kumi-fg-muted">
                  {item.titleZh}
                </span>
              ) : null}
            </h1>
            <span className="rounded-full border border-kumi-border/80 bg-kumi-surface-subtle px-2 py-0.5 text-[10.5px] text-kumi-fg-muted">
              {isZh ? meta.peerBadgeZh : meta.peerBadgeEn}
            </span>
          </div>
          <p className="truncate text-xs text-kumi-fg-muted">
            {isZh ? item.summaryZh : item.summaryEn}
          </p>
        </div>

        <button
          type="button"
          onClick={() => copyText('import', meta.importStatement)}
          title={meta.importStatement}
          className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 font-mono text-[11px] text-kumi-fg-muted transition-colors hover:border-kumi-border-strong hover:text-kumi-fg"
        >
          <span className="max-w-[260px] truncate">{item.subpath}</span>
          {copiedId === 'import' ? (
            <Check size={12} className="flex-shrink-0 text-kumi-success" aria-hidden="true" />
          ) : (
            <Copy size={12} className="flex-shrink-0" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Main Doc Tabs powered by @jeryfan/kumi/tab-group */}
      <div className="min-h-0 flex-1 overflow-hidden">
        <TabGroup
          variant="underline"
          size="sm"
          className="h-full"
          activeId={activeDocTab}
          onActiveChange={(next) => {
            if (next === 'preview' || next === 'code' || next === 'api') {
              setActiveDocTab(next)
            }
          }}
          items={[
            {
              id: 'preview',
              title: isZh ? '交互示例' : 'Preview',
              icon: <Eye size={13} aria-hidden="true" />,
              closable: false
            },
            {
              id: 'code',
              title: isZh ? '代码示例' : 'Code',
              icon: <Code2 size={13} aria-hidden="true" />,
              closable: false
            },
            {
              id: 'api',
              title: isZh ? 'API 参考' : 'API Reference',
              icon: <Table2 size={13} aria-hidden="true" />,
              badge: meta.props.length,
              closable: false
            }
          ]}
          renderContent={(tab) => {
            if (tab.id === 'preview') {
              return <div className="h-full min-h-0 w-full overflow-hidden">{stage}</div>
            }
            if (tab.id === 'code') {
              return (
                <div className="flex h-full min-h-0 flex-col gap-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <code className="rounded-kumi-sm border border-kumi-border bg-kumi-surface px-2.5 py-1 font-mono text-[11.5px] text-kumi-fg">
                      {meta.importStatement}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText('code', meta.usageCode)}
                      className="inline-flex h-7 items-center gap-1.5 rounded-kumi-md border border-kumi-border bg-kumi-surface px-2.5 text-xs font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover"
                    >
                      {copiedId === 'code' ? (
                        <Check size={12} className="text-kumi-success" aria-hidden="true" />
                      ) : (
                        <Copy size={12} aria-hidden="true" />
                      )}
                      <span>
                        {copiedId === 'code'
                          ? isZh
                            ? '已复制代码'
                            : 'Copied'
                          : isZh
                            ? '复制代码'
                            : 'Copy Code'}
                      </span>
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface">
                    <CodeEditor
                      value={meta.usageCode}
                      language="typescript"
                      readOnly
                      className="h-full border-0"
                    />
                  </div>
                </div>
              )
            }
            return (
              <div className="flex h-full min-h-0 flex-col gap-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-medium text-kumi-fg-muted">
                      {isZh ? '样式插槽 classNames:' : 'Style slots:'}
                    </span>
                    {meta.slots.map((slot) => (
                      <code
                        key={slot}
                        className="rounded border border-kumi-border bg-kumi-surface px-1.5 py-0.5 font-mono text-[11px] text-kumi-fg"
                      >
                        {slot}
                      </code>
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
                      value={propQuery}
                      onChange={(e) => setPropQuery(e.target.value)}
                      placeholder={isZh ? '筛选属性…' : 'Filter props…'}
                      aria-label={isZh ? '筛选属性' : 'Filter props'}
                      className="h-7 w-48 rounded-kumi-md border border-kumi-border bg-kumi-surface ps-7 pe-2.5 text-xs text-kumi-fg placeholder:text-kumi-fg-muted focus-visible:border-kumi-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/35"
                    />
                  </label>
                </div>

                <div className="min-h-0 flex-1 overflow-auto rounded-kumi-lg border border-kumi-border bg-kumi-surface">
                  <table className="w-full border-collapse text-start text-xs">
                    <thead className="sticky top-0 z-10 border-b border-kumi-border bg-kumi-surface-subtle/95 backdrop-blur-xs">
                      <tr>
                        <th className="w-[210px] px-3.5 py-2.5 text-start text-[11px] font-semibold text-kumi-fg-muted">
                          {isZh ? '属性名' : 'Prop'}
                        </th>
                        <th className="w-[300px] px-3.5 py-2.5 text-start text-[11px] font-semibold text-kumi-fg-muted">
                          {isZh ? '类型' : 'Type'}
                        </th>
                        <th className="w-[120px] px-3.5 py-2.5 text-start text-[11px] font-semibold text-kumi-fg-muted">
                          {isZh ? '默认值' : 'Default'}
                        </th>
                        <th className="px-3.5 py-2.5 text-start text-[11px] font-semibold text-kumi-fg-muted">
                          {isZh ? '说明' : 'Description'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-kumi-border/75">
                      {filteredProps.length === 0 ? (
                        <tr>
                          <td
                            colSpan={4}
                            className="px-4 py-8 text-center text-xs text-kumi-fg-muted"
                          >
                            {isZh ? '未找到匹配属性' : 'No matching props'}
                          </td>
                        </tr>
                      ) : (
                        filteredProps.map((row) => (
                          <tr
                            key={row.id}
                            className="transition-colors hover:bg-kumi-surface-subtle/50"
                          >
                            <td className="px-3.5 py-2.5 align-top">
                              <code className="font-mono text-xs font-semibold text-kumi-ring">
                                {row.prop}
                              </code>
                            </td>
                            <td className="px-3.5 py-2.5 align-top">
                              <code className="break-all font-mono text-[11.5px] text-kumi-fg">
                                {row.type}
                              </code>
                            </td>
                            <td className="px-3.5 py-2.5 align-top">
                              <code className="font-mono text-[11.5px] text-kumi-fg-muted">
                                {row.defaultValue}
                              </code>
                            </td>
                            <td className="px-3.5 py-2.5 align-top text-xs leading-relaxed text-kumi-fg-muted">
                              {isZh ? row.descriptionZh : row.descriptionEn}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          }}
        />
      </div>

      {/* Slim Previous / Next Documentation Footer */}
      <footer className="flex h-10 flex-shrink-0 items-center justify-between border-t border-kumi-border bg-kumi-surface/55 px-5 text-xs">
        <div>
          {prevItem ? (
            <button
              type="button"
              onClick={() => onSelectComponent(prevItem.id)}
              className="inline-flex items-center gap-1.5 text-kumi-fg-muted transition-colors hover:text-kumi-fg"
            >
              <ArrowLeft size={13} aria-hidden="true" />
              <span>{prevItem.title}</span>
            </button>
          ) : null}
        </div>
        <div>
          {nextItem ? (
            <button
              type="button"
              onClick={() => onSelectComponent(nextItem.id)}
              className="inline-flex items-center gap-1.5 text-kumi-fg-muted transition-colors hover:text-kumi-fg"
            >
              <span>{nextItem.title}</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </footer>
    </div>
  )
}
