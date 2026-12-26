// Internal DOM/Shadow DOM/iframe hit-testing, selector synthesis, hierarchy walking, and normalized geometry helpers for @jeryfan/kumi/annotator (package-private).
import { clamp } from '../../utils/index.js'
import type {
  AnnotatorComputedSummary,
  AnnotatorItem,
  AnnotatorNormalizedRect,
  AnnotatorRect,
  AnnotatorRegion
} from './types.js'

const ANNOTATOR_IGNORE_SELECTOR = '[data-kumi-annotator-ignore]'
const ANNOTATOR_OVERLAY_SELECTOR = '[data-kumi-annotator-overlay]'
const MAX_SELECTOR_DEPTH = 6
const MAX_DOM_PATH_DEPTH = 12
const MAX_BOUNDARY_DEPTH = 16
const MAX_TEXT_PREVIEW_LENGTH = 120
const NORMALIZED_PRECISION = 1e6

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

// Tracks same-origin iframe contentDocument -> host <iframe> element so coordinate translation works even when defaultView.frameElement is absent.
const iframeDocHostMap = new WeakMap<Document, Element>()

let itemCounter = 0

export interface FindPickableTargetOptions {
  readonly root?: Element | null
  readonly filter?: (el: Element) => boolean
  readonly ignoreSelector?: string
  readonly doc?: Document
  readonly pierceShadowDom?: boolean
}

export interface WalkDomHierarchyOptions {
  readonly ignoreSelector?: string
  readonly preferredChild?: Element | null
  readonly pierceShadowDom?: boolean
}

export interface ExtractElementSnapshotOptions {
  readonly root?: Element | null
  readonly referenceBounds?: AnnotatorRect | null
  readonly note?: string
  readonly id?: string
}

type PierceHitResult =
  | { readonly kind: 'found'; readonly element: Element }
  | { readonly kind: 'ignored' }
  | { readonly kind: 'miss' }

export function nextAnnotatorId(prefix: string): string {
  itemCounter += 1
  return `kumi-an-${prefix}-${itemCounter}`
}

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

export function buildCssSelector(el: Element): string {
  const rootNode = typeof el.getRootNode === 'function' ? el.getRootNode() : null
  if (isShadowRootLike(rootNode)) {
    const hostSelector = buildCssSelector(rootNode.host)
    const localSelector = buildLocalCssSelector(el, rootNode)
    return `${hostSelector} >>> ${localSelector}`
  }

  const frameEl = getOwningFrameElement(el)
  if (frameEl !== null) {
    const frameSelector = buildCssSelector(frameEl)
    const localSelector = buildLocalCssSelector(el, el.ownerDocument)
    return `${frameSelector} >>> ${localSelector}`
  }

  return buildLocalCssSelector(el, el.ownerDocument)
}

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
    isElementWithinRoot(root, el)

  let current: Element | null = el
  let depth = 0

  while (current !== null && depth < MAX_DOM_PATH_DEPTH) {
    const tag = current.tagName.toLowerCase()
    if (tag === 'html' || tag === 'body') {
      const boundaryHost = getHostBoundaryParent(current)
      if (boundaryHost === null) {
        break
      }
      current = boundaryHost
      continue
    }
    path.unshift(formatElementLabel(current))
    if (rootIsBoundary && current === root) {
      break
    }
    current = current.parentElement ?? getHostBoundaryParent(current)
    depth += 1
  }

  return path
}

export function getElementBoundingBox(el: Element): AnnotatorRect {
  const rect = el.getBoundingClientRect()
  let top = sanitizeFiniteNumber(rect.top)
  let left = sanitizeFiniteNumber(rect.left)
  const width = sanitizeFiniteNumber(rect.width)
  const height = sanitizeFiniteNumber(rect.height)

  const topDoc = typeof document !== 'undefined' ? document : null
  if (topDoc !== null && el.ownerDocument !== topDoc) {
    let frameEl = getOwningFrameElement(el)
    let depth = 0
    while (frameEl !== null && depth < MAX_BOUNDARY_DEPTH) {
      const frameRect = frameEl.getBoundingClientRect()
      top += sanitizeFiniteNumber(frameRect.top) + sanitizeFiniteNumber(frameEl.clientTop)
      left += sanitizeFiniteNumber(frameRect.left) + sanitizeFiniteNumber(frameEl.clientLeft)
      if (frameEl.ownerDocument === topDoc) {
        break
      }
      frameEl = getOwningFrameElement(frameEl)
      depth += 1
    }
  }

  return { top, left, width, height }
}

