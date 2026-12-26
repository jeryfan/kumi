// Pure DOM selector, breadcrumb path, style snapshot, hit-testing, and hierarchy traversal helpers for @jeryfan/kumi/element-picker.
import type {
  ElementBoundingBox,
  ElementComputedSummary,
  ElementPickItem,
  ExtractElementSnapshotOptions,
  FindPickableTargetOptions,
  WalkDomHierarchyOptions
} from './types.js'

const PICKER_IGNORE_SELECTOR = '[data-kumi-picker-ignore]'
const PICKER_OVERLAY_SELECTOR = '[data-kumi-picker-overlay]'
const MAX_SELECTOR_DEPTH = 6
const MAX_DOM_PATH_DEPTH = 12
const MAX_TEXT_PREVIEW_LENGTH = 120

const NON_VISUAL_TAGS = new Set([
  'html',
  'head',
  'script',
  'style',
  'meta',
  'link',
  'noscript',
  'template',
  'title',
  'base'
])

// Ephemeral React useId() patterns like `:r0:`, `«r1»` and generated CSS-in-JS hashes like `css-1a2b3c` / `sc-abcdef`.
const EPHEMERAL_ID_RE = /^(?::r[0-9a-z]+:|«r[0-9a-z]+»|react-aria-?\d+)$/i
const VALID_SIMPLE_CLASS_RE = /^[a-zA-Z_-][a-zA-Z0-9_-]*$/
const HASH_CLASS_RE = /^(?:(?:css|sc|emotion|styled)-[a-z0-9]{5,}|_[a-zA-Z0-9]+_[a-z0-9]{5,})$/i

let pickCounter = 0

/**
 * Formats a concise human-readable label for a DOM element (e.g. `button#save`, `section.card`, `main`).
 */
export function formatElementLabel(el: Element): string {
  const tag = el.tagName.toLowerCase()
  const cleanId = getStableId(el)
  if (cleanId) {
    return `${tag}#${cleanId}`
  }
  const meaningfulClasses = getMeaningfulClasses(el)
  const firstClass = meaningfulClasses[0]
  if (firstClass !== undefined) {
    return `${tag}.${firstClass}`
  }
  return tag
}

/**
 * Builds a concise, stable CSS selector preferring `#id`, `[data-testid]`, `[data-slot]`,
 * semantic tag + meaningful classes, and `:nth-of-type()` fallback.
 */
export function buildCssSelector(el: Element): string {
  const doc = el.ownerDocument

  // 1. Prefer a stable, unique #id directly.
  const directId = getStableId(el)
  if (directId) {
    const idSelector = `#${escapeCssIdentifier(directId)}`
    if (isUniqueSelector(doc, idSelector, el)) {
      return idSelector
    }
  }

  // 2. Prefer a unique [data-testid="..."].
  const directTestId = el.getAttribute('data-testid')?.trim()
  if (directTestId) {
    const testIdSelector = `[data-testid="${escapeCssAttributeValue(directTestId)}"]`
    if (isUniqueSelector(doc, testIdSelector, el)) {
      return testIdSelector
    }
  }

  // 3. Prefer a unique [data-slot="..."] when globally unique.
  const directSlot = el.getAttribute('data-slot')?.trim()
  if (directSlot) {
    const slotSelector = `[data-slot="${escapeCssAttributeValue(directSlot)}"]`
    if (isUniqueSelector(doc, slotSelector, el)) {
      return slotSelector
    }
  }

  // 4. Walk ancestors building concise segments until uniquely identifying `el`.
  const segments: string[] = []
  let current: Element | null = el
  let depth = 0

  while (current !== null && depth < MAX_SELECTOR_DEPTH) {
    const tag = current.tagName.toLowerCase()
    if (tag === 'html' || tag === 'body') {
      if (segments.length === 0) {
        segments.unshift(tag)
      }
      break
    }

    const stableId = getStableId(current)
    if (stableId) {
      const idSeg = `#${escapeCssIdentifier(stableId)}`
      segments.unshift(idSeg)
      const candidate = segments.join(' > ')
      if (isUniqueSelector(doc, candidate, el)) {
        return candidate
      }
      current = current.parentElement
      depth += 1
      continue
    }

    const testId = current.getAttribute('data-testid')?.trim()
    if (testId) {
      const testSeg = `[data-testid="${escapeCssAttributeValue(testId)}"]`
      segments.unshift(testSeg)
      const candidate = segments.join(' > ')
      if (isUniqueSelector(doc, candidate, el)) {
        return candidate
      }
      current = current.parentElement
      depth += 1
      continue
    }

    const segment = buildElementSegment(current)
    segments.unshift(segment)
    const candidate = segments.join(' > ')
    if (isUniqueSelector(doc, candidate, el)) {
      return candidate
    }

    current = current.parentElement
    depth += 1
  }

  return segments.join(' > ')
}

