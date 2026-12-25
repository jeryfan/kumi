// Shared zero-native-control UI helpers, avatars, relative time formatters, and modal shell for Kumi OS.
import { Check, ChevronDown, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AgentProfile, OsLanguage, Project, TaskPriority, TaskStatus } from './types.js'

export const KUMI_FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kumi-ring/55 focus-visible:ring-offset-1 focus-visible:ring-offset-kumi-surface'

export function formatRelativeTime(iso: string | null | undefined, lang: OsLanguage): string {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return ''
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (diffSec < 60) return lang === 'zh-CN' ? '刚刚' : 'now'
  const mins = Math.floor(diffSec / 60)
  if (mins < 60) return lang === 'zh-CN' ? `${mins}分钟` : `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return lang === 'zh-CN' ? `${hours}小时` : `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 30) return lang === 'zh-CN' ? `${days}天` : `${days}d`
  const months = Math.floor(days / 30)
  return lang === 'zh-CN' ? `${months}个月` : `${months}mo`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function statusMeta(
  status: TaskStatus,
  lang: OsLanguage
): { readonly label: string; readonly color: string } {
  switch (status) {
    case 'todo':
      return { label: lang === 'zh-CN' ? '待开始' : 'To Do', color: '#8b8e95' }
    case 'in_progress':
      return { label: lang === 'zh-CN' ? '执行中' : 'In Progress', color: '#3b82f6' }
    case 'pending_review':
      return { label: lang === 'zh-CN' ? '待确认' : 'Pending Review', color: '#d97706' }
    case 'done':
      return { label: lang === 'zh-CN' ? '已完成' : 'Completed', color: '#16a34a' }
  }
}

export function priorityMeta(
  priority: TaskPriority,
  lang: OsLanguage
): { readonly label: string; readonly toneClass: string } {
  switch (priority) {
    case 'urgent':
      return {
        label: lang === 'zh-CN' ? '紧急' : 'Urgent',
        toneClass: 'bg-kumi-danger/12 text-kumi-danger border-kumi-danger/25'
      }
    case 'high':
      return {
        label: lang === 'zh-CN' ? '高' : 'High',
        toneClass: 'bg-kumi-warning/12 text-kumi-warning border-kumi-warning/25'
      }
    case 'medium':
      return {
        label: lang === 'zh-CN' ? '中' : 'Medium',
        toneClass: 'bg-kumi-info/12 text-kumi-info border-kumi-info/25'
      }
    case 'low':
      return {
        label: lang === 'zh-CN' ? '低' : 'Low',
        toneClass: 'bg-kumi-surface-subtle text-kumi-fg-muted border-kumi-border'
      }
  }
}

export function ProjectIconBadge({
  project,
  size = 'sm'
}: {
  readonly project: Pick<Project, 'name' | 'iconText' | 'color'>
  readonly size?: 'xs' | 'sm' | 'md'
}): ReactNode {
  const dim =
    size === 'xs'
      ? 'h-4 w-4 text-[9px] rounded-[4px]'
      : size === 'md'
        ? 'h-7 w-7 text-xs rounded-kumi-md'
        : 'h-[18px] w-[18px] text-[10px] rounded-[5px]'
  return (
    <span
      aria-hidden="true"
      className={`inline-flex flex-shrink-0 items-center justify-center font-semibold text-white shadow-xs ${dim}`}
      style={{ backgroundColor: project.color || '#3b82f6' }}
    >
      {(project.iconText || project.name.slice(0, 1)).slice(0, 2)}
    </span>
  )
}

export function AgentAvatarBadge({
  agent,
  size = 'sm'
}: {
  readonly agent: Pick<AgentProfile, 'name' | 'displayName' | 'avatar' | 'color'>
  readonly size?: 'xs' | 'sm' | 'md'
}): ReactNode {
  const dim =
    size === 'xs'
      ? 'h-4 w-4 text-[10px]'
      : size === 'md'
        ? 'h-8 w-8 text-sm'
        : 'h-5 w-5 text-[11px]'
  const isEmoji = /\p{Extended_Pictographic}/u.test(agent.avatar)
  return (
    <span
      aria-hidden="true"
      className={`inline-flex flex-shrink-0 items-center justify-center rounded-full font-semibold ${dim}`}
      style={{
        backgroundColor: isEmoji ? 'var(--kumi-surface-subtle)' : agent.color || '#4f46e5',
        color: isEmoji ? 'var(--kumi-fg)' : '#ffffff',
        border: '1px solid color-mix(in srgb, var(--kumi-fg) 22%, var(--kumi-border))'
      }}
    >
      {agent.avatar || agent.displayName.slice(0, 1)}
    </span>
  )
}

