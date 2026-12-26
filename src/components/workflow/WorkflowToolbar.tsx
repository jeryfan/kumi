'use client'
// Composable floating/docked workflow studio orchestration toolbar (Run/Stop, Checklist, ENV, Variables, and host action slots) for @jeryfan/kumi/workflow.
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  KeyRound,
  Loader2,
  Play,
  Square,
  Variable
} from 'lucide-react'
import { useMemo, type HTMLAttributes, type ReactNode, type Ref } from 'react'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import type { WorkflowPanelAppearance } from './workflowTypes.js'

export type WorkflowToolbarSlot =
  | 'root'
  | 'runButton'
  | 'checklistButton'
  | 'envButton'
  | 'variablesButton'
  | 'badge'
  | 'divider'

export interface WorkflowToolbarLabels {
  readonly region: string
  readonly run: string
  readonly running: string
  readonly stop: string
  readonly checklist: string
  readonly checklistAllClear: string
  readonly checklistIssues: (errors: number, warnings: number) => string
  readonly env: string
  readonly variables: string
}

export const DEFAULT_WORKFLOW_TOOLBAR_LABELS: WorkflowToolbarLabels = {
  region: 'Workflow studio actions',
  run: 'Run',
  running: 'Running',
  stop: 'Stop',
  checklist: 'Checklist',
  checklistAllClear: 'All checks passed',
  checklistIssues: (errors, warnings) => {
    const parts: string[] = []
    if (errors > 0) parts.push(`${errors} ${errors === 1 ? 'error' : 'errors'}`)
    if (warnings > 0) parts.push(`${warnings} ${warnings === 1 ? 'warning' : 'warnings'}`)
    return parts.join(', ')
  },
  env: 'ENV',
  variables: 'Variables'
}

