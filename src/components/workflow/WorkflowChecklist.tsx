'use client'
// Pre-flight WorkflowChecklist validation panel with severity filters and click-to-focus offending nodes.
import { AlertCircle, AlertTriangle, ArrowUpRight, CheckCircle2 } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { DEFAULT_WORKFLOW_CHECKLIST_LABELS, type WorkflowChecklistProps } from './workflowTypes.js'

export function WorkflowChecklist({
  appearance = 'docked',
  issues,
  onSelectIssue,
  filter: controlledFilter,
  defaultFilter = 'all',
  onFilterChange,
  headerExtra,
  emptyState,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowChecklistProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_CHECKLIST_LABELS, ...customLabels }),
    [customLabels]
  )
  const [uncontrolledFilter, setUncontrolledFilter] = useState<'all' | 'error' | 'warning'>(
    defaultFilter
  )

  const activeFilter = controlledFilter ?? uncontrolledFilter
  const setFilter = (next: 'all' | 'error' | 'warning'): void => {
    if (controlledFilter === undefined) {
      setUncontrolledFilter(next)
    }
    onFilterChange?.(next)
  }

  const errorCount = useMemo(
    () => issues.filter((issue) => issue.severity === 'error').length,
    [issues]
  )
  const warningCount = issues.length - errorCount

  const visibleIssues = useMemo(() => {
    if (activeFilter === 'all') return issues
    return issues.filter((issue) => issue.severity === activeFilter)
  }, [issues, activeFilter])

  return (
    <div
      {...rest}
      ref={ref}
      role="region"
      aria-label={rest['aria-label'] ?? labels.region}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      data-appearance={appearance}
      className={cx(!unstyled && 'kumi-wf-checklist', classNames?.root, className) || undefined}
    >
      <div
        data-slot="header"
        className={cx(!unstyled && 'kumi-wf-checklist-header', classNames?.header) || undefined}
      >
        <div className={cx(!unstyled && 'kumi-wf-checklist-heading') || undefined}>
          <span className={cx(!unstyled && 'kumi-wf-checklist-title') || undefined}>
            {labels.title}
          </span>
          {errorCount > 0 ? (
            <span
              data-severity="error"
              className={cx(!unstyled && 'kumi-wf-checklist-badge') || undefined}
            >
              {labels.errorCount(errorCount)}
            </span>
          ) : null}
          {warningCount > 0 ? (
            <span
              data-severity="warning"
              className={cx(!unstyled && 'kumi-wf-checklist-badge') || undefined}
            >
              {labels.warningCount(warningCount)}
            </span>
          ) : null}
        </div>
        {headerExtra}
      </div>

      {issues.length > 0 ? (
        <div
          role="group"
          aria-label={labels.title}
          data-slot="filters"
          className={cx(!unstyled && 'kumi-wf-checklist-filters', classNames?.filters) || undefined}
        >
          {(
            [
              { id: 'all', label: `${labels.filterAll} (${issues.length})` },
              { id: 'error', label: `${labels.filterErrors} (${errorCount})` },
              { id: 'warning', label: `${labels.filterWarnings} (${warningCount})` }
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={activeFilter === item.id}
              data-active={activeFilter === item.id ? '' : undefined}
              className={cx(!unstyled && 'kumi-wf-checklist-filter') || undefined}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {issues.length === 0 ? (
        <div
          data-slot="empty"
          className={cx(!unstyled && 'kumi-wf-checklist-empty', classNames?.empty) || undefined}
        >
          {emptyState ?? (
            <>
              <span
                className={cx(!unstyled && 'kumi-wf-checklist-ok-icon') || undefined}
                aria-hidden="true"
              >
                <CheckCircle2 size={18} />
              </span>
              <span className={cx(!unstyled && 'kumi-wf-checklist-ok-title') || undefined}>
                {labels.allClearTitle}
              </span>
              <span className={cx(!unstyled && 'kumi-wf-checklist-ok-desc') || undefined}>
                {labels.allClearDescription}
              </span>
            </>
          )}
        </div>
      ) : visibleIssues.length === 0 ? (
        <div
          data-slot="empty"
          className={cx(!unstyled && 'kumi-wf-checklist-empty', classNames?.empty) || undefined}
        >
          <span className={cx(!unstyled && 'kumi-wf-checklist-ok-desc') || undefined}>
            {labels.noMatchingFilter}
          </span>
        </div>
      ) : (
        <div
          data-slot="list"
          className={cx(!unstyled && 'kumi-wf-checklist-list', classNames?.list) || undefined}
        >
          {visibleIssues.map((issue) => {
            const clickable = Boolean(onSelectIssue && issue.nodeId)
            const content = (
              <>
                <span
                  data-severity={issue.severity}
                  className={cx(!unstyled && 'kumi-wf-checklist-item-icon') || undefined}
                  aria-hidden="true"
                >
                  {issue.severity === 'error' ? (
                    <AlertCircle size={13.5} />
                  ) : (
                    <AlertTriangle size={13.5} />
                  )}
                </span>
                <span className={cx(!unstyled && 'kumi-wf-checklist-item-body') || undefined}>
                  <span className={cx(!unstyled && 'kumi-wf-checklist-item-top') || undefined}>
                    <span className={cx(!unstyled && 'kumi-wf-checklist-node-tag') || undefined}>
                      {issue.nodeTitle ?? labels.workflowLevel}
                    </span>
                    {clickable ? (
                      <ArrowUpRight
                        size={12}
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-wf-checklist-arrow') || undefined}
                      />
                    ) : null}
                  </span>
                  <span className={cx(!unstyled && 'kumi-wf-checklist-msg') || undefined}>
                    {issue.message}
                  </span>
                  {issue.hint ? (
                    <span className={cx(!unstyled && 'kumi-wf-checklist-hint') || undefined}>
                      {issue.hint}
                    </span>
                  ) : null}
                </span>
              </>
            )

            if (!clickable) {
              return (
                <div
                  key={issue.id}
                  data-slot="item"
                  data-severity={issue.severity}
                  className={
                    cx(!unstyled && 'kumi-wf-checklist-item', classNames?.item) || undefined
                  }
                >
                  {content}
                </div>
              )
            }

            return (
              <button
                key={issue.id}
                type="button"
                data-slot="item"
                data-severity={issue.severity}
                data-interactive=""
                aria-label={`${issue.nodeTitle ?? labels.workflowLevel}: ${issue.message} (${labels.locateNode})`}
                className={cx(!unstyled && 'kumi-wf-checklist-item', classNames?.item) || undefined}
                onClick={() => onSelectIssue?.(issue)}
              >
                {content}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