export function OsToggleSwitch({
  checked,
  onChange,
  ariaLabel,
  disabled = false
}: {
  readonly checked: boolean
  readonly onChange: (next: boolean) => void
  readonly ariaLabel: string
  readonly disabled?: boolean
}): ReactNode {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full border transition-colors disabled:opacity-50 ${KUMI_FOCUS_RING} ${
        checked
          ? 'border-kumi-ring bg-kumi-ring'
          : 'border-kumi-border-strong bg-kumi-surface-subtle'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full shadow-sm transition-transform ${
          checked
            ? 'bg-kumi-accent-fg translate-x-4 rtl:-translate-x-4'
            : 'bg-white translate-x-0.5 rtl:-translate-x-0.5'
        }`}
      />
    </button>
  )
}

export interface OsSelectOption {
  readonly value: string
  readonly label: string
  readonly description?: string
  readonly badge?: string
}

export function OsSelect({
  value,
  options,
  onChange,
  placeholder = 'Select…',
  ariaLabel,
  size = 'sm',
  className = ''
}: {
  readonly value: string
  readonly options: readonly OsSelectOption[]
  readonly onChange: (value: string) => void
  readonly placeholder?: string
  readonly ariaLabel: string
  readonly size?: 'xs' | 'sm'
  readonly className?: string
}): ReactNode {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const selected = options.find((opt) => opt.value === value)

  useEffect(() => {
    if (!open) return
    const handlePointer = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        // Why: EventTarget inside document mousedown is always a Node when checking DOM containment.
        setOpen(false)
      }
    }
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey, true)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey, true)
    }
  }, [open])

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex w-full items-center justify-between gap-2 rounded-kumi-md border border-kumi-border bg-kumi-surface text-kumi-fg transition-colors hover:bg-kumi-surface-hover ${KUMI_FOCUS_RING} ${
          size === 'xs' ? 'h-7 px-2 text-[11.5px]' : 'h-8 px-2.5 text-xs'
        }`}
      >
        <span className="truncate font-medium">{selected ? selected.label : placeholder}</span>
        <ChevronDown
          size={13}
          className={`flex-shrink-0 text-kumi-fg-muted transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute start-0 top-full z-50 mt-1 max-h-60 min-w-full overflow-y-auto rounded-kumi-lg border border-kumi-border bg-kumi-surface p-1 shadow-lg"
        >
          {options.map((opt) => {
            const active = opt.value === value
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value)
                  setOpen(false)
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-kumi-sm px-2.5 py-1.5 text-start text-xs transition-colors ${KUMI_FOCUS_RING} ${
                  active
                    ? 'bg-kumi-surface-subtle font-medium text-kumi-fg'
                    : 'text-kumi-fg hover:bg-kumi-surface-hover'
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{opt.label}</span>
                  {opt.description ? (
                    <span className="block truncate text-[10.5px] text-kumi-fg-muted">
                      {opt.description}
                    </span>
                  ) : null}
                </span>
                {opt.badge ? (
                  <span className="rounded bg-kumi-surface-subtle px-1.5 py-0.5 text-[10px] text-kumi-fg-muted">
                    {opt.badge}
                  </span>
                ) : null}
                {active ? <Check size={12} className="flex-shrink-0 text-kumi-ring" /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

export function OsModal({
  open,
  title,
  subtitle,
  onClose,
  maxWidth = 'max-w-lg',
  closeLabel = '关闭',
  footer,
  children
}: {
  readonly open: boolean
  readonly title: string
  readonly subtitle?: string
  readonly onClose: () => void
  readonly maxWidth?: string
  readonly closeLabel?: string
  readonly footer?: ReactNode
  readonly children: ReactNode
}): ReactNode {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !ev.defaultPrevented) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) onClose()
      }}
    >
      <div
        className={`flex max-h-[85vh] w-full flex-col overflow-hidden rounded-kumi-lg border border-kumi-border bg-kumi-surface shadow-xl ${maxWidth}`}
      >
        <div className="flex flex-shrink-0 items-start justify-between gap-3 border-b border-kumi-border px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-kumi-fg">{title}</h2>
            {subtitle ? (
              <p className="mt-0.5 truncate text-[11.5px] text-kumi-fg-muted">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-kumi-md text-kumi-fg-muted hover:bg-kumi-surface-hover hover:text-kumi-fg ${KUMI_FOCUS_RING}`}
          >
            <X size={15} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
        {footer ? (
          <div className="flex-shrink-0 border-t border-kumi-border bg-kumi-surface px-4 py-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  )
}
