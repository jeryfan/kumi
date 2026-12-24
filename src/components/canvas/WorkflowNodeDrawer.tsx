'use client'
// High-order workflow node configuration drawer shell, collapsible sections, upstream variable selector, and workflow parameter controls for @jeryfan/kumi/canvas.
import {
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  HelpCircle,
  Play,
  Search,
  X
} from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type Ref
} from 'react'
import { DropdownMenuAdapter } from '../../adapters/DropdownMenu.js'
import { PopoverAdapter } from '../../adapters/Popover.js'
import { SelectAdapter } from '../../adapters/Select.js'
import { SliderAdapter } from '../../adapters/Slider.js'
import { SwitchAdapter } from '../../adapters/Switch.js'
import { TooltipAdapter } from '../../adapters/Tooltip.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import type { CanvasMenuItem } from './types.js'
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

export interface WorkflowNodeDrawerTab {
  readonly id: string
  readonly label: string
  readonly badge?: ReactNode
}

export interface WorkflowNodeDrawerLabels {
  readonly region: string
  readonly titlePlaceholder: string
  readonly descriptionPlaceholder: string
  readonly runStep: string
  readonly nodeActions: string
  readonly close: string
  readonly outputsHeading: string
  readonly copyOutputRef: string
  readonly copied: string
}

export const DEFAULT_WORKFLOW_NODE_DRAWER_LABELS: WorkflowNodeDrawerLabels = {
  region: 'Node configuration',
  titlePlaceholder: 'Node title',
  descriptionPlaceholder: 'Add description…',
  runStep: 'Run this step',
  nodeActions: 'Node actions',
  close: 'Close panel',
  outputsHeading: 'Output Variables',
  copyOutputRef: 'Copy variable reference',
  copied: 'Copied'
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
  readonly headerMenuItems?: readonly CanvasMenuItem[]
  readonly onClose?: () => void
  readonly tabs?: readonly WorkflowNodeDrawerTab[]
  readonly activeTab?: string
  readonly onTabChange?: (tabId: string) => void
  readonly outputs?: readonly WorkflowNodeOutputSchema[]
  readonly readOnly?: boolean
  readonly labels?: Partial<WorkflowNodeDrawerLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<WorkflowNodeDrawerSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}

export interface WorkflowSectionProps {
  readonly title: string
  readonly badge?: ReactNode
  readonly hint?: string
  readonly action?: ReactNode
  readonly collapsible?: boolean
  readonly defaultOpen?: boolean
  readonly open?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly unstyled?: boolean
  readonly className?: string
  readonly children?: ReactNode
}