export function computeNormalizedRect(
  rect: AnnotatorRect,
  bounds: AnnotatorRect | null | undefined
): AnnotatorNormalizedRect | undefined {
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
    return undefined
  }
  const x = clamp((rect.left - bounds.left) / bounds.width, 0, 1)
  const y = clamp((rect.top - bounds.top) / bounds.height, 0, 1)
  const width = clamp(rect.width / bounds.width, 0, Math.max(0, 1 - x))
  const height = clamp(rect.height / bounds.height, 0, Math.max(0, 1 - y))
  return {
    x: roundNormalized(x),
    y: roundNormalized(y),
    width: roundNormalized(width),
    height: roundNormalized(height)
  }
}

export function projectNormalizedRect(
  normalizedRect: AnnotatorNormalizedRect,
  bounds: AnnotatorRect
): AnnotatorRect {
  return {
    left: bounds.left + normalizedRect.x * bounds.width,
    top: bounds.top + normalizedRect.y * bounds.height,
    width: normalizedRect.width * bounds.width,
    height: normalizedRect.height * bounds.height
  }
}

export function resolveRegionRect(
  region: AnnotatorRegion,
  referenceBounds: AnnotatorRect | null
): AnnotatorRect | null {
  if (
    region.normalizedRect !== undefined &&
    referenceBounds !== null &&
    referenceBounds.width > 0 &&
    referenceBounds.height > 0
  ) {
    return projectNormalizedRect(region.normalizedRect, referenceBounds)
  }
  if (region.rect !== undefined) {
    return region.rect
  }
  return null
}

export function matchDeclarativeRegion(
  x: number,
  y: number,
  regions: readonly AnnotatorRegion[] | undefined,
  referenceBounds: AnnotatorRect | null
): AnnotatorItem | null {
  if (!regions || regions.length === 0) {
    return null
  }

  let bestRegion: AnnotatorRegion | null = null
  let bestRect: AnnotatorRect | null = null
  let bestArea = Number.POSITIVE_INFINITY

  for (const region of regions) {
    const rect = resolveRegionRect(region, referenceBounds)
    if (rect === null) {
      continue
    }
    if (!isPointWithinRect(x, y, rect)) {
      continue
    }
    const area = Math.max(0, rect.width) * Math.max(0, rect.height)
    // Prefer the tightest (smallest-area) nested region; break ties by later region order.
    if (area <= bestArea) {
      bestArea = area
      bestRegion = region
      bestRect = rect
    }
  }

  if (bestRegion === null || bestRect === null) {
    return null
  }

  const normalizedRect =
    bestRegion.normalizedRect ?? computeNormalizedRect(bestRect, referenceBounds)

  return {
    id: bestRegion.id,
    kind: 'element',
    rect: bestRect,
    ...(normalizedRect !== undefined ? { normalizedRect } : {}),
    label: bestRegion.label,
    selector: bestRegion.selector ?? bestRegion.id,
    ...(bestRegion.tagName ? { tagName: bestRegion.tagName } : {}),
    ...(bestRegion.textPreview ? { textPreview: bestRegion.textPreview } : {}),
    componentHint: bestRegion.componentHint ?? bestRegion.label,
    ...(bestRegion.metadata ? { metadata: bestRegion.metadata } : {})
  }
}

export function extractElementSnapshot(
  el: Element,
  options?: ExtractElementSnapshotOptions
): AnnotatorItem {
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
  const normalizedRect = computeNormalizedRect(rect, options?.referenceBounds)
  const computedStyles = extractComputedSummary(el)
  const label = formatElementLabel(el)

  const id = options?.id ?? nextAnnotatorId(tagName)
  const trimmedNote = options?.note?.trim()

  return {
    id,
    kind: 'element',
    rect,
    ...(normalizedRect !== undefined ? { normalizedRect } : {}),
    label,
    selector,
    domPath,
    tagName,
    ...(rawId ? { idAttr: rawId } : {}),
    classList,
    textPreview,
    ...(role ? { role } : {}),
    ...(ariaLabel ? { ariaLabel } : {}),
    ...(componentHint ? { componentHint } : {}),
    computedStyles,
    ...(trimmedNote ? { note: trimmedNote } : {}),
    element: el
  }
}

