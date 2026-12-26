// Full-bleed component documentation viewport rendering Preview, Code, or API Reference tabs controlled by PlaygroundShell (playground-only).
import { CodeEditor } from '@jeryfan/kumi/code-editor'
import { Check, Copy, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ComponentCatalogItem } from './catalog.js'
import { COMPONENT_DOCS_META } from './docsMeta.js'
import { useStudioSettings } from './studioSettings.js'

export type ComponentDocTab = 'preview' | 'code' | 'api'

export interface ComponentDocPageProps {
  readonly item: ComponentCatalogItem
  readonly stage: ReactNode
  readonly activeTab: ComponentDocTab
}

const SOFT_FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/25'

export function ComponentDocPage({ item, stage, activeTab }: ComponentDocPageProps): ReactNode {
  const { settings } = useStudioSettings()
  const isZh = settings.language === 'zh-CN'
  const meta = COMPONENT_DOCS_META[item.id]
  const [propQuery, setPropQuery] = useState('')
  const [copiedKey, setCopiedKey] = useState<'import' | 'code' | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setPropQuery('')
    setCopiedKey(null)
  }, [item.id])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const copyText = (kind: 'import' | 'code', text: string) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current)
        }
        setCopiedKey(kind)
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedKey((prev) => (prev === kind ? null : prev))
          copyTimerRef.current = null
        }, 1400)
      })
      .catch(() => {
        // Why: clipboard access may be blocked in sandboxed preview environments.
      })
  }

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

  if (activeTab === 'preview') {
    return <div className="h-full min-h-0 w-full overflow-hidden bg-kumi-bg">{stage}</div>
  }

  if (activeTab === 'code') {
    return (
      <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-kumi-bg p-5 md:p-6">
        <div className="mx-auto flex h-full min-h-0 w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-kumi-border/75 bg-kumi-surface">
          <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-kumi-border/60 bg-kumi-surface-subtle/45 px-4">
            <button
              type="button"
              onClick={() => copyText('import', meta.importStatement)}
              title={isZh ? '点击复制导入语句' : 'Copy import statement'}
              className={`group flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-start font-mono text-[11.5px] text-kumi-fg-muted transition-colors hover:bg-kumi-surface-hover hover:text-kumi-fg ${SOFT_FOCUS}`}
            >
              <span className="truncate">{meta.importStatement}</span>
              {copiedKey === 'import' ? (
                <Check size={12} className="shrink-0 text-kumi-success" aria-hidden="true" />
              ) : (
                <Copy
                  size={12}
                  className="shrink-0 opacity-0 transition-opacity group-hover:opacity-75"
                  aria-hidden="true"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() => copyText('code', meta.usageCode)}
              className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-kumi-border/70 bg-kumi-surface px-2.5 text-[11.5px] font-medium text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${SOFT_FOCUS}`}
            >
              {copiedKey === 'code' ? (
                <Check size={12} className="text-kumi-success" aria-hidden="true" />
              ) : (
                <Copy size={12} className="text-kumi-fg-muted" aria-hidden="true" />
              )}
              <span>
                {copiedKey === 'code' ? (isZh ? '已复制' : 'Copied') : isZh ? '复制代码' : 'Copy'}
              </span>
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            <CodeEditor
              value={meta.usageCode}
              language="typescript"
              readOnly
              toolbar={false}
              statusBar={false}
              className="h-full border-0"
            />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full min-h-0 w-full overflow-y-auto bg-kumi-bg px-6 py-7 md:px-10">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight text-kumi-fg">
                {item.title}
                {isZh ? (
                  <span className="ms-1.5 text-sm font-normal text-kumi-fg-muted">
                    {item.titleZh}
                  </span>
                ) : null}
              </h2>
              <span className="rounded-md bg-kumi-surface-subtle/85 px-2 py-0.5 text-[11px] text-kumi-fg-muted">
                {isZh ? meta.peerBadgeZh : meta.peerBadgeEn}
              </span>
            </div>
            <p className="max-w-2xl text-[12.5px] leading-relaxed text-kumi-fg-muted">
              {isZh ? item.summaryZh : item.summaryEn}
            </p>
          </div>

          <label className="relative inline-flex items-center">
            <Search
              size={13}
              className="pointer-events-none absolute start-2.5 text-kumi-fg-muted/75"
              aria-hidden="true"
            />
            <input
              type="text"
              value={propQuery}
              onChange={(e) => setPropQuery(e.target.value)}
              placeholder={isZh ? '筛选属性…' : 'Filter props…'}
              aria-label={isZh ? '筛选属性' : 'Filter props'}
              className="h-8 w-52 rounded-lg border border-kumi-border/75 bg-kumi-surface ps-8 pe-3 text-xs text-kumi-fg placeholder:text-kumi-fg-muted/70 transition-colors focus:border-kumi-ring/60 focus:outline-none focus:ring-2 focus:ring-kumi-ring/15"
            />
          </label>
        </div>

        <div className="overflow-hidden rounded-xl border border-kumi-border/75 bg-kumi-surface">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-start text-xs">
              <thead>
                <tr className="border-b border-kumi-border/70 bg-kumi-surface-subtle/50">
                  <th className="w-[210px] px-4 py-2.5 text-start text-[10.5px] font-medium tracking-wider text-kumi-fg-muted uppercase">
                    {isZh ? '属性' : 'Prop'}
                  </th>
                  <th className="w-[290px] px-4 py-2.5 text-start text-[10.5px] font-medium tracking-wider text-kumi-fg-muted uppercase">
                    {isZh ? '类型' : 'Type'}
                  </th>
                  <th className="w-[120px] px-4 py-2.5 text-start text-[10.5px] font-medium tracking-wider text-kumi-fg-muted uppercase">
                    {isZh ? '默认值' : 'Default'}
                  </th>
                  <th className="px-4 py-2.5 text-start text-[10.5px] font-medium tracking-wider text-kumi-fg-muted uppercase">
                    {isZh ? '说明' : 'Description'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-kumi-border/55">
                {filteredProps.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-xs text-kumi-fg-muted">
                      {isZh ? '未找到匹配属性' : 'No matching props'}
                    </td>
                  </tr>
                ) : (
                  filteredProps.map((row) => (
                    <tr key={row.id} className="transition-colors hover:bg-kumi-surface-subtle/40">
                      <td className="px-4 py-3 align-top">
                        <code className="font-mono text-[12px] font-semibold text-kumi-fg">
                          {row.prop}
                        </code>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <code className="break-all font-mono text-[11.5px] text-kumi-ring">
                          {row.type}
                        </code>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <code className="font-mono text-[11.5px] text-kumi-fg-muted">
                          {row.defaultValue}
                        </code>
                      </td>
                      <td className="px-4 py-3 align-top text-[12.5px] leading-relaxed text-kumi-fg-muted">
                        {isZh ? row.descriptionZh : row.descriptionEn}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[11px] font-medium tracking-wider text-kumi-fg-muted uppercase">
            {isZh ? '样式插槽 · classNames' : 'Style Slots · classNames'}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {meta.slots.map((slot) => (
              <code
                key={slot}
                className="rounded-md border border-kumi-border/60 bg-kumi-surface px-2 py-0.5 font-mono text-[11px] text-kumi-fg-muted"
              >
                {slot}
              </code>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