/**
 * Builds a compact top-down DOM breadcrumb path like `['main', 'section.card', 'button.primary']`.
 */
export function buildDomPath(el: Element, root?: Element | null): readonly string[] {
  const path: string[] = []
  const selfTag = el.tagName.toLowerCase()

  if (selfTag === 'html' || selfTag === 'body') {
    return [selfTag]
  }

  const rootIsBoundary =
    root !== undefined &&
    root !== null &&
    root.tagName.toLowerCase() !== 'body' &&
    root.tagName.toLowerCase() !== 'html' &&
    root.contains(el)

  let current: Element | null = el
  let depth = 0

  while (current !== null && depth < MAX_DOM_PATH_DEPTH) {
    const tag = current.tagName.toLowerCase()
    if (tag === 'html' || tag === 'body') {
      break
    }
    path.unshift(formatElementLabel(current))
    if (rootIsBoundary && current === root) {
      break
    }
    current = current.parentElement
    depth += 1
  }

  return path
}

/**
 * Safely reads a finite viewport bounding box for an element.
 */
export function getElementBoundingBox(el: Element): ElementBoundingBox {
  const rect = el.getBoundingClientRect()
  return {
    top: sanitizeFiniteNumber(rect.top),
    left: sanitizeFiniteNumber(rect.left),
    width: sanitizeFiniteNumber(rect.width),
    height: sanitizeFiniteNumber(rect.height)
  }
}

/**
 * Extracts a structured visual and semantic snapshot of a DOM element with safe fallbacks.
 */
export function extractElementSnapshot(
  el: Element,
  options?: ExtractElementSnapshotOptions
): ElementPickItem {
  const selector = buildCssSelector(el)
  const domPath = buildDomPath(el, options?.root)
  const tagName = el.tagName.toLowerCase()
  const rawId = el.id.trim()
  const classList = extractClassList(el)
  const textPreview = extractTextPreview(el)
  const role = el.getAttribute('role')?.trim() || undefined
  const ariaLabel = el.getAttribute('aria-label')?.trim() || undefined
  const componentHint = extractComponentHint(el, ariaLabel)
  const rect = getElementBoundingBox(el)
  const computedStyles = extractComputedSummary(el)

  pickCounter += 1
  const id = options?.id ?? `kumi-pick-${pickCounter}-${tagName}`
  const trimmedNote = options?.note?.trim()

  return {
    id,
    selector,
    domPath,
    tagName,
    ...(rawId ? { idAttr: rawId } : {}),
    classList,
    textPreview,
    ...(role ? { role } : {}),
    ...(ariaLabel ? { ariaLabel } : {}),
    ...(componentHint ? { componentHint } : {}),
    rect,
    computedStyles,
    ...(trimmedNote ? { note: trimmedNote } : {}),
    element: el
  }
}

/**
 * Checks whether an element sits inside an explicit exclusion barrier (`[data-kumi-picker-ignore]` or `ignoreSelector`).
 */
export function isHardIgnoredElement(el: Element, ignoreSelector?: string): boolean {
  if (el.closest(PICKER_IGNORE_SELECTOR) !== null) {
    return true
  }
  if (ignoreSelector && ignoreSelector.trim().length > 0) {
    try {
      if (el.matches(ignoreSelector) || el.closest(ignoreSelector) !== null) {
        return true
      }
    } catch {
      // Why: Host may pass a malformed CSS selector string; ignore invalid syntax rather than crashing pointer tracking.
      return false
    }
  }
  return false
}