export function getIframeContentDocument(el: Element): Document | null {
  if (el.tagName.toLowerCase() !== 'iframe') {
    return null
  }
  try {
    if (typeof HTMLIFrameElement !== 'undefined' && el instanceof HTMLIFrameElement) {
      const doc = el.contentDocument
      if (doc !== null) {
        iframeDocHostMap.set(doc, el)
      }
      return doc
    }
    if ('contentDocument' in el) {
      const doc = el.contentDocument
      if (doc !== null && typeof doc === 'object' && 'nodeType' in doc && doc.nodeType === 9) {
        // Why: Cross-realm iframe elements do not match top window.HTMLIFrameElement; narrow after verifying Document nodeType (9).
        const narrowed = doc as Document
        iframeDocHostMap.set(narrowed, el)
        return narrowed
      }
    }
    return null
  } catch {
    // Why: Cross-origin iframes throw SecurityError when reading contentDocument.
    return null
  }
}

export function isElementWithinRoot(root: Element, target: Element): boolean {
  if (root === target || root.contains(target)) {
    return true
  }
  let current: Element | null = target
  let depth = 0
  while (current !== null && depth < MAX_BOUNDARY_DEPTH) {
    if (current === root || root.contains(current)) {
      return true
    }
    current = getHostBoundaryParent(current)
    depth += 1
  }
  return false
}

export function isHardIgnoredElement(el: Element, ignoreSelector?: string): boolean {
  let current: Element | null = el
  let depth = 0
  const trimmedSelector = ignoreSelector?.trim() ?? ''
  let selectorValid = trimmedSelector.length > 0

  while (current !== null && depth < MAX_BOUNDARY_DEPTH) {
    if (current.closest(ANNOTATOR_IGNORE_SELECTOR) !== null) {
      return true
    }
    if (selectorValid) {
      try {
        if (current.matches(trimmedSelector) || current.closest(trimmedSelector) !== null) {
          return true
        }
      } catch {
        // Why: Host may pass a malformed CSS selector string; disable custom selector matching and continue walking host boundaries so [data-kumi-annotator-ignore] is never bypassed.
        selectorValid = false
      }
    }
    current = getHostBoundaryParent(current)
    depth += 1
  }

  return false
}

export function isPickableElement(el: Element, options?: FindPickableTargetOptions): boolean {
  const tag = el.tagName.toLowerCase()
  if (NON_VISUAL_TAGS.has(tag)) {
    return false
  }

  const root = options?.root ?? null
  if (tag === 'body') {
    return false
  }

  if (root !== null && !isElementWithinRoot(root, el)) {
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
  if (root !== null && !isElementWithinRoot(root, start)) {
    return null
  }

  const shouldPierce = options?.pierceShadowDom !== false
  let current: Element | null = start
  while (current !== null) {
    if (isHardIgnoredElement(current, options?.ignoreSelector)) {
      return null
    }
    if (root !== null && !isElementWithinRoot(root, current)) {
      return null
    }
    if (isPickableElement(current, options)) {
      return current
    }
    if (root !== null && current === root) {
      return null
    }
    current = current.parentElement ?? (shouldPierce ? getHostBoundaryParent(current) : null)
  }

  return null
}

export function findPickableTarget(
  x: number,
  y: number,
  options?: FindPickableTargetOptions
): Element | null {
  const doc = options?.doc ?? (typeof document !== 'undefined' ? document : null)
  if (doc === null) {
    return null
  }

  const shouldPierce = options?.pierceShadowDom !== false

  if (typeof doc.elementsFromPoint === 'function') {
    const result = findPickableInRoot(doc, x, y, options, shouldPierce, 0, new Set())
    return result.kind === 'found' ? result.element : null
  }

  if (typeof doc.elementFromPoint === 'function') {
    const hit = doc.elementFromPoint(x, y)
    if (hit === null) {
      return null
    }
    if (shouldPierce) {
      const pierced = pierceCandidateElement(hit, x, y, options, shouldPierce, 0, new Set([hit]))
      if (pierced.kind === 'found') {
        return pierced.element
      }
      if (pierced.kind === 'ignored') {
        return null
      }
    }
    return resolvePickableElement(hit, options)
  }

  return null
}

export function walkDomHierarchy(
  current: Element,
  direction: 'parent' | 'child',
  root: Element | null = null,
  filter?: (el: Element) => boolean,
  options?: WalkDomHierarchyOptions
): Element | null {
  const shouldPierce = options?.pierceShadowDom !== false
  const checkOptions: FindPickableTargetOptions = {
    root,
    filter,
    ignoreSelector: options?.ignoreSelector,
    pierceShadowDom: shouldPierce
  }

  if (direction === 'parent') {
    if (root !== null && current === root) {
      return null
    }
    let candidate = current.parentElement ?? (shouldPierce ? getHostBoundaryParent(current) : null)
    while (candidate !== null) {
      if (isHardIgnoredElement(candidate, options?.ignoreSelector)) {
        return null
      }
      if (root !== null && !isElementWithinRoot(root, candidate)) {
        return null
      }
      if (isPickableElement(candidate, checkOptions)) {
        return candidate
      }
      if (root !== null && candidate === root) {
        return null
      }
      candidate =
        candidate.parentElement ?? (shouldPierce ? getHostBoundaryParent(candidate) : null)
    }
    return null
  }

  // direction === 'child'
  const preferred = options?.preferredChild ?? null
  if (
    preferred !== null &&
    preferred !== current &&
    preferred.isConnected &&
    isElementWithinRoot(current, preferred) &&
    isPickableElement(preferred, checkOptions)
  ) {
    return preferred
  }

  const queue: Element[] = collectDirectChildren(current, shouldPierce)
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
      for (const child of collectDirectChildren(next, shouldPierce)) {
        queue.push(child)
      }
    }
  }

  return null
}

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

  if (targetKey.length === 1 && event.code) {
    const code = event.code.toLowerCase()
    if (code === `key${targetKey}` || code === `digit${targetKey}`) {
      return true
    }
  }

  return false
}

