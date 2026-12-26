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
    if (isUnsafeRegexPattern(query, caseSensitive)) {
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
    if (isUnsafeRegexPattern(query, caseSensitive)) {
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
    if (isUnsafeRegexPattern(query, caseSensitive)) return code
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

interface AsciiCharSet {
  readonly w0: number
  readonly w1: number
  readonly w2: number
  readonly w3: number
  readonly nonAscii: boolean
}

type RegexAstNode =
  | { readonly kind: 'charset'; readonly set: AsciiCharSet }
  | { readonly kind: 'anchor' }
  | { readonly kind: 'lookaround'; readonly body: RegexAstNode }
  | { readonly kind: 'backref' }
  | {
      readonly kind: 'quantified'
      readonly body: RegexAstNode
      readonly min: number
      readonly max: number
    }
  | { readonly kind: 'sequence'; readonly items: readonly RegexAstNode[] }
  | { readonly kind: 'alternation'; readonly branches: readonly RegexAstNode[] }
  | { readonly kind: 'group'; readonly body: RegexAstNode }

interface RegexParseState {
  pos: number
  depth: number
  tooDeep: boolean
  syntaxError: boolean
}

const MAX_REGEX_PARSE_DEPTH = 64
const MAX_SAFE_REGEX_PATHS = 10_000
const MAX_FIXED_SEQ_LEN = 32
const MAX_PAIRWISE_ALT_BRANCHES = 64

const EMPTY_CHAR_SET: AsciiCharSet = { w0: 0, w1: 0, w2: 0, w3: 0, nonAscii: false }
const ALL_CHAR_SET: AsciiCharSet = {
  w0: 0xffffffff,
  w1: 0xffffffff,
  w2: 0xffffffff,
  w3: 0xffffffff,
  nonAscii: true
}
const DIGIT_CHAR_SET = charSetRange(48, 57, true)
const WORD_CHAR_SET = charSetUnion(
  charSetUnion(DIGIT_CHAR_SET, charSetRange(65, 90, true)),
  charSetUnion(charSetRange(97, 122, true), charSetFromCode(95, true))
)
const SPACE_CHAR_SET: AsciiCharSet = {
  ...charSetUnion(
    charSetUnion(charSetFromCode(32, true), charSetFromCode(9, true)),
    charSetUnion(
      charSetUnion(charSetFromCode(10, true), charSetFromCode(13, true)),
      charSetUnion(charSetFromCode(12, true), charSetFromCode(11, true))
    )
  ),
  nonAscii: true
}
const DOT_CHAR_SET = charSetInvert(
  charSetUnion(charSetFromCode(10, true), charSetFromCode(13, true))
)

function isUnsafeRegexPattern(pattern: string, caseSensitive: boolean): boolean {
  const state: RegexParseState = { pos: 0, depth: 0, tooDeep: false, syntaxError: false }
  const ast = parseRegexAlternation(pattern, state, caseSensitive)
  if (state.tooDeep) return true
  if (state.syntaxError || state.pos !== pattern.length) {
    // Let RegExp constructor report malformed syntax directly.
    return false
  }
  return isRegexAstUnsafe(ast)
}

function isRegexAstUnsafe(node: RegexAstNode): boolean {
  switch (node.kind) {
    case 'charset':
    case 'anchor':
    case 'backref':
      return false
    case 'group':
    case 'lookaround':
      return isRegexAstUnsafe(node.body)
    case 'sequence':
      return node.items.some(isRegexAstUnsafe)
    case 'alternation':
      return node.branches.some(isRegexAstUnsafe)
    case 'quantified': {
      if (isRegexAstUnsafe(node.body)) return true
      if (node.max <= 1) return false
      if (hasUnboundedQuantifier(node.body)) return true
      const branching = estimateIterationBranching(node.body, firstCharSet(node.body))
      if (node.max === Number.POSITIVE_INFINITY) {
        return branching > 1
      }
      return powCapped(branching, node.max, MAX_SAFE_REGEX_PATHS + 1) > MAX_SAFE_REGEX_PATHS
    }
  }
}

function estimateIterationBranching(node: RegexAstNode, followSet: AsciiCharSet): number {
  const cap = MAX_SAFE_REGEX_PATHS + 1
  switch (node.kind) {
    case 'charset':
    case 'anchor':
    case 'lookaround':
      return 1
    case 'backref':
      return 2
    case 'group':
      return estimateIterationBranching(node.body, followSet)
    case 'alternation': {
      const branches = flattenAlternationBranches(node)
      const overlapping = hasOverlappingBranches(branches)
      if (!overlapping) {
        let maxBranch = 1
        for (const branch of branches) {
          maxBranch = Math.max(maxBranch, estimateIterationBranching(branch, followSet))
          if (maxBranch >= cap) return cap
        }
        return maxBranch
      }
      let sum = 0
      for (const branch of branches) {
        sum += estimateIterationBranching(branch, followSet)
        if (sum >= cap) return cap
      }
      return Math.max(2, sum)
    }
    case 'sequence': {
      let suffixFirst = followSet
      let total = 1
      for (let i = node.items.length - 1; i >= 0; i -= 1) {
        const item = node.items[i]
        if (!item) continue
        const itemBranch = estimateIterationBranching(item, suffixFirst)
        total = Math.min(cap, total * itemBranch)
        if (total >= cap) return cap
        const itemFirst = firstCharSet(item)
        suffixFirst = canMatchEmpty(item) ? charSetUnion(itemFirst, suffixFirst) : itemFirst
      }
      return total
    }
    case 'quantified': {
      if (node.max === Number.POSITIVE_INFINITY) return cap
      if (node.max === 0) return 1
      if (node.max === 1) {
        const bodyBranch = estimateIterationBranching(node.body, followSet)
        if (node.min === 1) return bodyBranch
        if (charSetsOverlap(firstCharSet(node.body), followSet)) {
          return Math.min(cap, 1 + bodyBranch)
        }
        return bodyBranch
      }
      const bodyFirst = firstCharSet(node.body)
      const innerBranch = estimateIterationBranching(node.body, bodyFirst)
      const repeatedBranch = powCapped(innerBranch, node.max, cap)
      if (node.min === node.max) return repeatedBranch
      if (!charSetsOverlap(bodyFirst, followSet)) {
        return repeatedBranch
      }
      const lengthChoices = node.max - node.min + 1
      return Math.min(cap, lengthChoices * repeatedBranch)
    }
  }
}

function flattenAlternationBranches(node: RegexAstNode): readonly RegexAstNode[] {
  const result: RegexAstNode[] = []
  const visit = (item: RegexAstNode): void => {
    if (item.kind === 'group') {
      visit(item.body)
      return
    }
    if (item.kind === 'alternation') {
      for (const branch of item.branches) {
        visit(branch)
      }
      return
    }
    result.push(item)
  }
  visit(node)
  return result
}

function hasOverlappingBranches(branches: readonly RegexAstNode[]): boolean {
  if (branches.length < 2) return false
  if (branches.length > MAX_PAIRWISE_ALT_BRANCHES) {
    let seen = EMPTY_CHAR_SET
    let emptyCount = 0
    for (const branch of branches) {
      if (canMatchEmpty(branch)) {
        emptyCount += 1
        if (emptyCount > 1) return true
      }
      const first = firstCharSet(branch)
      if (charSetsOverlap(seen, first)) return true
      seen = charSetUnion(seen, first)
    }
    return false
  }
  for (let i = 0; i < branches.length; i += 1) {
    const left = branches[i]
    if (!left) continue
    for (let j = i + 1; j < branches.length; j += 1) {
      const right = branches[j]
      if (!right) continue
      if (branchesCanOverlap(left, right)) return true
    }
  }
  return false
}

function branchesCanOverlap(left: RegexAstNode, right: RegexAstNode): boolean {
  if (canMatchEmpty(left) && canMatchEmpty(right)) return true
  const seqLeft = extractFixedCharSequence(left)
  const seqRight = extractFixedCharSequence(right)
  if (seqLeft !== null && seqRight !== null) {
    if (seqLeft.length === 0 || seqRight.length === 0) return true
    const minLen = Math.min(seqLeft.length, seqRight.length)
    for (let i = 0; i < minLen; i += 1) {
      const a = seqLeft[i]
      const b = seqRight[i]
      if (a && b && !charSetsOverlap(a, b)) {
        return false
      }
    }
    return true
  }
  return charSetsOverlap(firstCharSet(left), firstCharSet(right))
}

function extractFixedCharSequence(node: RegexAstNode): readonly AsciiCharSet[] | null {
  const out: AsciiCharSet[] = []
  const visit = (item: RegexAstNode): boolean => {
    switch (item.kind) {
      case 'anchor':
      case 'lookaround':
        return true
      case 'charset':
        if (out.length >= MAX_FIXED_SEQ_LEN) return false
        out.push(item.set)
        return true
      case 'group':
        return visit(item.body)
      case 'sequence':
        for (const child of item.items) {
          if (!visit(child)) return false
        }
        return true
      case 'quantified': {
        if (item.min !== item.max || item.max > 16) return false
        for (let i = 0; i < item.max; i += 1) {
          if (!visit(item.body)) return false
        }
        return true
      }
      case 'alternation':
      case 'backref':
        return false
    }
  }
  return visit(node) ? out : null
}

function hasUnboundedQuantifier(node: RegexAstNode): boolean {
  switch (node.kind) {
    case 'charset':
    case 'anchor':
    case 'backref':
    case 'lookaround':
      return false
    case 'group':
      return hasUnboundedQuantifier(node.body)
    case 'sequence':
      return node.items.some(hasUnboundedQuantifier)
    case 'alternation':
      return node.branches.some(hasUnboundedQuantifier)
    case 'quantified':
      return node.max === Number.POSITIVE_INFINITY || hasUnboundedQuantifier(node.body)
  }
}

function canMatchEmpty(node: RegexAstNode): boolean {
  switch (node.kind) {
    case 'charset':
      return false
    case 'anchor':
    case 'lookaround':
    case 'backref':
      return true
    case 'group':
      return canMatchEmpty(node.body)
    case 'sequence':
      return node.items.every(canMatchEmpty)
    case 'alternation':
      return node.branches.some(canMatchEmpty)
    case 'quantified':
      return node.min === 0 || canMatchEmpty(node.body)
  }
}

function firstCharSet(node: RegexAstNode): AsciiCharSet {
  switch (node.kind) {
    case 'charset':
      return node.set
    case 'anchor':
    case 'lookaround':
      return EMPTY_CHAR_SET
    case 'backref':
      return ALL_CHAR_SET
    case 'group':
      return firstCharSet(node.body)
    case 'quantified':
      return node.max === 0 ? EMPTY_CHAR_SET : firstCharSet(node.body)
    case 'alternation': {
      let acc = EMPTY_CHAR_SET
      for (const branch of node.branches) {
        acc = charSetUnion(acc, firstCharSet(branch))
      }
      return acc
    }
    case 'sequence': {
      let acc = EMPTY_CHAR_SET
      for (const item of node.items) {
        acc = charSetUnion(acc, firstCharSet(item))
        if (!canMatchEmpty(item)) break
      }
      return acc
    }
  }
}

function powCapped(base: number, exp: number, cap: number): number {
  if (base <= 1 || exp <= 0) return 1
  let result = 1
  for (let i = 0; i < exp; i += 1) {
    result *= base
    if (result >= cap) return cap
  }
  return result
}

function parseRegexAlternation(
  pattern: string,
  state: RegexParseState,
  caseSensitive: boolean
): RegexAstNode {
  const branches: RegexAstNode[] = [parseRegexSequence(pattern, state, caseSensitive)]
  while (
    !state.tooDeep &&
    !state.syntaxError &&
    state.pos < pattern.length &&
    pattern[state.pos] === '|'
  ) {
    state.pos += 1
    branches.push(parseRegexSequence(pattern, state, caseSensitive))
  }
  return branches.length === 1
    ? (branches[0] ?? { kind: 'sequence', items: [] })
    : { kind: 'alternation', branches }
}

function parseRegexSequence(
  pattern: string,
  state: RegexParseState,
  caseSensitive: boolean
): RegexAstNode {
  const items: RegexAstNode[] = []
  while (!state.tooDeep && !state.syntaxError && state.pos < pattern.length) {
    const ch = pattern[state.pos]
    if (ch === ')' || ch === '|') break
    let atom = parseRegexAtom(pattern, state, caseSensitive)
    if (state.tooDeep || state.syntaxError) break
    const quant = parseQuantifierAt(pattern, state.pos)
    if (quant) {
      state.pos = quant.end
      atom = { kind: 'quantified', body: atom, min: quant.min, max: quant.max }
    }
    items.push(atom)
  }
  return items.length === 1
    ? (items[0] ?? { kind: 'sequence', items: [] })
    : { kind: 'sequence', items }
}

function parseRegexAtom(
  pattern: string,
  state: RegexParseState,
  caseSensitive: boolean
): RegexAstNode {
  const ch = pattern[state.pos] ?? ''
  if (ch === '(') {
    if (state.depth >= MAX_REGEX_PARSE_DEPTH) {
      state.tooDeep = true
      return { kind: 'anchor' }
    }
    state.pos += 1
    state.depth += 1
    let isLookaround = false
    let innerCaseSensitive = caseSensitive
    if (pattern[state.pos] === '?') {
      const next = pattern[state.pos + 1]
      if (next === ':') {
        state.pos += 2
      } else if (next === '=' || next === '!') {
        isLookaround = true
        state.pos += 2
      } else if (next === '<') {
        const afterLt = pattern[state.pos + 2]
        if (afterLt === '=' || afterLt === '!') {
          isLookaround = true
          state.pos += 3
        } else {
          const closeName = pattern.indexOf('>', state.pos + 2)
          if (closeName < 0) {
            state.syntaxError = true
            state.depth -= 1
            return { kind: 'anchor' }
          }
          state.pos = closeName + 1
        }
      } else {
        // Inline modifier group e.g. (?i:...) or (?-i:...)
        const modMatch = pattern.slice(state.pos + 1).match(/^([ims]*)(?:-([ims]*))?:/)
        if (modMatch) {
          const enabled = modMatch[1] ?? ''
          const disabledFlags = modMatch[2] ?? ''
          if (enabled.includes('i')) innerCaseSensitive = false
          if (disabledFlags.includes('i')) innerCaseSensitive = true
          state.pos += 1 + modMatch[0].length
        }
      }
    }
    const body = parseRegexAlternation(pattern, state, innerCaseSensitive)
    state.depth -= 1
    if (state.tooDeep || state.syntaxError) return body
    if (pattern[state.pos] !== ')') {
      state.syntaxError = true
      return body
    }
    state.pos += 1
    return isLookaround ? { kind: 'lookaround', body } : { kind: 'group', body }
  }

  if (ch === '[') {
    return { kind: 'charset', set: parseCharClass(pattern, state, caseSensitive) }
  }
  if (ch === '\\') {
    return parseEscapeNode(pattern, state, caseSensitive)
  }
  if (ch === '.') {
    state.pos += 1
    return { kind: 'charset', set: DOT_CHAR_SET }
  }
  if (ch === '^' || ch === '$') {
    state.pos += 1
    return { kind: 'anchor' }
  }
  state.pos += 1
  return { kind: 'charset', set: charSetFromCode(ch.charCodeAt(0), caseSensitive) }
}

function parseEscapeNode(
  pattern: string,
  state: RegexParseState,
  caseSensitive: boolean
): RegexAstNode {
  state.pos += 1
  if (state.pos >= pattern.length) {
    state.syntaxError = true
    return { kind: 'anchor' }
  }
  const ch = pattern[state.pos] ?? ''
  if (ch === 'b' || ch === 'B') {
    state.pos += 1
    return { kind: 'anchor' }
  }
  if (ch >= '1' && ch <= '9') {
    state.pos += 1
    return { kind: 'backref' }
  }
  if (ch === 'k' && pattern[state.pos + 1] === '<') {
    const close = pattern.indexOf('>', state.pos + 2)
    if (close >= 0) {
      state.pos = close + 1
      return { kind: 'backref' }
    }
  }
  const parsed = parseEscapeCharSet(pattern, state, caseSensitive, false)
  return { kind: 'charset', set: parsed.set }
}

function parseCharClass(
  pattern: string,
  state: RegexParseState,
  caseSensitive: boolean
): AsciiCharSet {
  state.pos += 1 // consume '['
  let negated = false
  if (pattern[state.pos] === '^') {
    negated = true
    state.pos += 1
  }
  let acc = EMPTY_CHAR_SET
  while (state.pos < pattern.length && pattern[state.pos] !== ']') {
    const startAtom = parseCharClassAtom(pattern, state, caseSensitive)
    if (state.syntaxError) return EMPTY_CHAR_SET
    if (
      startAtom.singleCode !== undefined &&
      pattern[state.pos] === '-' &&
      state.pos + 1 < pattern.length &&
      pattern[state.pos + 1] !== ']'
    ) {
      state.pos += 1 // consume '-'
      const endAtom = parseCharClassAtom(pattern, state, caseSensitive)
      if (state.syntaxError) return EMPTY_CHAR_SET
      if (endAtom.singleCode !== undefined && startAtom.singleCode <= endAtom.singleCode) {
        acc = charSetUnion(
          acc,
          charSetRange(startAtom.singleCode, endAtom.singleCode, caseSensitive)
        )
      } else {
        acc = charSetUnion(
          acc,
          charSetUnion(startAtom.set, charSetUnion(charSetFromCode(45, caseSensitive), endAtom.set))
        )
      }
    } else {
      acc = charSetUnion(acc, startAtom.set)
    }
  }
  if (pattern[state.pos] !== ']') {
    state.syntaxError = true
    return EMPTY_CHAR_SET
  }
  state.pos += 1 // consume ']'
  return negated ? charSetInvert(acc) : acc
}

function parseCharClassAtom(
  pattern: string,
  state: RegexParseState,
  caseSensitive: boolean
): { readonly set: AsciiCharSet; readonly singleCode?: number } {
  const ch = pattern[state.pos] ?? ''
  if (ch === '\\') {
    state.pos += 1
    if (state.pos >= pattern.length) {
      state.syntaxError = true
      return { set: EMPTY_CHAR_SET }
    }
    return parseEscapeCharSet(pattern, state, caseSensitive, true)
  }
  state.pos += 1
  const code = ch.charCodeAt(0)
  return { set: charSetFromCode(code, caseSensitive), singleCode: code }
}

function parseEscapeCharSet(
  pattern: string,
  state: RegexParseState,
  caseSensitive: boolean,
  inCharClass: boolean
): { readonly set: AsciiCharSet; readonly singleCode?: number } {
  const ch = pattern[state.pos] ?? ''
  state.pos += 1
  switch (ch) {
    case 'd':
      return { set: DIGIT_CHAR_SET }
    case 'D':
      return { set: charSetInvert(DIGIT_CHAR_SET) }
    case 'w':
      return { set: WORD_CHAR_SET }
    case 'W':
      return { set: charSetInvert(WORD_CHAR_SET) }
    case 's':
      return { set: SPACE_CHAR_SET }
    case 'S':
      return { set: charSetInvert(SPACE_CHAR_SET) }
    case 'n':
      return { set: charSetFromCode(10, caseSensitive), singleCode: 10 }
    case 'r':
      return { set: charSetFromCode(13, caseSensitive), singleCode: 13 }
    case 't':
      return { set: charSetFromCode(9, caseSensitive), singleCode: 9 }
    case 'f':
      return { set: charSetFromCode(12, caseSensitive), singleCode: 12 }
    case 'v':
      return { set: charSetFromCode(11, caseSensitive), singleCode: 11 }
    case '0':
      return { set: charSetFromCode(0, caseSensitive), singleCode: 0 }
    case 'b':
      return inCharClass
        ? { set: charSetFromCode(8, caseSensitive), singleCode: 8 }
        : { set: EMPTY_CHAR_SET }
    case 'x': {
      const hex = pattern.slice(state.pos, state.pos + 2)
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        state.pos += 2
        const code = Number.parseInt(hex, 16)
        return { set: charSetFromCode(code, caseSensitive), singleCode: code }
      }
      const code = ch.charCodeAt(0)
      return { set: charSetFromCode(code, caseSensitive), singleCode: code }
    }
    case 'u': {
      if (pattern[state.pos] === '{') {
        const close = pattern.indexOf('}', state.pos + 1)
        const hex = close > state.pos + 1 ? pattern.slice(state.pos + 1, close) : ''
        if (/^[0-9a-fA-F]+$/.test(hex)) {
          state.pos = close + 1
          const code = Number.parseInt(hex, 16)
          return { set: charSetFromCode(code, caseSensitive), singleCode: code }
        }
      }
      const hex = pattern.slice(state.pos, state.pos + 4)
      if (/^[0-9a-fA-F]{4}$/.test(hex)) {
        state.pos += 4
        const code = Number.parseInt(hex, 16)
        return { set: charSetFromCode(code, caseSensitive), singleCode: code }
      }
      const code = ch.charCodeAt(0)
      return { set: charSetFromCode(code, caseSensitive), singleCode: code }
    }
    case 'p':
    case 'P': {
      if (pattern[state.pos] === '{') {
        const close = pattern.indexOf('}', state.pos + 1)
        if (close > state.pos + 1) {
          state.pos = close + 1
          return { set: ALL_CHAR_SET }
        }
      }
      const code = ch.charCodeAt(0)
      return { set: charSetFromCode(code, caseSensitive), singleCode: code }
    }
    default: {
      const code = ch.charCodeAt(0)
      return { set: charSetFromCode(code, caseSensitive), singleCode: code }
    }
  }
}

function parseQuantifierAt(
  pattern: string,
  index: number
): { readonly min: number; readonly max: number; readonly end: number } | null {
  const ch = pattern[index]
  if (ch === '*') {
    return {
      min: 0,
      max: Number.POSITIVE_INFINITY,
      end: pattern[index + 1] === '?' ? index + 2 : index + 1
    }
  }
  if (ch === '+') {
    return {
      min: 1,
      max: Number.POSITIVE_INFINITY,
      end: pattern[index + 1] === '?' ? index + 2 : index + 1
    }
  }
  if (ch === '?') {
    return { min: 0, max: 1, end: pattern[index + 1] === '?' ? index + 2 : index + 1 }
  }
  if (ch !== '{') return null
  let pos = index + 1
  let minStr = ''
  while (pos < pattern.length) {
    const digit = pattern[pos]
    if (digit === undefined || digit < '0' || digit > '9') break
    minStr += digit
    pos += 1
  }
  if (minStr.length === 0) return null
  const min = Number(minStr)
  let max: number
  if (pattern[pos] === '}') {
    max = min
    pos += 1
  } else if (pattern[pos] === ',') {
    pos += 1
    let maxStr = ''
    while (pos < pattern.length) {
      const digit = pattern[pos]
      if (digit === undefined || digit < '0' || digit > '9') break
      maxStr += digit
      pos += 1
    }
    if (pattern[pos] !== '}') return null
    max = maxStr.length === 0 ? Number.POSITIVE_INFINITY : Number(maxStr)
    pos += 1
  } else {
    return null
  }
  return { min, max, end: pattern[pos] === '?' ? pos + 1 : pos }
}

function addCodeToWords(words: [number, number, number, number], code: number): boolean {
  if (code < 0 || code >= 128) return true
  const bucket = code >>> 5
  const mask = (1 << (code & 31)) >>> 0
  if (bucket === 0) words[0] = (words[0] | mask) >>> 0
  else if (bucket === 1) words[1] = (words[1] | mask) >>> 0
  else if (bucket === 2) words[2] = (words[2] | mask) >>> 0
  else words[3] = (words[3] | mask) >>> 0
  return false
}

function charSetFromCode(code: number, caseSensitive: boolean): AsciiCharSet {
  const words: [number, number, number, number] = [0, 0, 0, 0]
  let nonAscii = addCodeToWords(words, code)
  if (!caseSensitive) {
    if (code >= 65 && code <= 90) {
      nonAscii = addCodeToWords(words, code + 32) || nonAscii
    } else if (code >= 97 && code <= 122) {
      nonAscii = addCodeToWords(words, code - 32) || nonAscii
    }
  }
  return { w0: words[0], w1: words[1], w2: words[2], w3: words[3], nonAscii }
}

function charSetRange(from: number, to: number, caseSensitive: boolean): AsciiCharSet {
  const words: [number, number, number, number] = [0, 0, 0, 0]
  const nonAscii = to >= 128
  const upper = Math.min(to, 127)
  for (let code = Math.max(0, from); code <= upper; code += 1) {
    addCodeToWords(words, code)
    if (!caseSensitive) {
      if (code >= 65 && code <= 90) addCodeToWords(words, code + 32)
      else if (code >= 97 && code <= 122) addCodeToWords(words, code - 32)
    }
  }
  return { w0: words[0], w1: words[1], w2: words[2], w3: words[3], nonAscii }
}

function charSetUnion(a: AsciiCharSet, b: AsciiCharSet): AsciiCharSet {
  return {
    w0: (a.w0 | b.w0) >>> 0,
    w1: (a.w1 | b.w1) >>> 0,
    w2: (a.w2 | b.w2) >>> 0,
    w3: (a.w3 | b.w3) >>> 0,
    nonAscii: a.nonAscii || b.nonAscii
  }
}

function charSetInvert(a: AsciiCharSet): AsciiCharSet {
  return {
    w0: ~a.w0 >>> 0,
    w1: ~a.w1 >>> 0,
    w2: ~a.w2 >>> 0,
    w3: ~a.w3 >>> 0,
    nonAscii: true
  }
}

function charSetsOverlap(a: AsciiCharSet, b: AsciiCharSet): boolean {
  return (
    ((a.w0 & b.w0) | (a.w1 & b.w1) | (a.w2 & b.w2) | (a.w3 & b.w3)) !== 0 ||
    (a.nonAscii && b.nonAscii)
  )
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