/**
 * Checks whether a single candidate element satisfies scope, visibility, exclusion, and filter constraints.
 */
export function isPickableElement(el: Element, options?: FindPickableTargetOptions): boolean {
  const tag = el.tagName.toLowerCase()
  if (NON_VISUAL_TAGS.has(tag)) {
    return false
  }

  const root = options?.root ?? null
  if (tag === 'body' && (root === null || root.tagName.toLowerCase() === 'body')) {
    return false
  }

  if (root !== null && !root.contains(el)) {
    return false
  }

  if (isHardIgnoredElement(el, options?.ignoreSelector)) {
    return false
  }

  if (options?.filter && !options.filter(el)) {
    return false
  }

  return true
}

/**
 * Resolves the nearest pickable element starting at `start` and walking up ancestors when `filter` excludes inner nodes.
 * Hard-ignored subtrees (`[data-kumi-picker-ignore]` / `ignoreSelector`) immediately return `null` without leaking to ancestors.
 */
export function resolvePickableElement(
  start: Element | null,
  options?: FindPickableTargetOptions
): Element | null {
  if (start === null) {
    return null
  }

  if (isHardIgnoredElement(start, options?.ignoreSelector)) {
    return null
  }

  const root = options?.root ?? null
  if (root !== null && !root.contains(start)) {
    return null
  }

  let current: Element | null = start
  while (current !== null) {
    if (isHardIgnoredElement(current, options?.ignoreSelector)) {
      return null
    }
    if (root !== null && !root.contains(current)) {
      return null
    }
    if (isPickableElement(current, options)) {
      return current
    }
    if (root !== null && current === root) {
      return null
    }
    current = current.parentElement
  }

  return null
}

/**
 * Locates the topmost pickable DOM element at viewport coordinates `(x, y)`.
 */
export function findPickableTarget(
  x: number,
  y: number,
  options?: FindPickableTargetOptions
): Element | null {
  const doc = options?.doc ?? (typeof document !== 'undefined' ? document : null)
  if (doc === null) {
    return null
  }

  if (typeof doc.elementsFromPoint === 'function') {
    const stack = doc.elementsFromPoint(x, y)
    let checkedTopmost = false

    for (const candidate of stack) {
      // Skip passive overlay containers themselves, but stop if pointer hits interactive ignored controls or ignored zones.
      if (candidate.matches(PICKER_OVERLAY_SELECTOR)) {
        continue
      }
      if (!checkedTopmost) {
        checkedTopmost = true
        if (isHardIgnoredElement(candidate, options?.ignoreSelector)) {
          return null
        }
      }
      if (isPickableElement(candidate, options)) {
        return candidate
      }
    }
    return null
  }

  if (typeof doc.elementFromPoint === 'function') {
    const hit = doc.elementFromPoint(x, y)
    return resolvePickableElement(hit, options)
  }

  return null
}

/**
 * Traverses up to the nearest pickable parent or down to the preferred / first pickable child within `root`.
 */
export function walkDomHierarchy(
  current: Element,
  direction: 'parent' | 'child',
  root: Element | null = null,
  filter?: (el: Element) => boolean,
  options?: WalkDomHierarchyOptions
): Element | null {
  const checkOptions: FindPickableTargetOptions = {
    root,
    filter,
    ignoreSelector: options?.ignoreSelector
  }

  if (direction === 'parent') {
    if (root !== null && current === root) {
      return null
    }
    let candidate = current.parentElement
    while (candidate !== null) {
      if (isHardIgnoredElement(candidate, options?.ignoreSelector)) {
        return null
      }
      if (root !== null && !root.contains(candidate)) {
        return null
      }
      if (isPickableElement(candidate, checkOptions)) {
        return candidate
      }
      if (root !== null && candidate === root) {
        return null
      }
      candidate = candidate.parentElement
    }
    return null
  }

  // direction === 'child'
  const preferred = options?.preferredChild ?? null
  if (
    preferred !== null &&
    preferred !== current &&
    preferred.isConnected &&
    current.contains(preferred) &&
    isPickableElement(preferred, checkOptions)
  ) {
    return preferred
  }

  // Breadth-first search over descendants so direct children are preferred over deeper nodes.
  const queue: Element[] = Array.from(current.children)
  while (queue.length > 0) {
    const next = queue.shift()
    if (next === undefined) {
      break
    }
    if (isHardIgnoredElement(next, options?.ignoreSelector)) {
      continue
    }
    if (isPickableElement(next, checkOptions)) {
      return next
    }
    if (!NON_VISUAL_TAGS.has(next.tagName.toLowerCase())) {
      for (const child of Array.from(next.children)) {
        queue.push(child)
      }
    }
  }

  return null
}