export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!isElementLike(target)) {
    return false
  }
  const tag = target.tagName.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true
  }
  if ('isContentEditable' in target && target.isContentEditable === true) {
    return true
  }
  return target.closest('[contenteditable="true"], [contenteditable=""]') !== null
}

export function getElementFromEventTarget(target: EventTarget | null): Element | null {
  if (isElementLike(target)) {
    return target
  }
  if (
    target !== null &&
    typeof target === 'object' &&
    'parentElement' in target &&
    isElementLike(target.parentElement)
  ) {
    return target.parentElement
  }
  return null
}

export function isPointWithinRect(x: number, y: number, rect: AnnotatorRect): boolean {
  return (
    x >= rect.left && x <= rect.left + rect.width && y >= rect.top && y <= rect.top + rect.height
  )
}

function findPickableInRoot(
  rootSource: Document | ShadowRoot,
  x: number,
  y: number,
  options: FindPickableTargetOptions | undefined,
  shouldPierce: boolean,
  depth: number,
  visited: Set<Element>
): PierceHitResult {
  if (depth > MAX_BOUNDARY_DEPTH) {
    return { kind: 'miss' }
  }

  const stack = getElementsStackAtPoint(rootSource, x, y)
  const shadowHost = isShadowRootLike(rootSource) ? rootSource.host : null
  let checkedTopmost = false

  for (const candidate of stack) {
    if (visited.has(candidate)) {
      continue
    }
    if (shadowHost !== null && (candidate === shadowHost || candidate.contains(shadowHost))) {
      continue
    }
    if (candidate.matches(ANNOTATOR_OVERLAY_SELECTOR)) {
      continue
    }
    visited.add(candidate)

    if (!checkedTopmost) {
      checkedTopmost = true
      if (isHardIgnoredElement(candidate, options?.ignoreSelector)) {
        return { kind: 'ignored' }
      }
    }

    if (shouldPierce && !isHardIgnoredElement(candidate, options?.ignoreSelector)) {
      const pierced = pierceCandidateElement(candidate, x, y, options, shouldPierce, depth, visited)
      if (pierced.kind === 'found' || pierced.kind === 'ignored') {
        return pierced
      }
    }

    if (isPickableElement(candidate, options)) {
      return { kind: 'found', element: candidate }
    }
  }

  return { kind: 'miss' }
}

function pierceCandidateElement(
  candidate: Element,
  x: number,
  y: number,
  options: FindPickableTargetOptions | undefined,
  shouldPierce: boolean,
  depth: number,
  visited: Set<Element>
): PierceHitResult {
  if (depth >= MAX_BOUNDARY_DEPTH) {
    return { kind: 'miss' }
  }

  const shadowRoot = candidate.shadowRoot
  if (shadowRoot !== null && shadowRoot !== undefined) {
    const shadowHit = findPickableInRoot(
      shadowRoot,
      x,
      y,
      options,
      shouldPierce,
      depth + 1,
      visited
    )
    if (shadowHit.kind === 'found' || shadowHit.kind === 'ignored') {
      return shadowHit
    }
  }

  const iframeDoc = getIframeContentDocument(candidate)
  if (iframeDoc !== null) {
    const frameRect = candidate.getBoundingClientRect()
    const localX =
      x - sanitizeFiniteNumber(frameRect.left) - sanitizeFiniteNumber(candidate.clientLeft)
    const localY =
      y - sanitizeFiniteNumber(frameRect.top) - sanitizeFiniteNumber(candidate.clientTop)
    const iframeHit = findPickableInRoot(
      iframeDoc,
      localX,
      localY,
      options,
      shouldPierce,
      depth + 1,
      visited
    )
    if (iframeHit.kind === 'found' || iframeHit.kind === 'ignored') {
      return iframeHit
    }
  }

  return { kind: 'miss' }
}

