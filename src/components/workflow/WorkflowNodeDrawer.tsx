'use client'
// High-order workflow node configuration drawer shell, collapsible sections, upstream variable selector, and workflow parameter controls for @jeryfan/kumi/workflow.
import {
  ArrowRight,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  HelpCircle,
  Play,
  Plus,
  X
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref
} from 'react'
import {
  copyTextToClipboard,
  DropdownMenuAdapter,
  PopoverAdapter,
  SelectAdapter,
  SliderAdapter,
  SwitchAdapter,
  TooltipAdapter
} from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { clamp, cx, sanitizeDomId } from '../../utils/index.js'
import { WorkflowVariablePickerList } from './WorkflowVariablePickerList.js'
import type { WorkflowMenuItem } from './types.js'
import type {
  WorkflowNodeOutputSchema,
  WorkflowPanelAppearance,
  WorkflowVariableDefinition,
  WorkflowVariableGroup,
  WorkflowVariableScope
} from './workflowTypes.js'

export type WorkflowNodeDrawerSlot =
  | 'root'
  | 'header'
  | 'title'
  | 'description'
  | 'tabs'
  | 'body'
  | 'outputs'
  | 'nextSteps'
  | 'resizeHandle'

export interface WorkflowNodeDrawerTab {
  readonly id: string
  readonly label: string
  readonly badge?: ReactNode
}

export interface WorkflowNodeDrawerNextStep {
  readonly id: string
  readonly title: string
  readonly branchLabel?: string
  readonly icon?: ReactNode
  readonly accentColor?: string
  readonly onSelect?: () => void
}

export interface WorkflowNodeDrawerLabels {
  readonly region: string
  readonly tabsLabel: string
  readonly titlePlaceholder: string
  readonly descriptionPlaceholder: string
  readonly runStep: string
  readonly nodeActions: string
  readonly close: string
  readonly outputsHeading: string
  readonly copyOutputRef: string
  readonly copied: string
  readonly nextStepsHeading: string
  readonly addNextStep: string
  readonly noNextSteps: string
  readonly resizePanel: string
}

export const DEFAULT_WORKFLOW_NODE_DRAWER_LABELS: WorkflowNodeDrawerLabels = {
  region: 'Node configuration',
  tabsLabel: 'Node configuration tabs',
  titlePlaceholder: 'Node title',
  descriptionPlaceholder: 'Add description…',
  runStep: 'Run this step',
  nodeActions: 'Node actions',
  close: 'Close panel',
  outputsHeading: 'Output Variables',
  copyOutputRef: 'Copy variable reference',
  copied: 'Copied',
  nextStepsHeading: 'Next Step',
  addNextStep: 'Add next step',
  noNextSteps: 'No connected next steps',
  resizePanel: 'Resize node panel'
}

export interface WorkflowNodeDrawerProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  readonly nodeId?: string
  readonly appearance?: WorkflowPanelAppearance
  readonly title: string
  readonly onTitleChange?: (nextTitle: string) => void
  readonly description?: string
  readonly onDescriptionChange?: (nextDescription: string) => void
  readonly icon?: ReactNode
  readonly accentColor?: string
  readonly onRunStep?: () => void
  readonly headerActions?: ReactNode
  readonly headerMenuItems?: readonly WorkflowMenuItem[]
  readonly onClose?: () => void
  readonly tabs?: readonly WorkflowNodeDrawerTab[]
  readonly activeTab?: string
  readonly onTabChange?: (tabId: string) => void
  readonly outputs?: readonly WorkflowNodeOutputSchema[]
  readonly outputsDefaultOpen?: boolean
  readonly nextSteps?: readonly WorkflowNodeDrawerNextStep[]
  readonly onAddNextStep?: () => void
  readonly resizable?: boolean
  readonly width?: number
  readonly defaultWidth?: number
  readonly minWidth?: number
  readonly maxWidth?: number
  readonly onWidthChange?: (width: number) => void
  readonly readOnly?: boolean
  readonly labels?: Partial<WorkflowNodeDrawerLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowNodeDrawerSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export interface WorkflowSectionProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  readonly title: string
  readonly badge?: ReactNode
  readonly hint?: string
  readonly action?: ReactNode
  readonly collapsible?: boolean
  readonly defaultOpen?: boolean
  readonly open?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly unstyled?: boolean
  readonly classNames?: Partial<
    Record<'root' | 'header' | 'title' | 'badge' | 'hint' | 'action' | 'body', string>
  >
  readonly className?: string
  readonly children?: ReactNode
  readonly ref?: Ref<HTMLElement>
}

export interface WorkflowVariableSelectProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'onChange' | 'children'
> {
  readonly value: string
  readonly onChange: (key: string) => void
  readonly groups: readonly WorkflowVariableGroup[]
  readonly placeholder?: string
  readonly clearable?: boolean
  readonly clearLabel?: string
  readonly disabled?: boolean
  readonly invalid?: boolean
  readonly ariaLabel?: string
  readonly emptyMessage?: string
  readonly searchPlaceholder?: string
  readonly labels?: {
    readonly placeholder?: string
    readonly ariaLabel?: string
    readonly emptyMessage?: string
    readonly searchPlaceholder?: string
    readonly clearVariable?: string
  }
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<'root' | 'trigger' | 'chip' | 'popover' | 'clear', string>>
  readonly className?: string
  readonly ref?: Ref<HTMLDivElement>
}

