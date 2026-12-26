// Progressive in-document find bar with case-sensitivity toggle, match counter, and Enter/Shift+Enter/Escape shortcuts.
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import {
  useEffect,
  useRef,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref
} from 'react'
import { IconButtonAdapter, TooltipAdapter } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import type { FileViewerLabels, ViewerFindMatchReport } from './types.js'

export interface ViewerFindBarProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  readonly open: boolean
  readonly focusRequestKey?: number
  readonly query: string
  readonly onQueryChange: (query: string) => void
  readonly caseSensitive: boolean
  readonly onCaseSensitiveChange: (caseSensitive: boolean) => void
  readonly matchReport?: ViewerFindMatchReport | null
  readonly onClose: () => void
  readonly labels: FileViewerLabels
  readonly unstyled?: boolean
  readonly className?: string
  readonly ref?: Ref<HTMLDivElement>
}

export function ViewerFindBar({
  open,
  focusRequestKey = 0,
  query,
  onQueryChange,
  caseSensitive,
  onCaseSensitiveChange,
  matchReport,
  onClose,
  labels,
  unstyled = false,
  className,
  onKeyDown,
  ref,
  ...rest
}: ViewerFindBarProps): ReactNode {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)

  useEffect(() => {
    if (open) {
      if (!wasOpenRef.current && document.activeElement instanceof HTMLElement) {
        previousFocusRef.current = document.activeElement
      }
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    wasOpenRef.current = open
  }, [open, focusRequestKey])

  if (!open) {
    return null
  }

  const totalMatches = matchReport?.totalMatches ?? 0
  const currentIndex = matchReport?.currentIndex ?? 0
  const displayIndex = totalMatches > 0 ? Math.min(Math.max(currentIndex, 1), totalMatches) : 0
  const hasMatches = totalMatches > 0

  const handleClose = () => {
    const prev = previousFocusRef.current
    previousFocusRef.current = null
    onClose()
    if (prev && prev.isConnected) {
      prev.focus()
    }
  }

  const handleContainerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event)
    if (event.defaultPrevented) {
      return
    }
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      handleClose()
    }
  }

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (event.shiftKey) {
        matchReport?.onPrevious?.()
      } else {
        matchReport?.onNext?.()
      }
    }
  }

  return (
    <div
      {...rest}
      ref={ref}
      role="search"
      aria-label={labels.find}
      data-kumi-scope={unstyled ? undefined : ''}
      data-slot="findBar"
      className={cx(!unstyled && 'kumi-viewer-findbar', className) || undefined}
      onKeyDown={handleContainerKeyDown}
    >
      <input
        ref={inputRef}
        type="search"
        value={query}
        placeholder={labels.findPlaceholder}
        aria-label={labels.findPlaceholder}
        className={cx(!unstyled && 'kumi-viewer-findbar-input') || undefined}
        onChange={(event) => {
          onQueryChange(event.target.value)
        }}
        onKeyDown={handleInputKeyDown}
      />

      <TooltipAdapter label={labels.findMatchCase ?? 'Match case'} unstyled={unstyled}>
        <button
          type="button"
          aria-label={labels.findMatchCase ?? 'Match case'}
          aria-pressed={caseSensitive}
          data-active={caseSensitive ? '' : undefined}
          className={cx(!unstyled && 'kumi-viewer-findbar-toggle') || undefined}
          onClick={() => {
            onCaseSensitiveChange(!caseSensitive)
          }}
        >
          Aa
        </button>
      </TooltipAdapter>

      <span
        data-slot="find-count"
        aria-live="polite"
        className={cx(!unstyled && 'kumi-viewer-findbar-count') || undefined}
      >
        {query.length > 0 ? `${displayIndex} / ${totalMatches}` : ''}
      </span>

      <IconButtonAdapter
        label={labels.findPrevious}
        icon={<ChevronUp size={15} />}
        disabled={!hasMatches || !matchReport?.onPrevious}
        unstyled={unstyled}
        onClick={() => {
          matchReport?.onPrevious?.()
        }}
      />

      <IconButtonAdapter
        label={labels.findNext}
        icon={<ChevronDown size={15} />}
        disabled={!hasMatches || !matchReport?.onNext}
        unstyled={unstyled}
        onClick={() => {
          matchReport?.onNext?.()
        }}
      />

      <IconButtonAdapter
        label={labels.closeFind}
        icon={<X size={15} />}
        unstyled={unstyled}
        onClick={handleClose}
      />
    </div>
  )
}