/**
 * Matches a keyboard event against a human-readable shortcut specification such as `Alt+Shift+C` or `Mod+Shift+E`.
 */
export function matchesShortcut(event: KeyboardEvent, shortcut: string): boolean {
  const tokens = shortcut
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0)

  if (tokens.length === 0) {
    return false
  }

  let needMod = false
  let needCtrl = false
  let needMeta = false
  let needAlt = false
  let needShift = false
  let targetKey: string | null = null

  for (const token of tokens) {
    if (token === 'mod') {
      needMod = true
    } else if (token === 'ctrl' || token === 'control') {
      needCtrl = true
    } else if (token === 'meta' || token === 'cmd' || token === 'command') {
      needMeta = true
    } else if (token === 'alt' || token === 'option') {
      needAlt = true
    } else if (token === 'shift') {
      needShift = true
    } else {
      targetKey = token
    }
  }

  if (targetKey === null) {
    return false
  }

  if (needMod) {
    if (!event.metaKey && !event.ctrlKey) {
      return false
    }
  } else {
    if (event.ctrlKey !== needCtrl) return false
    if (event.metaKey !== needMeta) return false
  }

  if (event.altKey !== needAlt) return false
  if (event.shiftKey !== needShift) return false

  const eventKey = event.key.toLowerCase()
  if (eventKey === targetKey) {
    return true
  }

  // Match physical key code for letters/digits (e.g. macOS Option+Shift+C produces `Ç`, code `KeyC`).
  if (targetKey.length === 1 && event.code) {
    const code = event.code.toLowerCase()
    if (code === `key${targetKey}` || code === `digit${targetKey}`) {
      return true
    }
  }

  return false
}

/**
 * Checks whether an event target is an editable form control or contenteditable host.
 */
export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false
  }
  const tag = target.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true
  }
  if (target instanceof HTMLElement && target.isContentEditable) {
    return true
  }
  return target.closest('[contenteditable="true"], [contenteditable=""]') !== null
}

/**
 * Extracts an Element from an EventTarget (handles Text nodes by returning their parentElement).
 */
export function getElementFromEventTarget(target: EventTarget | null): Element | null {
  if (target instanceof Element) {
    return target
  }
  if (target instanceof Node) {
    return target.parentElement
  }
  return null
}

function getStableId(el: Element): string | null {
  const raw = el.id.trim()
  if (raw.length === 0 || EPHEMERAL_ID_RE.test(raw)) {
    return null
  }
  return raw
}

function extractClassList(el: Element): readonly string[] {
  if (!el.classList || el.classList.length === 0) {
    return []
  }
  const result: string[] = []
  for (const token of Array.from(el.classList)) {
    const trimmed = token.trim()
    if (trimmed.length > 0) {
      result.push(trimmed)
    }
  }
  return result
}

function getMeaningfulClasses(el: Element): readonly string[] {
  const all = extractClassList(el)
  const result: string[] = []
  for (const cls of all) {
    if (!VALID_SIMPLE_CLASS_RE.test(cls)) {
      continue
    }
    if (HASH_CLASS_RE.test(cls)) {
      continue
    }
    result.push(cls)
  }
  return result
}