export interface WorkflowOptionItem {
  readonly value: string
  readonly label: string
  readonly description?: string
  readonly badge?: string
  readonly icon?: ReactNode
  readonly group?: string
  readonly disabled?: boolean
}

export interface WorkflowOptionSelectProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'id' | 'onChange' | 'children'
> {
  readonly id?: string
  readonly value: string
  readonly options: readonly WorkflowOptionItem[]
  readonly onValueChange: (value: string) => void
  readonly placeholder?: string
  readonly disabled?: boolean
  readonly readOnly?: boolean
  readonly invalid?: boolean
  readonly ariaLabel?: string
  readonly size?: 'sm' | 'md'
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<'root' | 'trigger' | 'popup', string>>
  readonly className?: string
  readonly ref?: Ref<HTMLDivElement>
}

export interface WorkflowToggleRowProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly label: string
  readonly description?: string
  readonly hint?: string
  readonly checked: boolean
  readonly onCheckedChange: (checked: boolean) => void
  readonly disabled?: boolean
  readonly size?: 'sm' | 'md'
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<'root' | 'copy' | 'label' | 'description' | 'hint', string>>
  readonly className?: string
  readonly ref?: Ref<HTMLDivElement>
}

export interface WorkflowParameterSliderProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'onChange' | 'children'
> {
  readonly label: string
  readonly hint?: string
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step?: number
  readonly formatValue?: (value: number) => string
  readonly enabled?: boolean
  readonly onEnabledChange?: (enabled: boolean) => void
  readonly enableLabel?: string
  readonly labels?: {
    readonly enableParameter?: (label: string) => string
  }
  readonly onChange: (value: number) => void
  readonly disabled?: boolean
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<'root' | 'header' | 'label' | 'hint' | 'value', string>>
  readonly className?: string
  readonly ref?: Ref<HTMLDivElement>
}

export interface WorkflowSegmentedControlProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children'
> {
  readonly value: string
  readonly options: readonly {
    readonly value: string
    readonly label: string
    readonly icon?: ReactNode
    readonly disabled?: boolean
  }[]
  readonly onValueChange: (value: string) => void
  readonly ariaLabel?: string
  readonly size?: 'sm' | 'md'
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<'root' | 'item', string>>
  readonly className?: string
  readonly ref?: Ref<HTMLDivElement>
}

const SCOPE_LABELS: Record<WorkflowVariableScope, string> = {
  sys: 'SYS',
  env: 'ENV',
  conversation: 'CONV',
  node: 'NODE'
}

