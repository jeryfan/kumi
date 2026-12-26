'use client'
// Internal copy-to-clipboard button for fenced code blocks in @jeryfan/kumi/markdown-editor (private helper).
import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { copyTextToClipboard } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'

const COPIED_RESET_DELAY_MS = 1800

export interface CodeBlockCopyButtonProps {
  readonly code: string
  readonly copyLabel: string
  readonly copiedLabel: string
  readonly unstyled: boolean
}

export function CodeBlockCopyButton({
  code,
  copyLabel,
  copiedLabel,
  unstyled
}: CodeBlockCopyButtonProps): ReactNode {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
      }
    }
  }, [])

  const handleCopy = (): void => {
    void copyTextToClipboard(code).then((succeeded) => {
      if (!succeeded || !mountedRef.current) return
      setCopied(true)
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
      }
      timerRef.current = setTimeout(() => {
        if (mountedRef.current) {
          setCopied(false)
        }
      }, COPIED_RESET_DELAY_MS)
    })
  }

  return (
    <button
      type="button"
      aria-label={copied ? copiedLabel : copyLabel}
      data-copied={copied ? 'true' : undefined}
      className={cx(!unstyled && 'kumi-md-codeblock-copy') || undefined}
      onClick={handleCopy}
    >
      {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
      <span>{copied ? copiedLabel : copyLabel}</span>
    </button>
  )
}
