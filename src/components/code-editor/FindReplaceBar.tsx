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
const MAX_REGEX_STEPS = 20_000
const MAX_REGEX_DURATION_MS = 50
const REGEX_ESCAPE_RE = /[.*+?^${}()|[\]\\]/g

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
    if (isUnsafeRegexPattern(query)) {
      return { matches: [], invalidRegex: true }
    }
    let regex: RegExp
    try {
      regex = new RegExp(query, caseSensitive ? 'g' : 'gi')
    } catch {
      // Why: user-typed regular expressions are often incomplete while editing; report invalid state instead of crashing.
      return { matches: [], invalidRegex: true }
    }

    const matches: CodeSearchMatch[] = []
    const startMs = nowMs()
    let steps = 0
    let match = regex.exec(code)
    while (match !== null && matches.length < MAX_FIND_MATCHES) {
      steps += 1
      if (steps > MAX_REGEX_STEPS) break
      if ((steps & 63) === 0 && nowMs() - startMs > MAX_REGEX_DURATION_MS) break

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

  const matches: CodeSearchMatch[] = []
  if (caseSensitive) {
    let offset = 0
    while (offset <= code.length && matches.length < MAX_FIND_MATCHES) {
      const found = code.indexOf(query, offset)
      if (found < 0) break
      matches.push({ start: found, end: found + query.length })
      offset = found + Math.max(1, query.length)
    }
    return { matches, invalidRegex: false }
  }

  // Use an escaped case-insensitive RegExp against original `code` so Unicode characters
  // that expand under `toLowerCase()` (e.g. 'İ' \u0130 -> 'i\u0307') never drift UTF-16 slice offsets.
  const literalRegex = new RegExp(escapeRegExpLiteral(query), 'gi')
  let match = literalRegex.exec(code)
  while (match !== null && matches.length < MAX_FIND_MATCHES) {
    if (match[0].length === 0) {
      if (literalRegex.lastIndex >= code.length) break
      literalRegex.lastIndex += 1
    } else {
      matches.push({ start: match.index, end: match.index + match[0].length })
    }
    match = literalRegex.exec(code)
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
    if (isUnsafeRegexPattern(query)) {
      return { nextCode: code, insertedLength: matchedSlice.length }
    }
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
    if (isUnsafeRegexPattern(query)) return code
    let regex: RegExp
    try {
      regex = new RegExp(query, caseSensitive ? 'g' : 'gi')
    } catch {
      // Why: guard against invalid regex state when user triggers Replace All with an incomplete pattern.
      return code
    }

    let result = ''
    let lastIndex = 0
    let matchCount = 0
    let steps = 0
    const startMs = nowMs()
    let match = regex.exec(code)
    while (match !== null && matchCount < MAX_FIND_MATCHES) {
      steps += 1
      if (steps > MAX_REGEX_STEPS) break
      if ((steps & 63) === 0 && nowMs() - startMs > MAX_REGEX_DURATION_MS) break

      if (match[0].length === 0) {
        if (regex.lastIndex >= code.length) break
        regex.lastIndex += 1
      } else {
        result +=
          code.slice(lastIndex, match.index) + expandRegexReplacement(replacement, match, code)
        lastIndex = match.index + match[0].length
        matchCount += 1
      }
      match = regex.exec(code)
    }
    if (matchCount === 0) return code
    result += code.slice(lastIndex)
    return result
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

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

function escapeRegExpLiteral(value: string): string {
  return value.replace(REGEX_ESCAPE_RE, '\\$&')
}

function readRepeatingQuantifierEnd(pattern: string, index: number): number {
  const ch = pattern[index]
  if (ch === '+' || ch === '*') {
    return pattern[index + 1] === '?' ? index + 2 : index + 1
  }
  if (ch !== '{') return -1
  let pos = index + 1
  let minStr = ''
  while (
    pos < pattern.length &&
    pattern[pos] !== undefined &&
    pattern[pos] >= '0' &&
    pattern[pos] <= '9'
  ) {
    minStr += pattern[pos]
    pos += 1
  }
  if (minStr.length === 0) return -1
  let isRepeating = false
  if (pattern[pos] === '}') {
    isRepeating = Number(minStr) > 1
    pos += 1
  } else if (pattern[pos] === ',') {
    pos += 1
    let maxStr = ''
    while (
      pos < pattern.length &&
      pattern[pos] !== undefined &&
      pattern[pos] >= '0' &&
      pattern[pos] <= '9'
    ) {
      maxStr += pattern[pos]
      pos += 1
    }
    if (pattern[pos] !== '}') return -1
    isRepeating = maxStr.length === 0 || Number(maxStr) > 1
    pos += 1
  } else {
    return -1
  }
  if (!isRepeating) return -1
  return pattern[pos] === '?' ? pos + 1 : pos
}

function isUnsafeRegexPattern(pattern: string): boolean {
  const groupStack: Array<{ hasQuantifier: boolean }> = []
  let inCharClass = false
  let i = 0

  while (i < pattern.length) {
    const ch = pattern[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (inCharClass) {
      if (ch === ']') inCharClass = false
      i += 1
      continue
    }
    if (ch === '[') {
      inCharClass = true
      i += 1
      continue
    }
    if (ch === '(') {
      groupStack.push({ hasQuantifier: false })
      i += 1
      if (pattern[i] === '?') {
        const next = pattern[i + 1]
        if (next === ':' || next === '=' || next === '!') {
          i += 2
        } else if (next === '<') {
          if (pattern[i + 2] === '=' || pattern[i + 2] === '!') {
            i += 3
          } else {
            const closeName = pattern.indexOf('>', i + 2)
            i = closeName >= 0 ? closeName + 1 : i + 2
          }
        }
      }
      continue
    }
    if (ch === ')') {
      const closed = groupStack.pop()
      i += 1
      const quantEnd = readRepeatingQuantifierEnd(pattern, i)
      const isQuantifiedGroup = quantEnd > i
      if (closed?.hasQuantifier && isQuantifiedGroup) {
        return true
      }
      const parent = groupStack[groupStack.length - 1]
      if (parent && (closed?.hasQuantifier || isQuantifiedGroup)) {
        parent.hasQuantifier = true
      }
      if (isQuantifiedGroup) {
        i = quantEnd
      }
      continue
    }

    const quantEnd = readRepeatingQuantifierEnd(pattern, i)
    if (quantEnd > i) {
      const current = groupStack[groupStack.length - 1]
      if (current) {
        current.hasQuantifier = true
      }
      i = quantEnd
      continue
    }

    i += 1
  }

  return false
}

function expandRegexReplacement(replacement: string, match: RegExpExecArray, code: string): string {
  if (!replacement.includes('$')) return replacement
  let out = ''
  let i = 0
  while (i < replacement.length) {
    const ch = replacement[i]
    if (ch !== '$' || i + 1 >= replacement.length) {
      out += ch ?? ''
      i += 1
      continue
    }
    const next = replacement[i + 1]
    if (next === '$') {
      out += '$'
      i += 2
    } else if (next === '&') {
      out += match[0] ?? ''
      i += 2
    } else if (next === '`') {
      out += code.slice(0, match.index)
      i += 2
    } else if (next === "'") {
      out += code.slice(match.index + (match[0]?.length ?? 0))
      i += 2
    } else if (next === '<' && match.groups) {
      const close = replacement.indexOf('>', i + 2)
      if (close > i + 2) {
        const name = replacement.slice(i + 2, close)
        out += match.groups[name] ?? ''
        i = close + 1
      } else {
        out += '$<'
        i += 2
      }
    } else if (next !== undefined && next >= '0' && next <= '9') {
      const twoDigit = replacement.slice(i + 1, i + 3)
      const twoIdx =
        twoDigit.length === 2 && twoDigit >= '10' && twoDigit <= '99' ? Number(twoDigit) : -1
      if (twoIdx > 0 && twoIdx < match.length) {
        out += match[twoIdx] ?? ''
        i += 3
      } else {
        const oneIdx = Number(next)
        if (oneIdx > 0 && oneIdx < match.length) {
          out += match[oneIdx] ?? ''
          i += 2
        } else {
          out += `$${next}`
          i += 2
        }
      }
    } else {
      out += `$${next ?? ''}`
      i += 2
    }
  }
  return out
}