export function WorkflowNodeDrawer({
  nodeId,
  appearance = 'docked',
  title,
  onTitleChange,
  description = '',
  onDescriptionChange,
  icon,
  accentColor,
  onRunStep,
  headerActions,
  headerMenuItems,
  onClose,
  tabs,
  activeTab,
  onTabChange,
  outputs,
  outputsDefaultOpen = true,
  nextSteps,
  onAddNextStep,
  resizable = false,
  width: controlledWidth,
  defaultWidth,
  minWidth = 340,
  maxWidth = 720,
  onWidthChange,
  readOnly = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  style,
  dir: dirProp,
  ref,
  children,
  ...rest
}: WorkflowNodeDrawerProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const idPrefix = useId()
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_NODE_DRAWER_LABELS, ...customLabels }),
    [customLabels]
  )

  const hasManagedWidth = resizable || controlledWidth !== undefined || defaultWidth !== undefined
  const [uncontrolledWidth, setUncontrolledWidth] = useState<number>(() =>
    clamp(defaultWidth ?? 420, minWidth, maxWidth)
  )
  const effectiveWidth = hasManagedWidth
    ? clamp(controlledWidth ?? uncontrolledWidth, minWidth, maxWidth)
    : undefined
  const [isResizing, setIsResizing] = useState(false)
  const resizeSessionRef = useRef<{
    readonly pointerId: number
    readonly startX: number
    readonly startWidth: number
  } | null>(null)

  const commitWidth = useCallback(
    (next: number) => {
      const clamped = Math.round(clamp(next, minWidth, maxWidth))
      if (controlledWidth === undefined) {
        setUncontrolledWidth(clamped)
      }
      onWidthChange?.(clamped)
    },
    [controlledWidth, minWidth, maxWidth, onWidthChange]
  )

  const handleResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!resizable || !event.isPrimary || event.button !== 0) return
    event.preventDefault()
    const currentW =
      effectiveWidth ??
      Math.round(event.currentTarget.parentElement?.getBoundingClientRect().width ?? 420)
    resizeSessionRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: currentW
    }
    setIsResizing(true)
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Why: Synthetic jsdom pointer events may lack an OS pointerId for capture.
    }
  }

  const handleResizePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const session = resizeSessionRef.current
    if (!session || session.pointerId !== event.pointerId) return
    const isRtl =
      resolvedDir === 'rtl' ||
      (typeof getComputedStyle === 'function' &&
        getComputedStyle(event.currentTarget).direction === 'rtl')
    // Dragging the leading edge inward widens a trailing-side drawer (inverted in RTL).
    const delta = (session.startX - event.clientX) * (isRtl ? -1 : 1)
    commitWidth(session.startWidth + delta)
  }

  const handleResizePointerEnd = (
    event: ReactPointerEvent<HTMLDivElement>,
    canceled: boolean
  ): void => {
    const session = resizeSessionRef.current
    if (!session || session.pointerId !== event.pointerId) return
    resizeSessionRef.current = null
    setIsResizing(false)
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // Why: Pointer capture may already be released on cancel or blur.
    }
    if (canceled) {
      commitWidth(session.startWidth)
    }
  }

  const handleResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (!resizable) return
    const step = event.shiftKey ? 48 : 16
    const isRtl = resolvedDir === 'rtl'
    const currentW = effectiveWidth ?? 420
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      commitWidth(currentW + (isRtl ? -step : step))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      commitWidth(currentW + (isRtl ? step : -step))
    } else if (event.key === 'Home') {
      event.preventDefault()
      commitWidth(minWidth)
    } else if (event.key === 'End') {
      event.preventDefault()
      commitWidth(maxWidth)
    }
  }

  const [outputsOpen, setOutputsOpen] = useState(outputsDefaultOpen)
  const [copiedOutputName, setCopiedOutputName] = useState<string | null>(null)
  const isMountedRef = useRef(true)
  const copyTimerRef = useRef<number | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0
    }
  }, [nodeId, activeTab])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const handleCopyOutputRef = (out: WorkflowNodeOutputSchema) => {
    const refKey = out.key ?? (nodeId ? `${nodeId}.${out.name}` : out.name)
    const token = `{{${refKey}}}`
    void copyTextToClipboard(token).then((copied) => {
      if (!copied || !isMountedRef.current) return
      setCopiedOutputName(out.name)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null
        setCopiedOutputName(null)
      }, 1500)
    })
  }

  const hasTabs = Boolean(tabs && tabs.length > 0)
  const resolvedActiveTab =
    hasTabs && tabs ? (tabs.some((t) => t.id === activeTab) ? activeTab : tabs[0]?.id) : undefined
  const activeTabElementId =
    resolvedActiveTab !== undefined
      ? sanitizeDomId(`${idPrefix}-tab`, resolvedActiveTab)
      : undefined
  const activePanelId =
    resolvedActiveTab !== undefined
      ? sanitizeDomId(`${idPrefix}-panel`, resolvedActiveTab)
      : undefined

  const handleTabKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
      if (!tabs || tabs.length === 0) return
      const isRtl = resolvedDir === 'rtl'
      let nextIdx: number | null = null
      if (event.key === 'ArrowRight') {
        nextIdx = (currentIdx + (isRtl ? -1 : 1) + tabs.length) % tabs.length
      } else if (event.key === 'ArrowLeft') {
        nextIdx = (currentIdx + (isRtl ? 1 : -1) + tabs.length) % tabs.length
      } else if (event.key === 'Home') {
        nextIdx = 0
      } else if (event.key === 'End') {
        nextIdx = tabs.length - 1
      }
      if (nextIdx === null) return
      event.preventDefault()
      const nextTab = tabs[nextIdx]
      if (!nextTab) return
      onTabChange?.(nextTab.id)
      tabRefs.current[nextTab.id]?.focus()
    },
    [tabs, resolvedDir, onTabChange]
  )

  let iconStyle: CSSProperties | undefined
  if (accentColor) {
    // Why: Custom CSS variable passes accent color cleanly so dark mode can mix a WCAG AA jewel fill.
    iconStyle = { '--_kumi-drawer-accent': accentColor } as CSSProperties
  }

  const rootStyle: CSSProperties | undefined =
    effectiveWidth !== undefined ? { width: effectiveWidth, ...style } : style

  const hasLeadingActions = Boolean(
    onRunStep || (headerMenuItems && headerMenuItems.length > 0) || headerActions
  )

  return (
    <div
      role="region"
      aria-label={labels.region}
      {...rest}
      ref={ref}
      dir={resolvedDir}
      style={rootStyle}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-appearance={appearance}
      data-has-tabs={hasTabs ? '' : undefined}
      data-resizing={isResizing ? '' : undefined}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-drawer', classNames?.root, className) || undefined}
    >
      {resizable ? (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={labels.resizePanel}
          aria-valuemin={minWidth}
          aria-valuemax={maxWidth}
          aria-valuenow={effectiveWidth}
          tabIndex={0}
          data-slot="resize-handle"
          data-active={isResizing ? '' : undefined}
          className={
            cx(!unstyled && 'kumi-wf-drawer-resize-handle', classNames?.resizeHandle) || undefined
          }
          onPointerDown={handleResizePointerDown}
          onPointerMove={handleResizePointerMove}
          onPointerUp={(event) => handleResizePointerEnd(event, false)}
          onPointerCancel={(event) => handleResizePointerEnd(event, true)}
          onKeyDown={handleResizeKeyDown}
        />
      ) : null}

      <div
        data-slot="header"
        className={cx(!unstyled && 'kumi-wf-drawer-header', classNames?.header) || undefined}
      >
        <div className={cx(!unstyled && 'kumi-wf-drawer-header-top') || undefined}>
          <div className={cx(!unstyled && 'kumi-wf-drawer-title-row') || undefined}>
            {icon ? (
              <span
                className={cx(!unstyled && 'kumi-wf-drawer-icon') || undefined}
                style={unstyled ? undefined : iconStyle}
                aria-hidden="true"
              >
                {icon}
              </span>
            ) : null}

            {onTitleChange && !readOnly ? (
              <input
                type="text"
                value={title}
                aria-label={labels.titlePlaceholder}
                placeholder={labels.titlePlaceholder}
                onChange={(event) => onTitleChange(event.target.value)}
                className={
                  cx(!unstyled && 'kumi-wf-drawer-title-input', classNames?.title) || undefined
                }
              />
            ) : (
              <span
                className={
                  cx(!unstyled && 'kumi-wf-drawer-title-text', classNames?.title) || undefined
                }
              >
                {title}
              </span>
            )}

            <div className={cx(!unstyled && 'kumi-wf-drawer-actions') || undefined}>
              {onRunStep ? (
                <TooltipAdapter label={labels.runStep} unstyled={unstyled}>
                  <button
                    type="button"
                    aria-label={labels.runStep}
                    onClick={onRunStep}
                    className={
                      cx(!unstyled && 'kumi-wf-drawer-icon-btn kumi-wf-drawer-run-btn') || undefined
                    }
                  >
                    <Play size={13} fill="currentColor" aria-hidden="true" />
                  </button>
                </TooltipAdapter>
              ) : null}
              {headerMenuItems && headerMenuItems.length > 0 ? (
                <DropdownMenuAdapter
                  items={headerMenuItems}
                  side="bottom"
                  align="end"
                  unstyled={unstyled}
                  ariaLabel={labels.nodeActions}
                  trigger={
                    <button
                      type="button"
                      aria-label={labels.nodeActions}
                      title={labels.nodeActions}
                      className={cx(!unstyled && 'kumi-wf-drawer-icon-btn') || undefined}
                    >
                      <Ellipsis size={14} aria-hidden="true" />
                    </button>
                  }
                />
              ) : null}
              {headerActions}
              {onClose && hasLeadingActions ? (
                <span
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-wf-drawer-actions-sep') || undefined}
                />
              ) : null}
              {onClose ? (
                <TooltipAdapter label={labels.close} unstyled={unstyled}>
                  <button
                    type="button"
                    aria-label={labels.close}
                    onClick={onClose}
                    className={cx(!unstyled && 'kumi-wf-drawer-icon-btn') || undefined}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </TooltipAdapter>
              ) : null}
            </div>
          </div>

          {onDescriptionChange && !readOnly ? (
            <input
              type="text"
              value={description}
              aria-label={labels.descriptionPlaceholder}
              placeholder={labels.descriptionPlaceholder}
              onChange={(event) => onDescriptionChange(event.target.value)}
              className={
                cx(!unstyled && 'kumi-wf-drawer-desc-input', classNames?.description) || undefined
              }
            />
          ) : description ? (
            <p
              className={
                cx(!unstyled && 'kumi-wf-drawer-desc-text', classNames?.description) || undefined
              }
            >
              {description}
            </p>
          ) : null}
        </div>

        {hasTabs && tabs ? (
          <div
            role="tablist"
            aria-label={labels.tabsLabel}
            data-slot="tabs"
            className={cx(!unstyled && 'kumi-wf-drawer-tabs', classNames?.tabs) || undefined}
          >
            {tabs.map((tab, idx) => {
              const isActive = tab.id === resolvedActiveTab
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el
                  }}
                  id={sanitizeDomId(`${idPrefix}-tab`, tab.id)}
                  type="button"
                  role="tab"
                  tabIndex={isActive ? 0 : -1}
                  aria-selected={isActive}
                  aria-controls={sanitizeDomId(`${idPrefix}-panel`, tab.id)}
                  data-active={isActive ? '' : undefined}
                  onClick={() => onTabChange?.(tab.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, idx)}
                  className={cx(!unstyled && 'kumi-wf-drawer-tab') || undefined}
                >
                  <span>{tab.label}</span>
                  {tab.badge}
                </button>
              )
            })}
          </div>
        ) : null}
      </div>

      <div
        ref={bodyRef}
        id={hasTabs ? activePanelId : undefined}
        role={hasTabs ? 'tabpanel' : undefined}
        aria-labelledby={hasTabs ? activeTabElementId : undefined}
        data-slot="body"
        className={cx(!unstyled && 'kumi-wf-drawer-body', classNames?.body) || undefined}
      >
        {children}

        {outputs && outputs.length > 0 ? (
          <div
            data-slot="outputs"
            data-collapsed={!outputsOpen ? '' : undefined}
            className={cx(!unstyled && 'kumi-wf-drawer-outputs', classNames?.outputs) || undefined}
          >
            <button
              type="button"
              aria-expanded={outputsOpen}
              onClick={() => setOutputsOpen((prev) => !prev)}
              className={cx(!unstyled && 'kumi-wf-section-toggle') || undefined}
            >
              {outputsOpen ? (
                <ChevronDown size={13} aria-hidden="true" />
              ) : (
                <ChevronRight size={13} aria-hidden="true" />
              )}
              <span className={cx(!unstyled && 'kumi-wf-section-title') || undefined}>
                {labels.outputsHeading}
              </span>
              <span className={cx(!unstyled && 'kumi-wf-section-badge') || undefined}>
                {outputs.length}
              </span>
            </button>
            {outputsOpen ? (
              <div className={cx(!unstyled && 'kumi-wf-output-list') || undefined}>
                {outputs.map((out) => {
                  const refKey = out.key ?? (nodeId ? `${nodeId}.${out.name}` : out.name)
                  const refToken = `{{${refKey}}}`
                  const isCopied = copiedOutputName === out.name
                  return (
                    <div
                      key={out.name}
                      className={cx(!unstyled && 'kumi-wf-output-item') || undefined}
                    >
                      <div className={cx(!unstyled && 'kumi-wf-output-head') || undefined}>
                        <code className={cx(!unstyled && 'kumi-wf-output-name') || undefined}>
                          {out.name}
                        </code>
                        <span className={cx(!unstyled && 'kumi-wf-output-type') || undefined}>
                          {out.type}
                        </span>
                        <TooltipAdapter
                          label={isCopied ? labels.copied : `${labels.copyOutputRef}: ${refToken}`}
                          unstyled={unstyled}
                        >
                          <button
                            type="button"
                            data-copied={isCopied ? '' : undefined}
                            aria-label={
                              isCopied ? labels.copied : `${labels.copyOutputRef} ${refToken}`
                            }
                            onClick={() => handleCopyOutputRef(out)}
                            className={cx(!unstyled && 'kumi-wf-output-copy-btn') || undefined}
                          >
                            {isCopied ? (
                              <Check size={12} aria-hidden="true" />
                            ) : (
                              <Copy size={12} aria-hidden="true" />
                            )}
                          </button>
                        </TooltipAdapter>
                      </div>
                      {out.description ? (
                        <p className={cx(!unstyled && 'kumi-wf-output-desc') || undefined}>
                          {out.description}
                        </p>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {nextSteps !== undefined || onAddNextStep !== undefined ? (
          <div
            data-slot="next-steps"
            className={
              cx(!unstyled && 'kumi-wf-drawer-next-steps', classNames?.nextSteps) || undefined
            }
          >
            <div className={cx(!unstyled && 'kumi-wf-section-header') || undefined}>
              <div className={cx(!unstyled && 'kumi-wf-section-heading') || undefined}>
                <span className={cx(!unstyled && 'kumi-wf-section-title') || undefined}>
                  {labels.nextStepsHeading}
                </span>
                {nextSteps && nextSteps.length > 0 ? (
                  <span className={cx(!unstyled && 'kumi-wf-section-badge') || undefined}>
                    {nextSteps.length}
                  </span>
                ) : null}
              </div>
              {onAddNextStep && !readOnly ? (
                <div className={cx(!unstyled && 'kumi-wf-section-action') || undefined}>
                  <button
                    type="button"
                    onClick={onAddNextStep}
                    className={cx(!unstyled && 'kumi-wf-drawer-next-add-btn') || undefined}
                  >
                    <Plus size={12} aria-hidden="true" />
                    <span>{labels.addNextStep}</span>
                  </button>
                </div>
              ) : null}
            </div>

            {nextSteps && nextSteps.length > 0 ? (
              <div className={cx(!unstyled && 'kumi-wf-drawer-next-list') || undefined}>
                {nextSteps.map((step) => {
                  let stepAccentStyle: CSSProperties | undefined
                  if (step.accentColor) {
                    // Why: Custom CSS variable passes downstream node accent cleanly into Next Step badge fill.
                    stepAccentStyle = {
                      '--_kumi-drawer-step-accent': step.accentColor
                    } as CSSProperties
                  }
                  const cardContent = (
                    <>
                      <span
                        style={unstyled ? undefined : stepAccentStyle}
                        className={cx(!unstyled && 'kumi-wf-drawer-next-icon') || undefined}
                        aria-hidden="true"
                      >
                        {step.icon ?? <ArrowRight size={11.5} />}
                      </span>
                      <span className={cx(!unstyled && 'kumi-wf-drawer-next-title') || undefined}>
                        {step.title}
                      </span>
                      {step.branchLabel ? (
                        <span
                          className={cx(!unstyled && 'kumi-wf-drawer-next-branch') || undefined}
                        >
                          {step.branchLabel}
                        </span>
                      ) : null}
                      {step.onSelect ? (
                        <ArrowRight
                          size={12.5}
                          aria-hidden="true"
                          className={cx(!unstyled && 'kumi-wf-drawer-next-arrow') || undefined}
                        />
                      ) : null}
                    </>
                  )
                  return step.onSelect ? (
                    <button
                      key={`${step.id}-${step.branchLabel ?? 'default'}`}
                      type="button"
                      onClick={step.onSelect}
                      className={cx(!unstyled && 'kumi-wf-drawer-next-card') || undefined}
                    >
                      {cardContent}
                    </button>
                  ) : (
                    <div
                      key={`${step.id}-${step.branchLabel ?? 'default'}`}
                      className={cx(!unstyled && 'kumi-wf-drawer-next-card') || undefined}
                    >
                      {cardContent}
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className={cx(!unstyled && 'kumi-wf-drawer-next-empty') || undefined}>
                {labels.noNextSteps}
              </p>
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}

export function WorkflowSection({
  title,
  badge,
  hint,
  action,
  collapsible = false,
  defaultOpen = true,
  open: controlledOpen,
  onOpenChange,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  children,
  ...rest
}: WorkflowSectionProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen)
  const isOpen = controlledOpen ?? uncontrolledOpen

  const toggle = () => {
    if (!collapsible) return
    const next = !isOpen
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next)
    }
    onOpenChange?.(next)
  }

  return (
    <section
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      data-collapsed={collapsible && !isOpen ? '' : undefined}
      className={cx(!unstyled && 'kumi-wf-section', classNames?.root, className) || undefined}
    >
      <div
        data-slot="header"
        className={cx(!unstyled && 'kumi-wf-section-header', classNames?.header) || undefined}
      >
        {collapsible ? (
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={toggle}
            className={cx(!unstyled && 'kumi-wf-section-toggle') || undefined}
          >
            {isOpen ? (
              <ChevronDown size={13} aria-hidden="true" />
            ) : (
              <ChevronRight size={13} aria-hidden="true" />
            )}
            <span
              className={cx(!unstyled && 'kumi-wf-section-title', classNames?.title) || undefined}
            >
              {title}
            </span>
            {badge !== undefined ? (
              <span
                className={cx(!unstyled && 'kumi-wf-section-badge', classNames?.badge) || undefined}
              >
                {badge}
              </span>
            ) : null}
          </button>
        ) : (
          <div className={cx(!unstyled && 'kumi-wf-section-heading') || undefined}>
            <span
              className={cx(!unstyled && 'kumi-wf-section-title', classNames?.title) || undefined}
            >
              {title}
            </span>
            {badge !== undefined ? (
              <span
                className={cx(!unstyled && 'kumi-wf-section-badge', classNames?.badge) || undefined}
              >
                {badge}
              </span>
            ) : null}
          </div>
        )}

        {hint ? (
          <TooltipAdapter label={hint} unstyled={unstyled}>
            <button
              type="button"
              className={cx(!unstyled && 'kumi-wf-section-hint', classNames?.hint) || undefined}
              aria-label={hint}
            >
              <HelpCircle size={12} aria-hidden="true" />
            </button>
          </TooltipAdapter>
        ) : null}

        {action ? (
          <div
            className={cx(!unstyled && 'kumi-wf-section-action', classNames?.action) || undefined}
          >
            {action}
          </div>
        ) : null}
      </div>

      {!collapsible || isOpen ? (
        <div
          data-slot="body"
          className={cx(!unstyled && 'kumi-wf-section-body', classNames?.body) || undefined}
        >
          {children}
        </div>
      ) : null}
    </section>
  )
}

export function WorkflowVariableSelect({
  value,
  onChange,
  groups,
  placeholder,
  clearable = true,
  clearLabel,
  disabled = false,
  invalid = false,
  ariaLabel,
  emptyMessage,
  searchPlaceholder,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowVariableSelectProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const resolvedPlaceholder = placeholder ?? customLabels?.placeholder ?? 'Select variable…'
  const resolvedAriaLabel = ariaLabel ?? customLabels?.ariaLabel ?? 'Select variable'
  const resolvedEmptyMessage =
    emptyMessage ?? customLabels?.emptyMessage ?? 'No upstream variables available.'
  const resolvedSearchPlaceholder =
    searchPlaceholder ?? customLabels?.searchPlaceholder ?? 'Search variables…'
  const resolvedClearLabel = clearLabel ?? customLabels?.clearVariable ?? 'Clear variable'

  const [open, setOpen] = useState(false)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const selectedDef = useMemo<WorkflowVariableDefinition | null>(() => {
    if (!value) return null
    for (const group of groups) {
      for (const variable of group.variables) {
        if (variable.key === value) return variable
      }
    }
    return null
  }, [groups, value])

  const displayOwner = selectedDef
    ? selectedDef.scope === 'node'
      ? (selectedDef.nodeTitle ?? selectedDef.key.split('.')[0])
      : SCOPE_LABELS[selectedDef.scope]
    : null

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      className={
        cx(!unstyled && 'kumi-wf-var-picker-wrap', classNames?.root, className) || undefined
      }
    >
      <PopoverAdapter
        open={open}
        onOpenChange={setOpen}
        side="bottom"
        align="start"
        sideOffset={4}
        initialFocus={searchInputRef}
        unstyled={unstyled}
        popupClassName={cx(!unstyled && 'kumi-wf-var-popover', classNames?.popover) || undefined}
        ariaLabel={resolvedAriaLabel}
        trigger={
          <button
            type="button"
            disabled={disabled}
            aria-label={resolvedAriaLabel}
            aria-invalid={invalid || undefined}
            data-filled={value ? '' : undefined}
            className={cx(!unstyled && 'kumi-wf-var-trigger', classNames?.trigger) || undefined}
          >
            {value ? (
              <span className={cx(!unstyled && 'kumi-wf-var-chip', classNames?.chip) || undefined}>
                <Braces
                  size={11.5}
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-wf-var-chip-icon') || undefined}
                />
                {displayOwner ? (
                  <>
                    <span className={cx(!unstyled && 'kumi-wf-var-chip-owner') || undefined}>
                      {displayOwner}
                    </span>
                    <span className={cx(!unstyled && 'kumi-wf-var-chip-sep') || undefined}>/</span>
                  </>
                ) : null}
                <span className={cx(!unstyled && 'kumi-wf-var-chip-name') || undefined}>
                  {selectedDef ? selectedDef.name : value}
                </span>
                {selectedDef ? (
                  <span className={cx(!unstyled && 'kumi-wf-var-chip-type') || undefined}>
                    {selectedDef.type}
                  </span>
                ) : null}
              </span>
            ) : (
              <span className={cx(!unstyled && 'kumi-wf-var-placeholder') || undefined}>
                {resolvedPlaceholder}
              </span>
            )}
            <ChevronDown
              size={12.5}
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-wf-var-chevron') || undefined}
            />
          </button>
        }
      >
        <WorkflowVariablePickerList
          groups={groups}
          selectedKey={value || undefined}
          open={open}
          searchPlaceholder={resolvedSearchPlaceholder}
          emptyMessage={resolvedEmptyMessage}
          ariaLabel={resolvedAriaLabel}
          scopeLabels={SCOPE_LABELS}
          searchInputRef={searchInputRef}
          unstyled={unstyled}
          onSelect={(variableKey) => {
            onChange(variableKey)
            setOpen(false)
          }}
          onRequestClose={() => setOpen(false)}
        />
      </PopoverAdapter>

      {clearable && value && !disabled ? (
        <button
          type="button"
          aria-label={resolvedClearLabel}
          onClick={() => onChange('')}
          className={cx(!unstyled && 'kumi-wf-var-clear', classNames?.clear) || undefined}
        >
          <X size={11.5} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

export function WorkflowOptionSelect({
  id,
  value,
  options,
  onValueChange,
  placeholder,
  disabled = false,
  readOnly = false,
  invalid = false,
  ariaLabel,
  size = 'md',
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowOptionSelectProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-option-select', classNames?.root, className) || undefined}
    >
      <SelectAdapter
        id={id}
        value={value}
        options={options}
        onValueChange={onValueChange}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        invalid={invalid}
        ariaLabel={ariaLabel}
        size={size}
        unstyled={unstyled}
        className={classNames?.trigger}
        popupClassName={classNames?.popup}
      />
    </div>
  )
}

export function WorkflowToggleRow({
  label,
  description,
  hint,
  checked,
  onCheckedChange,
  disabled = false,
  size = 'sm',
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowToggleRowProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const switchId = useId()
  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-toggle-row', classNames?.root, className) || undefined}
    >
      <div className={cx(!unstyled && 'kumi-wf-toggle-copy', classNames?.copy) || undefined}>
        <div className={cx(!unstyled && 'kumi-wf-toggle-label-row') || undefined}>
          <label
            htmlFor={switchId}
            className={cx(!unstyled && 'kumi-wf-toggle-label', classNames?.label) || undefined}
          >
            <span>{label}</span>
          </label>
          {hint ? (
            <TooltipAdapter label={hint} unstyled={unstyled}>
              <button
                type="button"
                className={cx(!unstyled && 'kumi-wf-section-hint', classNames?.hint) || undefined}
                aria-label={hint}
              >
                <HelpCircle size={11.5} aria-hidden="true" />
              </button>
            </TooltipAdapter>
          ) : null}
        </div>
        {description ? (
          <span
            className={cx(!unstyled && 'kumi-wf-toggle-desc', classNames?.description) || undefined}
          >
            {description}
          </span>
        ) : null}
      </div>
      <SwitchAdapter
        id={switchId}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        ariaLabel={label}
        size={size}
        unstyled={unstyled}
      />
    </div>
  )
}

export function WorkflowParameterSlider({
  label,
  hint,
  value,
  min,
  max,
  step = 0.1,
  formatValue,
  enabled,
  onEnabledChange,
  enableLabel,
  labels: customLabels,
  onChange,
  disabled = false,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowParameterSliderProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labelId = useId()
  const isDisabled = disabled || enabled === false
  const formatted = formatValue ? formatValue(value) : String(value)
  const resolvedEnableLabel =
    enableLabel ??
    (customLabels?.enableParameter ? customLabels.enableParameter(label) : `Enable ${label}`)

  return (
    <div
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      data-disabled={isDisabled ? '' : undefined}
      className={cx(!unstyled && 'kumi-wf-param-slider', classNames?.root, className) || undefined}
    >
      <div
        className={cx(!unstyled && 'kumi-wf-param-slider-head', classNames?.header) || undefined}
      >
        <div className={cx(!unstyled && 'kumi-wf-param-slider-title') || undefined}>
          {onEnabledChange !== undefined ? (
            <SwitchAdapter
              checked={enabled !== false}
              onCheckedChange={onEnabledChange}
              disabled={disabled}
              ariaLabel={resolvedEnableLabel}
              size="sm"
              unstyled={unstyled}
            />
          ) : null}
          <span
            id={labelId}
            className={
              cx(!unstyled && 'kumi-wf-param-slider-label', classNames?.label) || undefined
            }
          >
            {label}
          </span>
          {hint ? (
            <TooltipAdapter label={hint} unstyled={unstyled}>
              <button
                type="button"
                className={cx(!unstyled && 'kumi-wf-section-hint', classNames?.hint) || undefined}
                aria-label={hint}
              >
                <HelpCircle size={11.5} aria-hidden="true" />
              </button>
            </TooltipAdapter>
          ) : null}
        </div>
        <span
          className={cx(!unstyled && 'kumi-wf-param-slider-value', classNames?.value) || undefined}
        >
          {formatted}
        </span>
      </div>
      <SliderAdapter
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={isDisabled}
        ariaLabelledBy={labelId}
        ariaValueText={formatted}
        onValueChange={onChange}
        unstyled={unstyled}
      />
    </div>
  )
}

export function WorkflowSegmentedControl({
  value,
  options,
  onValueChange,
  ariaLabel,
  size = 'md',
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  ...rest
}: WorkflowSegmentedControlProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  const focusableValue = useMemo(() => {
    const selected = options.find((opt) => opt.value === value && !opt.disabled)
    if (selected) return selected.value
    return options.find((opt) => !opt.disabled)?.value
  }, [options, value])

  const handleOptionKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
      const enabledIndices: number[] = []
      options.forEach((opt, idx) => {
        if (!opt.disabled) enabledIndices.push(idx)
      })
      if (enabledIndices.length === 0) return

      const currentPos = enabledIndices.indexOf(currentIdx)
      if (currentPos < 0) return
      const isRtl = resolvedDir === 'rtl'
      let targetPos: number | null = null
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        const delta = event.key === 'ArrowRight' && isRtl ? -1 : 1
        targetPos = (currentPos + delta + enabledIndices.length) % enabledIndices.length
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        const delta = event.key === 'ArrowLeft' && isRtl ? 1 : -1
        targetPos = (currentPos + delta + enabledIndices.length) % enabledIndices.length
      } else if (event.key === 'Home') {
        targetPos = 0
      } else if (event.key === 'End') {
        targetPos = enabledIndices.length - 1
      }
      if (targetPos === null) return
      event.preventDefault()
      const nextOptionIdx = enabledIndices[targetPos]
      const nextOption = nextOptionIdx !== undefined ? options[nextOptionIdx] : undefined
      if (!nextOption) return
      onValueChange(nextOption.value)
      itemRefs.current[nextOption.value]?.focus()
    },
    [options, resolvedDir, onValueChange]
  )

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      {...rest}
      ref={ref}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={unstyled ? undefined : density}
      data-slot="root"
      data-size={size}
      className={cx(!unstyled && 'kumi-wf-segmented', classNames?.root, className) || undefined}
    >
      {options.map((opt, idx) => {
        const isSelected = opt.value === value
        const isFocusable = opt.value === focusableValue
        return (
          <button
            key={opt.value}
            ref={(el) => {
              itemRefs.current[opt.value] = el
            }}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={isFocusable ? 0 : -1}
            disabled={opt.disabled}
            data-active={isSelected ? '' : undefined}
            onClick={() => {
              if (!opt.disabled) onValueChange(opt.value)
            }}
            onKeyDown={(event) => handleOptionKeyDown(event, idx)}
            className={cx(!unstyled && 'kumi-wf-segmented-item', classNames?.item) || undefined}
          >
            {opt.icon ? <span aria-hidden="true">{opt.icon}</span> : null}
            <span>{opt.label}</span>
          </button>
        )
      })}
    </div>
  )
}