export interface WorkflowVariableSelectProps {
  readonly value: string
  readonly onChange: (key: string) => void
  readonly groups: readonly WorkflowVariableGroup[]
  readonly placeholder?: string
  readonly clearable?: boolean
  readonly disabled?: boolean
  readonly invalid?: boolean
  readonly ariaLabel?: string
  readonly emptyMessage?: string
  readonly searchPlaceholder?: string
  readonly unstyled?: boolean
  readonly className?: string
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

export interface WorkflowOptionSelectProps {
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
  readonly className?: string
}

export interface WorkflowToggleRowProps {
  readonly label: string
  readonly description?: string
  readonly hint?: string
  readonly checked: boolean
  readonly onCheckedChange: (checked: boolean) => void
  readonly disabled?: boolean
  readonly size?: 'sm' | 'md'
  readonly unstyled?: boolean
  readonly className?: string
}

export interface WorkflowParameterSliderProps {
  readonly label: string
  readonly hint?: string
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step?: number
  readonly formatValue?: (value: number) => string
  readonly enabled?: boolean
  readonly onEnabledChange?: (enabled: boolean) => void
  readonly onChange: (value: number) => void
  readonly disabled?: boolean
  readonly unstyled?: boolean
  readonly className?: string
}

export interface WorkflowSegmentedControlProps {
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
  readonly className?: string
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
  readOnly = false,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  dir: dirProp,
  ref,
  children,
  ...rest
}: WorkflowNodeDrawerProps): ReactNode {
  const { dir, density } = useKumi()
  const resolvedDir = dirProp ?? (dir === 'rtl' ? 'rtl' : undefined)
  const labels = useMemo(
    () => ({ ...DEFAULT_WORKFLOW_NODE_DRAWER_LABELS, ...customLabels }),
    [customLabels]
  )

  const [copiedOutputName, setCopiedOutputName] = useState<string | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    },
    []
  )

  const handleCopyOutputRef = (out: WorkflowNodeOutputSchema) => {
    const refKey = out.key ?? (nodeId ? `${nodeId}.${out.name}` : out.name)
    const token = `{{${refKey}}}`
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(token).catch(() => {
        // Why: Clipboard permission may be unavailable in non-secure origins or jsdom.
      })
    }
    setCopiedOutputName(out.name)
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null
      setCopiedOutputName(null)
    }, 1500)
  }

  const iconStyle: CSSProperties | undefined = accentColor
    ? { backgroundColor: accentColor }
    : undefined

  return (
    <div
      {...rest}
      ref={ref}
      role="region"
      aria-label={labels.region}
      dir={resolvedDir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density === 'compact' ? 'compact' : undefined}
      data-appearance={appearance}
      data-slot="root"
      className={cx(!unstyled && 'kumi-wf-drawer', classNames?.root, className) || undefined}
    >
      <div
        data-slot="header"
        className={cx(!unstyled && 'kumi-wf-drawer-header', classNames?.header) || undefined}
      >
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
                  className={cx(!unstyled && 'kumi-wf-drawer-icon-btn') || undefined}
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

        {tabs && tabs.length > 0 ? (
          <div
            role="tablist"
            data-slot="tabs"
            className={cx(!unstyled && 'kumi-wf-drawer-tabs', classNames?.tabs) || undefined}
          >
            {tabs.map((tab) => {
              const isActive = tab.id === activeTab
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-active={isActive ? '' : undefined}
                  onClick={() => onTabChange?.(tab.id)}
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
        data-slot="body"
        className={cx(!unstyled && 'kumi-wf-drawer-body', classNames?.body) || undefined}
      >
        {children}

        {outputs && outputs.length > 0 ? (
          <div
            data-slot="outputs"
            className={cx(!unstyled && 'kumi-wf-drawer-outputs', classNames?.outputs) || undefined}
          >
            <div className={cx(!unstyled && 'kumi-wf-section-title') || undefined}>
              {labels.outputsHeading}
            </div>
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
                          className={cx(!unstyled && 'kumi-wf-output-copy-chip') || undefined}
                        >
                          <Braces size={10.5} aria-hidden="true" />
                          <code className={cx(!unstyled && 'kumi-wf-output-name') || undefined}>
                            {refToken}
                          </code>
                          {isCopied ? (
                            <Check size={10.5} aria-hidden="true" />
                          ) : (
                            <Copy size={10.5} aria-hidden="true" />
                          )}
                        </button>
                      </TooltipAdapter>
                      <span className={cx(!unstyled && 'kumi-wf-output-type') || undefined}>
                        {out.type}
                      </span>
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
  className,
  children
}: WorkflowSectionProps): ReactNode {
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
      data-collapsed={collapsible && !isOpen ? '' : undefined}
      className={cx(!unstyled && 'kumi-wf-section', className) || undefined}
    >
      <div className={cx(!unstyled && 'kumi-wf-section-header') || undefined}>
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
            <span className={cx(!unstyled && 'kumi-wf-section-title') || undefined}>{title}</span>
            {badge !== undefined ? (
              <span className={cx(!unstyled && 'kumi-wf-section-badge') || undefined}>{badge}</span>
            ) : null}
          </button>
        ) : (
          <div className={cx(!unstyled && 'kumi-wf-section-heading') || undefined}>
            <span className={cx(!unstyled && 'kumi-wf-section-title') || undefined}>{title}</span>
            {badge !== undefined ? (
              <span className={cx(!unstyled && 'kumi-wf-section-badge') || undefined}>{badge}</span>
            ) : null}
          </div>
        )}

        {hint ? (
          <TooltipAdapter label={hint} unstyled={unstyled}>
            <span
              className={cx(!unstyled && 'kumi-wf-section-hint') || undefined}
              tabIndex={0}
              aria-label={hint}
            >
              <HelpCircle size={12} aria-hidden="true" />
            </span>
          </TooltipAdapter>
        ) : null}

        {action ? (
          <div className={cx(!unstyled && 'kumi-wf-section-action') || undefined}>{action}</div>
        ) : null}
      </div>

      {!collapsible || isOpen ? (
        <div className={cx(!unstyled && 'kumi-wf-section-body') || undefined}>{children}</div>
      ) : null}
    </section>
  )
}

export function WorkflowVariableSelect({
  value,
  onChange,
  groups,
  placeholder = 'Select variable…',
  clearable = true,
  disabled = false,
  invalid = false,
  ariaLabel = 'Select variable',
  emptyMessage = 'No upstream variables available.',
  searchPlaceholder = 'Search variables…',
  unstyled = false,
  className
}: WorkflowVariableSelectProps): ReactNode {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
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

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return groups.filter((g) => g.variables.length > 0)
    return groups
      .map((group) => ({
        ...group,
        variables: group.variables.filter(
          (v) =>
            v.key.toLowerCase().includes(q) ||
            v.name.toLowerCase().includes(q) ||
            (v.nodeTitle ?? group.title).toLowerCase().includes(q) ||
            v.type.toLowerCase().includes(q)
        )
      }))
      .filter((group) => group.variables.length > 0)
  }, [groups, query])

  const displayOwner = selectedDef
    ? selectedDef.scope === 'node'
      ? (selectedDef.nodeTitle ?? selectedDef.key.split('.')[0])
      : SCOPE_LABELS[selectedDef.scope]
    : null

  return (
    <div className={cx(!unstyled && 'kumi-wf-var-picker-wrap', className) || undefined}>
      <PopoverAdapter
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen)
          if (!nextOpen) setQuery('')
        }}
        side="bottom"
        align="start"
        sideOffset={4}
        initialFocus={searchInputRef}
        unstyled={unstyled}
        popupClassName={cx(!unstyled && 'kumi-wf-var-popover') || undefined}
        ariaLabel={ariaLabel}
        trigger={
          <button
            type="button"
            disabled={disabled}
            aria-label={ariaLabel}
            aria-invalid={invalid || undefined}
            data-filled={value ? '' : undefined}
            className={cx(!unstyled && 'kumi-wf-var-trigger') || undefined}
          >
            {value ? (
              <span className={cx(!unstyled && 'kumi-wf-var-chip') || undefined}>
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
                {placeholder}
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
        <div className={cx(!unstyled && 'kumi-wf-var-search-row') || undefined}>
          <Search
            size={12.5}
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-wf-var-search-icon') || undefined}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            onChange={(event) => setQuery(event.target.value)}
            className={cx(!unstyled && 'kumi-wf-var-search-input') || undefined}
          />
        </div>

        <div className={cx(!unstyled && 'kumi-wf-var-list') || undefined}>
          {filteredGroups.length === 0 ? (
            <div className={cx(!unstyled && 'kumi-wf-var-empty') || undefined}>{emptyMessage}</div>
          ) : (
            filteredGroups.map((group) => (
              <div key={group.id} className={cx(!unstyled && 'kumi-wf-var-group') || undefined}>
                <div className={cx(!unstyled && 'kumi-wf-var-group-title') || undefined}>
                  <span>{group.title}</span>
                  <span
                    data-scope={group.scope}
                    className={cx(!unstyled && 'kumi-wf-var-scope-badge') || undefined}
                  >
                    {SCOPE_LABELS[group.scope]}
                  </span>
                </div>
                {group.variables.map((variable) => {
                  const isSelected = variable.key === value
                  return (
                    <button
                      key={variable.key}
                      type="button"
                      data-selected={isSelected ? '' : undefined}
                      onClick={() => {
                        onChange(variable.key)
                        setOpen(false)
                        setQuery('')
                      }}
                      className={cx(!unstyled && 'kumi-wf-var-option') || undefined}
                    >
                      <Braces
                        size={11.5}
                        aria-hidden="true"
                        className={cx(!unstyled && 'kumi-wf-var-option-icon') || undefined}
                      />
                      <span className={cx(!unstyled && 'kumi-wf-var-option-name') || undefined}>
                        {variable.name}
                      </span>
                      <span className={cx(!unstyled && 'kumi-wf-var-option-type') || undefined}>
                        {variable.secret ? 'secret' : variable.type}
                      </span>
                    </button>
                  )
                })}
              </div>
            ))
          )}
        </div>
      </PopoverAdapter>

      {clearable && value && !disabled ? (
        <button
          type="button"
          aria-label="Clear variable"
          onClick={() => onChange('')}
          className={cx(!unstyled && 'kumi-wf-var-clear') || undefined}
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
  className
}: WorkflowOptionSelectProps): ReactNode {
  return (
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
      className={className}
    />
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
  className
}: WorkflowToggleRowProps): ReactNode {
  const switchId = useId()
  return (
    <div className={cx(!unstyled && 'kumi-wf-toggle-row', className) || undefined}>
      <div className={cx(!unstyled && 'kumi-wf-toggle-copy') || undefined}>
        <label htmlFor={switchId} className={cx(!unstyled && 'kumi-wf-toggle-label') || undefined}>
          <span>{label}</span>
          {hint ? (
            <TooltipAdapter label={hint} unstyled={unstyled}>
              <span
                className={cx(!unstyled && 'kumi-wf-section-hint') || undefined}
                aria-label={hint}
              >
                <HelpCircle size={11.5} aria-hidden="true" />
              </span>
            </TooltipAdapter>
          ) : null}
        </label>
        {description ? (
          <span className={cx(!unstyled && 'kumi-wf-toggle-desc') || undefined}>{description}</span>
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
  onChange,
  disabled = false,
  unstyled = false,
  className
}: WorkflowParameterSliderProps): ReactNode {
  const labelId = useId()
  const isDisabled = disabled || enabled === false
  const formatted = formatValue ? formatValue(value) : String(value)

  return (
    <div
      data-disabled={isDisabled ? '' : undefined}
      className={cx(!unstyled && 'kumi-wf-param-slider', className) || undefined}
    >
      <div className={cx(!unstyled && 'kumi-wf-param-slider-head') || undefined}>
        <div className={cx(!unstyled && 'kumi-wf-param-slider-title') || undefined}>
          {onEnabledChange !== undefined ? (
            <SwitchAdapter
              checked={enabled !== false}
              onCheckedChange={onEnabledChange}
              disabled={disabled}
              ariaLabel={`Enable ${label}`}
              size="sm"
              unstyled={unstyled}
            />
          ) : null}
          <span id={labelId} className={cx(!unstyled && 'kumi-wf-param-slider-label') || undefined}>
            {label}
          </span>
          {hint ? (
            <TooltipAdapter label={hint} unstyled={unstyled}>
              <span
                className={cx(!unstyled && 'kumi-wf-section-hint') || undefined}
                aria-label={hint}
              >
                <HelpCircle size={11.5} aria-hidden="true" />
              </span>
            </TooltipAdapter>
          ) : null}
        </div>
        <span className={cx(!unstyled && 'kumi-wf-param-slider-value') || undefined}>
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
  className
}: WorkflowSegmentedControlProps): ReactNode {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      data-size={size}
      className={cx(!unstyled && 'kumi-wf-segmented', className) || undefined}
    >
      {options.map((opt) => {
        const isSelected = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={isSelected}
            disabled={opt.disabled}
            data-active={isSelected ? '' : undefined}
            onClick={() => {
              if (!opt.disabled) onValueChange(opt.value)
            }}
            className={cx(!unstyled && 'kumi-wf-segmented-item') || undefined}
          >
            {opt.icon ? <span aria-hidden="true">{opt.icon}</span> : null}
            <span>{opt.label}</span>
          </button>
        )
      })}
    </div>
  )
}
