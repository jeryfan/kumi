'use client'
// Internal inline Find & Replace floating bar and search/replace helpers for CodeEditor (L2 editors).
import {
  CaseSensitive,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Regex,
  Replace,
  ReplaceAll,
  X
} from 'lucide-react'
import { useEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { IconButtonAdapter } from '../../adapters/index.js'
import { cx } from '../../utils/index.js'
import type { CodeEditorLabels } from './types.js'

export interface CodeSearchMatch {
  readonly start: number
  readonly end: number
}

export interface CodeSearchResult {
  readonly matches: readonly CodeSearchMatch[]
  readonly invalidRegex: boolean
}

export interface FindReplaceBarProps {
  readonly query: string
  readonly replaceValue: string
  readonly showReplace: boolean
  readonly caseSensitive: boolean
  readonly useRegex: boolean
  readonly invalidRegex: boolean
  readonly matchCount: number
  readonly activeMatchIndex: number
  readonly readOnly: boolean
  readonly disabled: boolean
  readonly unstyled: boolean
  readonly className?: string
  readonly labels: CodeEditorLabels
  readonly barRef?: RefObject<HTMLDivElement | null>
  readonly findInputRef: RefObject<HTMLInputElement | null>
  readonly replaceInputRef: RefObject<HTMLInputElement | null>
  readonly onQueryChange: (value: string) => void
  readonly onReplaceValueChange: (value: string) => void
  readonly onToggleShowReplace: () => void
  readonly onToggleCaseSensitive: () => void
  readonly onToggleUseRegex: () => void
  readonly onPrevMatch: () => void
  readonly onNextMatch: () => void
  readonly onReplace: () => void
  readonly onReplaceAll: () => void
  readonly onClose: () => void
}

const MAX_FIND_MATCHES = 10_000

export function findCodeMatches(
  code: string,
  query: string,
  caseSensitive: boolean,
  useRegex: boolean
): CodeSearchResult {
  if (query.length === 0) {
    return { matches: [], invalidRegex: false }
  }

  if (useRegex) {
    let regex: RegExp
    try {
      regex = new RegExp(query, caseSensitive ? 'g' : 'gi')
    } catch {
      // Why: user-typed regular expressions are often incomplete while editing; report invalid state instead of crashing.
      return { matches: [], invalidRegex: true }
    }

    const matches: CodeSearchMatch[] = []
    let match = regex.exec(code)
    while (match !== null && matches.length < MAX_FIND_MATCHES) {
      if (match[0].length === 0) {
        if (regex.lastIndex >= code.length) {
          break
        }
        regex.lastIndex += 1
      } else {
        matches.push({ start: match.index, end: match.index + match[0].length })
      }
      match = regex.exec(code)
    }
    return { matches, invalidRegex: false }
  }

  const haystack = caseSensitive ? code : code.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()
  const matches: CodeSearchMatch[] = []
  let offset = 0

  while (offset <= haystack.length && matches.length < MAX_FIND_MATCHES) {
    const found = haystack.indexOf(needle, offset)
    if (found < 0) break
    matches.push({ start: found, end: found + needle.length })
    offset = found + Math.max(1, needle.length)
  }

  return { matches, invalidRegex: false }
}

export function replaceSingleCodeMatch(
  code: string,
  match: CodeSearchMatch,
  replacement: string,
  query: string,
  caseSensitive: boolean,
  useRegex: boolean
): { readonly nextCode: string; readonly insertedLength: number } {
  const matchedSlice = code.slice(match.start, match.end)
  let nextSlice = replacement

  if (useRegex) {
    try {
      const regex = new RegExp(query, caseSensitive ? '' : 'i')
      nextSlice = matchedSlice.replace(regex, replacement)
    } catch {
      // Why: guard against invalid regex state if replace is triggered concurrently with an invalid query.
      return { nextCode: code, insertedLength: matchedSlice.length }
    }
  }

  const nextCode = code.slice(0, match.start) + nextSlice + code.slice(match.end)
  return { nextCode, insertedLength: nextSlice.length }
}

export function replaceAllCodeMatches(
  code: string,
  query: string,
  replacement: string,
  caseSensitive: boolean,
  useRegex: boolean
): string {
  if (query.length === 0) return code

  if (useRegex) {
    try {
      const regex = new RegExp(query, caseSensitive ? 'g' : 'gi')
      return code.replace(regex, replacement)
    } catch {
      // Why: guard against invalid regex state when user triggers Replace All with an incomplete pattern.
      return code
    }
  }

  const { matches } = findCodeMatches(code, query, caseSensitive, false)
  if (matches.length === 0) return code

  let result = ''
  let lastIndex = 0
  for (const match of matches) {
    result += code.slice(lastIndex, match.start) + replacement
    lastIndex = match.end
  }
  result += code.slice(lastIndex)
  return result
}

export function FindReplaceBar({
  query,
  replaceValue,
  showReplace,
  caseSensitive,
  useRegex,
  invalidRegex,
  matchCount,
  activeMatchIndex,
  readOnly,
  disabled,
  unstyled,
  className,
  labels,
  barRef,
  findInputRef,
  replaceInputRef,
  onQueryChange,
  onReplaceValueChange,
  onToggleShowReplace,
  onToggleCaseSensitive,
  onToggleUseRegex,
  onPrevMatch,
  onNextMatch,
  onReplace,
  onReplaceAll,
  onClose
}: FindReplaceBarProps): ReactNode {
  const canReplace = !readOnly && !disabled
  const hasMatches = matchCount > 0 && !invalidRegex
  const pendingFocusReplaceRef = useRef(false)

  useEffect(() => {
    if (!showReplace || !canReplace || !pendingFocusReplaceRef.current) return
    pendingFocusReplaceRef.current = false
    const focusReplace = (): void => {
      replaceInputRef.current?.focus()
      replaceInputRef.current?.select()
    }
    focusReplace()
    if (
      typeof window !== 'undefined' &&
      typeof window.requestAnimationFrame === 'function' &&
      document.activeElement !== replaceInputRef.current
    ) {
      const frame = window.requestAnimationFrame(focusReplace)
      return () => {
        window.cancelAnimationFrame(frame)
      }
    }
    return undefined
  }, [canReplace, replaceInputRef, showReplace])

  const handleContainerKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      return
    }
    const mod = event.metaKey || event.ctrlKey
    if (mod && !event.altKey && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      event.stopPropagation()
      findInputRef.current?.focus()
      findInputRef.current?.select()
      return
    }
    if (mod && !event.altKey && event.key.toLowerCase() === 'h' && canReplace) {
      event.preventDefault()
      event.stopPropagation()
      if (!showReplace) {
        pendingFocusReplaceRef.current = true
        onToggleShowReplace()
        return
      }
      replaceInputRef.current?.focus()
      replaceInputRef.current?.select()
    }
  }

  const handleFindKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (disabled) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.shiftKey) {
        onPrevMatch()
      } else {
        onNextMatch()
      }
    }
  }

  const handleReplaceKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (disabled || readOnly) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.metaKey || event.ctrlKey) {
        onReplaceAll()
      } else {
        onReplace()
      }
    }
  }

  const matchStatusText = invalidRegex
    ? labels.invalidRegex
    : query.length === 0
      ? ''
      : hasMatches
        ? labels.matchCount(Math.min(activeMatchIndex + 1, matchCount), matchCount)
        : labels.noMatches

  return (
    <div
      ref={barRef}
      role="region"
      aria-label={labels.findAndReplace}
      data-slot="find-bar"
      data-disabled={disabled ? '' : undefined}
      className={cx(!unstyled && 'kumi-code-find-bar', className) || undefined}
      onKeyDown={handleContainerKeyDown}
    >
      <div className={cx(!unstyled && 'kumi-code-find-row') || undefined}>
        {canReplace ? (
          <IconButtonAdapter
            label={labels.toggleReplace}
            aria-expanded={showReplace}
            disabled={disabled}
            icon={
              showReplace ? (
                <ChevronDown size={13} aria-hidden="true" />
              ) : (
                <ChevronRight
                  size={13}
                  aria-hidden="true"
                  className={cx(!unstyled && 'kumi-code-find-chevron-collapsed') || undefined}
                />
              )
            }
            unstyled={unstyled}
            className={cx(!unstyled && 'kumi-code-find-btn') || undefined}
            onClick={onToggleShowReplace}
          />
        ) : null}

        <div
          className={cx(!unstyled && 'kumi-code-find-input-wrap') || undefined}
          data-invalid={invalidRegex ? 'true' : undefined}
        >
          <input
            ref={findInputRef}
            type="text"
            value={query}
            disabled={disabled}
            placeholder={labels.findPlaceholder}
            aria-label={labels.findPlaceholder}
            aria-invalid={invalidRegex || undefined}
            spellCheck={false}
            className={cx(!unstyled && 'kumi-code-find-input') || undefined}
            onChange={(event) => {
              onQueryChange(event.target.value)
            }}
            onKeyDown={handleFindKeyDown}
          />
          <div className={cx(!unstyled && 'kumi-code-find-toggles') || undefined}>
            <IconButtonAdapter
              label={labels.matchCase}
              active={caseSensitive}
              aria-pressed={caseSensitive}
              disabled={disabled}
              icon={<CaseSensitive size={13} aria-hidden="true" />}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-code-find-toggle') || undefined}
              onClick={onToggleCaseSensitive}
            />
            <IconButtonAdapter
              label={labels.useRegex}
              active={useRegex}
              aria-pressed={useRegex}
              disabled={disabled}
              icon={<Regex size={13} aria-hidden="true" />}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-code-find-toggle') || undefined}
              onClick={onToggleUseRegex}
            />
          </div>
        </div>

        <span
          role="status"
          aria-live="polite"
          data-invalid={invalidRegex ? 'true' : undefined}
          data-empty={!hasMatches && query.length > 0 ? 'true' : undefined}
          className={cx(!unstyled && 'kumi-code-find-count') || undefined}
        >
          {matchStatusText}
        </span>

        <div className={cx(!unstyled && 'kumi-code-find-actions') || undefined}>
          <IconButtonAdapter
            label={labels.previousMatch}
            disabled={disabled || !hasMatches}
            icon={<ChevronUp size={13} aria-hidden="true" />}
            unstyled={unstyled}
            className={cx(!unstyled && 'kumi-code-find-btn') || undefined}
            onClick={onPrevMatch}
          />
          <IconButtonAdapter
            label={labels.nextMatch}
            disabled={disabled || !hasMatches}
            icon={<ChevronDown size={13} aria-hidden="true" />}
            unstyled={unstyled}
            className={cx(!unstyled && 'kumi-code-find-btn') || undefined}
            onClick={onNextMatch}
          />
          <IconButtonAdapter
            label={labels.closeFind}
            disabled={disabled}
            icon={<X size={13} aria-hidden="true" />}
            unstyled={unstyled}
            className={cx(!unstyled && 'kumi-code-find-btn') || undefined}
            onClick={onClose}
          />
        </div>
      </div>

      {canReplace && showReplace ? (
        <div
          className={
            cx(!unstyled && 'kumi-code-find-row', !unstyled && 'kumi-code-replace-row') || undefined
          }
        >
          <span
            aria-hidden="true"
            className={cx(!unstyled && 'kumi-code-find-spacer') || undefined}
          />
          <div className={cx(!unstyled && 'kumi-code-find-input-wrap') || undefined}>
            <input
              ref={replaceInputRef}
              type="text"
              value={replaceValue}
              disabled={disabled}
              placeholder={labels.replacePlaceholder}
              aria-label={labels.replacePlaceholder}
              spellCheck={false}
              className={cx(!unstyled && 'kumi-code-find-input') || undefined}
              onChange={(event) => {
                onReplaceValueChange(event.target.value)
              }}
              onKeyDown={handleReplaceKeyDown}
            />
          </div>
          <div className={cx(!unstyled && 'kumi-code-find-actions') || undefined}>
            <IconButtonAdapter
              label={labels.replace}
              disabled={disabled || !hasMatches}
              icon={<Replace size={13} aria-hidden="true" />}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-code-find-btn') || undefined}
              onClick={onReplace}
            />
            <IconButtonAdapter
              label={labels.replaceAll}
              disabled={disabled || !hasMatches}
              icon={<ReplaceAll size={13} aria-hidden="true" />}
              unstyled={unstyled}
              className={cx(!unstyled && 'kumi-code-find-btn') || undefined}
              onClick={onReplaceAll}
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}