function buildElementSegment(el: Element): string {
  const tag = el.tagName.toLowerCase()
  const slot = el.getAttribute('data-slot')?.trim()

  let base = tag
  if (slot) {
    base = `${tag}[data-slot="${escapeCssAttributeValue(slot)}"]`
  } else {
    const classes = getMeaningfulClasses(el).slice(0, 2)
    if (classes.length > 0) {
      base = `${tag}${classes.map((cls) => `.${escapeCssIdentifier(cls)}`).join('')}`
    }
  }

  const parent = el.parentElement
  if (parent === null) {
    return base
  }

  // Add :nth-of-type(N) whenever sibling elements could collide with this segment.
  const sameTagSiblings = Array.from(parent.children).filter(
    (sibling) => sibling.tagName === el.tagName
  )
  if (sameTagSiblings.length <= 1) {
    return base
  }

  const matchingSiblings = sameTagSiblings.filter((sibling) => {
    try {
      return sibling.matches(base)
    } catch {
      // Why: Exotic attribute values or malformed selectors should fall back cleanly to :nth-of-type disambiguation.
      return true
    }
  })

  if (matchingSiblings.length > 1) {
    const indexOfType = sameTagSiblings.indexOf(el) + 1
    if (indexOfType > 0) {
      return `${base}:nth-of-type(${indexOfType})`
    }
  }

  return base
}

function isUniqueSelector(doc: Document | null, selector: string, target: Element): boolean {
  if (doc === null || selector.length === 0) {
    return false
  }
  try {
    const matches = doc.querySelectorAll(selector)
    return matches.length === 1 && matches[0] === target
  } catch {
    // Why: Guard against any edge-case selector syntax unsupported by older DOM engines.
    return false
  }
}

function extractTextPreview(el: Element): string {
  const raw = el.textContent ?? ''
  const collapsed = raw.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= MAX_TEXT_PREVIEW_LENGTH) {
    return collapsed
  }
  return `${collapsed.slice(0, MAX_TEXT_PREVIEW_LENGTH - 1).trimEnd()}…`
}

function extractComponentHint(el: Element, ariaLabel?: string): string | undefined {
  const kumiComp = el.getAttribute('data-kumi-component')?.trim()
  if (kumiComp) return kumiComp
  const genericComp = el.getAttribute('data-component')?.trim()
  if (genericComp) return genericComp
  const slot = el.getAttribute('data-slot')?.trim()
  if (slot) return slot
  if (ariaLabel) return ariaLabel
  return undefined
}

function extractComputedSummary(el: Element): ElementComputedSummary {
  const win = el.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null)
  if (win === null || typeof win.getComputedStyle !== 'function') {
    return {
      display: '',
      position: '',
      color: '',
      backgroundColor: '',
      fontSize: '',
      fontFamily: '',
      padding: '',
      borderRadius: ''
    }
  }
  try {
    const style = win.getComputedStyle(el)
    return {
      display: style.display || '',
      position: style.position || '',
      color: style.color || '',
      backgroundColor: style.backgroundColor || '',
      fontSize: style.fontSize || '',
      fontFamily: style.fontFamily || '',
      padding: style.padding || '',
      borderRadius: style.borderRadius || ''
    }
  } catch {
    // Why: Detached or foreign-document nodes can throw in getComputedStyle; degrade to empty summary fields cleanly.
    return {
      display: '',
      position: '',
      color: '',
      backgroundColor: '',
      fontSize: '',
      fontFamily: '',
      padding: '',
      borderRadius: ''
    }
  }
}

function sanitizeFiniteNumber(value: number): number {
  return Number.isFinite(value) ? value : 0
}

function escapeCssIdentifier(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value)
  }
  // Pure CSSOM CSS.escape fallback for environments like jsdom where global CSS.escape is absent.
  let result = ''
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    const ch = value.charAt(i)
    if (code === 0x0000) {
      result += '\uFFFD'
    } else if (
      (code >= 0x0001 && code <= 0x001f) ||
      code === 0x007f ||
      (i === 0 && code >= 0x0030 && code <= 0x0039) ||
      (i === 1 && code >= 0x0030 && code <= 0x0039 && value.charCodeAt(0) === 0x002d)
    ) {
      result += `\\${code.toString(16)} `
    } else if (i === 0 && value.length === 1 && code === 0x002d) {
      result += `\\${ch}`
    } else if (
      code >= 0x0080 ||
      code === 0x002d ||
      code === 0x005f ||
      (code >= 0x0030 && code <= 0x0039) ||
      (code >= 0x0041 && code <= 0x005a) ||
      (code >= 0x0061 && code <= 0x007a)
    ) {
      result += ch
    } else {
      result += `\\${ch}`
    }
  }
  return result
}

function escapeCssAttributeValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}
