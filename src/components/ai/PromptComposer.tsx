// Auto-resizing IME-safe prompt composer with attachment tray, OS drag-drop, and Send/Stop control for @jeryfan/kumi/ai.
import { ArrowUp, FileText, Paperclip, Square, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent as ReactClipboardEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import { IconButtonAdapter, TooltipAdapter } from '../../adapters/index.js'
import { useKumi } from '../../provider/index.js'
import { cx } from '../../utils/index.js'
import { DEFAULT_AI_LABELS, type AgentAttachment, type PromptComposerProps } from './types.js'

const EMPTY_ATTACHMENTS: readonly AgentAttachment[] = []
const DEFAULT_MAX_HEIGHT = 180

export function PromptComposer({
  value: controlledValue,
  defaultValue = '',
  onValueChange,
  onSubmit,
  streaming = false,
  onStop,
  disabled = false,
  placeholder,
  maxHeight = DEFAULT_MAX_HEIGHT,
  attachments = EMPTY_ATTACHMENTS,
  onAttachFiles,
  onRemoveAttachment,
  accept,
  multiple = true,
  leadingSlot,
  trailingSlot,
  labels: customLabels,
  unstyled = false,
  classNames,
  className,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  ref,
  ...rest
}: PromptComposerProps): ReactNode {
  const { dir, density } = useKumi()
  const labels = useMemo(() => ({ ...DEFAULT_AI_LABELS, ...customLabels }), [customLabels])
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue)
  const [dropActive, setDropActive] = useState(false)

  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const isComposingRef = useRef(false)

  const value = controlledValue !== undefined ? controlledValue : uncontrolledValue

  const setValue = useCallback(
    (next: string) => {
      if (controlledValue === undefined) {
        setUncontrolledValue(next)
      }
      onValueChange?.(next)
    },
    [controlledValue, onValueChange]
  )

  // Auto-resize textarea height cleanly up to maxHeight without losing scrollTop or leaving stale overflow.
  const syncTextareaHeight = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    const prevScrollTop = el.scrollTop
    el.style.height = 'auto'
    const scrollH = el.scrollHeight
    const nextHeight = Math.min(scrollH, maxHeight)
    el.style.height = `${Math.max(24, nextHeight)}px`
    const exceedsMax = scrollH > maxHeight
    el.style.overflowY = exceedsMax ? 'auto' : 'hidden'
    if (exceedsMax) {
      el.scrollTop = prevScrollTop
    }
  }, [maxHeight])

  useLayoutEffect(() => {
    syncTextareaHeight()
  }, [value, syncTextareaHeight])

  // Recompute textarea height when horizontal width changes (e.g., split-pane resize).
  useEffect(() => {
    const el = textareaRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastWidth = el.clientWidth
    const observer = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect.width ?? el.clientWidth
      if (Math.abs(nextWidth - lastWidth) >= 0.5) {
        lastWidth = nextWidth
        syncTextareaHeight()
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [syncTextareaHeight])

  // Guarantee OS drag-drop overlay never sticks if drop happens outside the composer.
  useEffect(() => {
    if (!dropActive) return
    const resetDrop = (): void => setDropActive(false)
    window.addEventListener('drop', resetDrop)
    window.addEventListener('dragend', resetDrop)
    return () => {
      window.removeEventListener('drop', resetDrop)
      window.removeEventListener('dragend', resetDrop)
    }
  }, [dropActive])

  const canSubmit = !disabled && !streaming && (value.trim().length > 0 || attachments.length > 0)

  const triggerSubmit = useCallback(() => {
    if (!canSubmit) return
    const trimmed = value.trim()
    onSubmit?.(trimmed, attachments)
    if (controlledValue === undefined) {
      setUncontrolledValue('')
      onValueChange?.('')
    }
  }, [canSubmit, value, attachments, onSubmit, controlledValue, onValueChange])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.nativeEvent.isComposing || isComposingRef.current || event.keyCode === 229) {
      return
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      triggerSubmit()
    }
  }

  const canDropFiles = Boolean(onAttachFiles && !disabled)

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = event.target.files ? Array.from(event.target.files) : []
    event.target.value = ''
    const selected = multiple ? files : files.slice(0, 1)
    if (selected.length > 0) {
      onAttachFiles?.(selected)
    }
  }

  const handlePaste = (event: ReactClipboardEvent<HTMLTextAreaElement>): void => {
    if (!canDropFiles) return
    const clipboardData = event.clipboardData
    if (!clipboardData) return
    const files = extractClipboardFiles(clipboardData)
    if (files.length === 0) return
    const plainText =
      typeof clipboardData.getData === 'function' ? clipboardData.getData('text/plain') : ''
    if (plainText.length > 0) return
    event.preventDefault()
    onAttachFiles?.(multiple ? files : files.slice(0, 1))
  }

  const handleDragEnter = (event: ReactDragEvent<HTMLDivElement>): void => {
    onDragEnter?.(event)
    if (!canDropFiles) return
    if (!hasFileTransfer(event)) return
    event.preventDefault()
    setDropActive(true)
  }

  const handleDragOver = (event: ReactDragEvent<HTMLDivElement>): void => {
    onDragOver?.(event)
    if (!canDropFiles) return
    if (!hasFileTransfer(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  const handleDragLeave = (event: ReactDragEvent<HTMLDivElement>): void => {
    onDragLeave?.(event)
    if (!dropActive) return
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return
    }
    setDropActive(false)
  }

  const handleDrop = (event: ReactDragEvent<HTMLDivElement>): void => {
    onDrop?.(event)
    if (!canDropFiles || !hasFileTransfer(event)) {
      setDropActive(false)
      return
    }
    event.preventDefault()
    setDropActive(false)
    const files = Array.from(event.dataTransfer.files)
    const selected = multiple ? files : files.slice(0, 1)
    if (selected.length > 0) {
      onAttachFiles?.(selected)
    }
  }

  const showDropOverlay = dropActive && canDropFiles

  return (
    <div
      {...rest}
      ref={ref}
      dir={rest.dir ?? dir}
      data-kumi-scope={unstyled ? undefined : ''}
      data-kumi-density={density}
      data-slot="composer-root"
      data-disabled={disabled ? '' : undefined}
      data-streaming={streaming ? '' : undefined}
      data-drop-active={showDropOverlay ? '' : undefined}
      className={cx(!unstyled && 'kumi-ai-composer', classNames?.root, className) || undefined}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {attachments.length > 0 ? (
        <div
          data-slot="composer-attachments"
          className={
            cx(!unstyled && 'kumi-ai-composer-attachments', classNames?.attachments) || undefined
          }
        >
          {attachments.map((att) => (
            <span key={att.id} className={cx(!unstyled && 'kumi-ai-attachment-chip') || undefined}>
              <FileText size={12} aria-hidden="true" />
              <span className={cx(!unstyled && 'kumi-ai-attachment-name') || undefined}>
                {att.name}
              </span>
              {att.size !== undefined ? (
                <span className={cx(!unstyled && 'kumi-ai-attachment-size') || undefined}>
                  {formatFileSize(att.size)}
                </span>
              ) : null}
              {onRemoveAttachment ? (
                <button
                  type="button"
                  aria-label={labels.removeAttachment(att.name)}
                  disabled={disabled}
                  className={cx(!unstyled && 'kumi-ai-attachment-remove') || undefined}
                  onClick={() => onRemoveAttachment(att.id)}
                >
                  <X size={11} aria-hidden="true" />
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}

      <textarea
        ref={textareaRef}
        rows={1}
        value={value}
        disabled={disabled}
        aria-label={labels.composerLabel}
        placeholder={placeholder ?? labels.composerPlaceholder}
        data-slot="composer-textarea"
        style={{ maxHeight }}
        className={cx(!unstyled && 'kumi-ai-composer-textarea', classNames?.textarea) || undefined}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onCompositionStart={() => {
          isComposingRef.current = true
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false
        }}
      />

      <div
        data-slot="composer-footer"
        className={cx(!unstyled && 'kumi-ai-composer-footer', classNames?.footer) || undefined}
      >
        <div className={cx(!unstyled && 'kumi-ai-composer-tools') || undefined}>
          {onAttachFiles ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                hidden
                accept={accept}
                multiple={multiple}
                tabIndex={-1}
                aria-hidden="true"
                onChange={handleFileChange}
              />
              <IconButtonAdapter
                label={labels.attachFiles}
                icon={<Paperclip size={14} aria-hidden="true" />}
                disabled={disabled}
                unstyled={unstyled}
                className={cx(!unstyled && 'kumi-ai-composer-icon-btn') || undefined}
                onClick={() => fileInputRef.current?.click()}
              />
            </>
          ) : null}
          {leadingSlot}
        </div>

        <div className={cx(!unstyled && 'kumi-ai-composer-actions') || undefined}>
          {trailingSlot}
          {streaming ? (
            <TooltipAdapter label={labels.stop} disabled={disabled} unstyled={unstyled}>
              <button
                type="button"
                aria-label={labels.stop}
                disabled={disabled}
                data-slot="composer-submit"
                data-action="stop"
                className={
                  cx(!unstyled && 'kumi-ai-composer-submit', classNames?.submitButton) || undefined
                }
                onClick={() => onStop?.()}
              >
                <Square size={11} fill="currentColor" aria-hidden="true" />
              </button>
            </TooltipAdapter>
          ) : (
            <TooltipAdapter label={labels.send} disabled={!canSubmit} unstyled={unstyled}>
              <button
                type="button"
                aria-label={labels.send}
                disabled={!canSubmit}
                data-slot="composer-submit"
                data-action="send"
                className={
                  cx(!unstyled && 'kumi-ai-composer-submit', classNames?.submitButton) || undefined
                }
                onClick={triggerSubmit}
              >
                <ArrowUp size={15} strokeWidth={2.4} aria-hidden="true" />
              </button>
            </TooltipAdapter>
          )}
        </div>
      </div>

      {showDropOverlay ? (
        <div className={cx(!unstyled && 'kumi-ai-composer-drop-overlay') || undefined}>
          <span>{labels.dropFilesHint}</span>
        </div>
      ) : null}
    </div>
  )
}

function hasFileTransfer(event: ReactDragEvent<HTMLDivElement>): boolean {
  const types = event.dataTransfer?.types
  if (!types) return false
  return Array.from(types).includes('Files')
}

function extractClipboardFiles(data: DataTransfer): File[] {
  if (data.files && data.files.length > 0) {
    return Array.from(data.files)
  }
  const collected: File[] = []
  if (data.items) {
    for (const item of Array.from(data.items)) {
      if (item.kind === 'file') {
        const file = item.getAsFile()
        if (file) {
          collected.push(file)
        }
      }
    }
  }
  return collected
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