function getElementsStackAtPoint(
  rootSource: Document | ShadowRoot,
  x: number,
  y: number
): readonly Element[] {
  if (typeof rootSource.elementsFromPoint === 'function') {
    return rootSource.elementsFromPoint(x, y)
  }
  if (typeof rootSource.elementFromPoint === 'function') {
    const hit = rootSource.elementFromPoint(x, y)
    return hit !== null ? [hit] : []
  }
  return []
}

function collectDirectChildren(el: Element, shouldPierce: boolean): Element[] {
  const children: Element[] = Array.from(el.children)
  if (shouldPierce) {
    if (el.shadowRoot !== null && el.shadowRoot !== undefined) {
      for (const shadowChild of Array.from(el.shadowRoot.children)) {
        children.push(shadowChild)
      }
    }
    const iframeDoc = getIframeContentDocument(el)
    if (iframeDoc?.body) {
      for (const frameChild of Array.from(iframeDoc.body.children)) {
        children.push(frameChild)
      }
    }
  }
  return children
}

function isElementLike(value: unknown): value is Element {
  return (
    value !== null &&
    typeof value === 'object' &&
    'nodeType' in value &&
    value.nodeType === 1 &&
    'tagName' in value
  )
}

function isShadowRootLike(value: unknown): value is ShadowRoot {
  return (
    value !== null &&
    typeof value === 'object' &&
    'nodeType' in value &&
    value.nodeType === 11 &&
    'host' in value &&
    isElementLike(value.host)
  )
}

function getOwningFrameElement(el: Element): Element | null {
  const doc = el.ownerDocument
  if (doc === null) {
    return null
  }
  try {
    const frameEl = doc.defaultView?.frameElement ?? null
    if (isElementLike(frameEl)) {
      return frameEl
    }
  } catch {
    // Why: Reading frameElement across origin boundaries can throw SecurityError; fall back to cached host map.
  }
  return iframeDocHostMap.get(doc) ?? null
}

function getHostBoundaryParent(el: Element): Element | null {
  if (typeof el.getRootNode === 'function') {
    const rootNode = el.getRootNode()
    if (isShadowRootLike(rootNode)) {
      return rootNode.host
    }
  }
  return getOwningFrameElement(el)
}

function buildLocalCssSelector(el: Element, scope: ParentNode | null): string {
  const directId = getStableId(el)
  if (directId) {
    const idSelector = `#${escapeCssIdentifier(directId)}`
    if (isUniqueSelector(scope, idSelector, el)) {
      return idSelector
    }
  }

  const directTestId = el.getAttribute('data-testid')?.trim()
  if (directTestId) {
    const testIdSelector = `[data-testid="${escapeCssAttributeValue(directTestId)}"]`
    if (isUniqueSelector(scope, testIdSelector, el)) {
      return testIdSelector
    }
  }

  const directSlot = el.getAttribute('data-slot')?.trim()
  if (directSlot) {
    const slotSelector = `[data-slot="${escapeCssAttributeValue(directSlot)}"]`
    if (isUniqueSelector(scope, slotSelector, el)) {
      return slotSelector
    }
  }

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
      if (isUniqueSelector(scope, candidate, el)) {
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
      if (isUniqueSelector(scope, candidate, el)) {
        return candidate
      }
      current = current.parentElement
      depth += 1
      continue
    }

    const segment = buildElementSegment(current)
    segments.unshift(segment)
    const candidate = segments.join(' > ')
    if (isUniqueSelector(scope, candidate, el)) {
      return candidate
    }

    current = current.parentElement
    depth += 1
  }

  return segments.join(' > ')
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

function isUniqueSelector(scope: ParentNode | null, selector: string, target: Element): boolean {
  if (scope === null || selector.length === 0) {
    return false
  }
  try {
    const matches = scope.querySelectorAll(selector)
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

function extractComputedSummary(el: Element): AnnotatorComputedSummary {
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

function roundNormalized(value: number): number {
  return Math.round(value * NORMALIZED_PRECISION) / NORMALIZED_PRECISION
}

function escapeCssIdentifier(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value)
  }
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