export interface WorkflowToolbarProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly appearance?: WorkflowPanelAppearance
  readonly running?: boolean
  readonly canRun?: boolean
  readonly onRun?: () => void
  readonly onStop?: () => void
  readonly checklistActive?: boolean
  readonly errorCount?: number
  readonly warningCount?: number
  readonly onToggleChecklist?: () => void
  readonly envActive?: boolean
  readonly envCount?: number
  readonly onToggleEnv?: () => void
  readonly variablesActive?: boolean
  readonly variableCount?: number
  readonly overriddenVariableCount?: number
  readonly onToggleVariables?: () => void
  readonly leading?: ReactNode
  readonly trailing?: ReactNode
  readonly labels?: Partial<WorkflowToolbarLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowToolbarSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export function WorkflowToolbar({
  appearance = 'floating',
  running = false,
  canRun = true,
  onRun,
  onStop,
  checklistActive = false,
  errorCount = 0,
  warningCount = 0,
  onToggleChecklist,
  envActive = false,
  envCount,
  onToggleEnv,
  variablesActive = false,
  variableCount,
  overriddenVariableCount = 0,
  onToggleVariables,
  leading,
  trailing,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowToolbarProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_TOOLBAR_LABELS, ...customLabels }),
    [customLabels]
  )

  const totalIssues = errorCount + warningCount
  const showRunGroup = Boolean(onRun || onStop)
  const showUtilityGroup = Boolean(onToggleChecklist || onToggleEnv || onToggleVariables)

  return (
    <div
      {...rest}
      ref={ref}
      role="toolbar"
      aria-label={rest['aria-label'] ?? labels.region}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      data-appearance={appearance}
      className={cx(!unstyled && 'kumi-wf-toolbar', classNames?.root, className) || undefined}
    >
      {leading ? (
        <>
          <div className={cx(!unstyled && 'kumi-wf-toolbar-slot') || undefined}>{leading}</div>
          {showRunGroup || showUtilityGroup || trailing ? (
            <span
              aria-hidden="true"
              data-slot="divider"
              className={cx(!unstyled && 'kumi-wf-toolbar-sep', classNames?.divider) || undefined}
            />
          ) : null}
        </>
      ) : null}

      {showRunGroup ? (
        <button
          type="button"
          data-slot="run-button"
          data-running={running ? '' : undefined}
          disabled={running ? !onStop : !canRun || !onRun}
          aria-label={running ? (onStop ? labels.stop : labels.running) : labels.run}
          className={cx(!unstyled && 'kumi-wf-toolbar-run', classNames?.runButton) || undefined}
          onClick={() => {
            if (running) {
              onStop?.()
            } else {
              onRun?.()
            }
          }}
        >
          {running ? (
            onStop ? (
              <>
                <Square size={11} fill="currentColor" aria-hidden="true" />
                <span>{labels.stop}</span>
              </>
            ) : (
              <>
                <Loader2
                  size={12.5}
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-canvas-spin') || undefined}
                />
                <span>{labels.running}</span>
              </>
            )
          ) : (
            <>
              <Play size={12} fill="currentColor" aria-hidden="true" />
              <span>{labels.run}</span>
            </>
          )}
        </button>
      ) : null}

      {showRunGroup && showUtilityGroup ? (
        <span
          aria-hidden="true"
          data-slot="divider"
          className={cx(!unstyled && 'kumi-wf-toolbar-sep', classNames?.divider) || undefined}
        />
      ) : null}

      {onToggleChecklist ? (
        <button
          type="button"
          data-slot="checklist-button"
          data-active={checklistActive ? '' : undefined}
          data-severity={errorCount > 0 ? 'error' : warningCount > 0 ? 'warning' : 'ok'}
          aria-pressed={checklistActive}
          aria-label={
            totalIssues > 0
              ? `${labels.checklist}: ${labels.checklistIssues(errorCount, warningCount)}`
              : `${labels.checklist}: ${labels.checklistAllClear}`
          }
          title={
            totalIssues > 0
              ? labels.checklistIssues(errorCount, warningCount)
              : labels.checklistAllClear
          }
          className={
            cx(!unstyled && 'kumi-wf-toolbar-btn', classNames?.checklistButton) || undefined
          }
          onClick={onToggleChecklist}
        >
          {errorCount > 0 ? (
            <AlertCircle size={13.5} aria-hidden="true" />
          ) : warningCount > 0 ? (
            <AlertTriangle size={13.5} aria-hidden="true" />
          ) : (
            <ClipboardCheck size={13.5} aria-hidden="true" />
          )}
          <span>{labels.checklist}</span>
          {totalIssues > 0 ? (
            <span
              data-slot="badge"
              data-severity={errorCount > 0 ? 'error' : 'warning'}
              className={cx(!unstyled && 'kumi-wf-toolbar-badge', classNames?.badge) || undefined}
            >
              {totalIssues}
            </span>
          ) : (
            <CheckCircle2
              size={11.5}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-wf-toolbar-ok-icon') || undefined}
            />
          )}
        </button>
      ) : null}

      {onToggleEnv ? (
        <button
          type="button"
          data-slot="env-button"
          data-active={envActive ? '' : undefined}
          aria-pressed={envActive}
          className={cx(!unstyled && 'kumi-wf-toolbar-btn', classNames?.envButton) || undefined}
          onClick={onToggleEnv}
        >
          <KeyRound size={13} aria-hidden="true" />
          <span>{labels.env}</span>
          {envCount !== undefined && envCount > 0 ? (
            <span
              data-slot="badge"
              className={cx(!unstyled && 'kumi-wf-toolbar-badge', classNames?.badge) || undefined}
            >
              {envCount}
            </span>
          ) : null}
        </button>
      ) : null}

      {onToggleVariables ? (
        <button
          type="button"
          data-slot="variables-button"
          data-active={variablesActive ? '' : undefined}
          aria-pressed={variablesActive}
          className={
            cx(!unstyled && 'kumi-wf-toolbar-btn', classNames?.variablesButton) || undefined
          }
          onClick={onToggleVariables}
        >
          <Variable size={13.5} aria-hidden="true" />
          <span>{labels.variables}</span>
          {overriddenVariableCount > 0 ? (
            <span
              data-slot="badge"
              data-severity="warning"
              className={cx(!unstyled && 'kumi-wf-toolbar-badge', classNames?.badge) || undefined}
            >
              {overriddenVariableCount}
            </span>
          ) : variableCount !== undefined && variableCount > 0 ? (
            <span
              data-slot="badge"
              className={cx(!unstyled && 'kumi-wf-toolbar-badge', classNames?.badge) || undefined}
            >
              {variableCount}
            </span>
          ) : null}
        </button>
      ) : null}

      {trailing ? (
        <>
          {showRunGroup || showUtilityGroup ? (
            <span
              aria-hidden="true"
              data-slot="divider"
              className={cx(!unstyled && 'kumi-wf-toolbar-sep', classNames?.divider) || undefined}
            />
          ) : null}
          <div className={cx(!unstyled && 'kumi-wf-toolbar-slot') || undefined}>{trailing}</div>
        </>
      ) : null}
    </div>
  )
}
