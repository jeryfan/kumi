// Internal TreeWalker DOM text-node find/highlight helpers shared by MarkdownViewer, NotebookViewer, and DocxViewer.

export interface HighlightDomTextNodesOptions {
  readonly caseSensitive?: boolean
  /** Attribute stamped onto created <mark> elements (defaults to "data-kumi-find"). */
  readonly markAttribute?: string
  /** Optional class name applied to created <mark> elements when styled. */
  readonly markClassName?: string
  /** Lowercase element tag names whose descendants are skipped during text traversal. */
  readonly skipTags?: ReadonlySet<string>
}

export const DEFAULT_DOM_FIND_SKIP_TAGS: ReadonlySet<string> = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'mark'
])

/**
 * Walks text nodes under `root` (skipping excluded ancestor tags) and wraps case-sensitive or
 * case-insensitive matches of `query` in `<mark>` elements, returning all created marks in DOM order.
 */
export function highlightDomTextNodes(
  root: HTMLElement,
  query: string,
  options: HighlightDomTextNodesOptions = {}
): HTMLElement[] {
  const {
    caseSensitive = false,
    markAttribute = 'data-kumi-find',
    markClassName,
    skipTags = DEFAULT_DOM_FIND_SKIP_TAGS
  } = options

  const ownerDoc = root.ownerDocument
  if (query.length === 0 || !ownerDoc || typeof ownerDoc.createTreeWalker !== 'function') {
    return []
  }

  const needle = caseSensitive ? query : query.toLowerCase()
  const walker = ownerDoc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const textNodes: Text[] = []

  let current = walker.nextNode()
  while (current) {
    if (
      current.nodeType === Node.TEXT_NODE &&
      current.nodeValue &&
      current.nodeValue.length > 0 &&
      !hasSkippedAncestor(current, root, skipTags)
    ) {
      // Why: NodeFilter.SHOW_TEXT combined with nodeType === Node.TEXT_NODE guarantees a Text node across DOM/Shadow realms.
      textNodes.push(current as Text)
    }
    current = walker.nextNode()
  }

  const createdMarks: HTMLElement[] = []
  for (const textNode of textNodes) {
    const original = textNode.nodeValue ?? ''
    const haystack = caseSensitive ? original : original.toLowerCase()
    if (!haystack.includes(needle)) {
      continue
    }

    const fragment = ownerDoc.createDocumentFragment()
    let cursor = 0
    while (cursor <= haystack.length - needle.length) {
      const idx = haystack.indexOf(needle, cursor)
      if (idx === -1) break
      if (idx > cursor) {
        fragment.appendChild(ownerDoc.createTextNode(original.slice(cursor, idx)))
      }
      const mark = ownerDoc.createElement('mark')
      mark.setAttribute(markAttribute, '')
      if (markClassName) {
        mark.className = markClassName
      }
      mark.textContent = original.slice(idx, idx + needle.length)
      fragment.appendChild(mark)
      createdMarks.push(mark)
      cursor = idx + needle.length
    }
    if (cursor < original.length) {
      fragment.appendChild(ownerDoc.createTextNode(original.slice(cursor)))
    }
    textNode.parentNode?.replaceChild(fragment, textNode)
  }

  return createdMarks
}

/**
 * Unwraps a previously created list of `<mark>` highlight elements back into text nodes and normalizes their parents.
 */
export function clearDomFindMarks(marks: readonly HTMLElement[]): void {
  const parents = new Set<Node>()
  for (const mark of marks) {
    const parent = mark.parentNode
    if (!parent) continue
    parents.add(parent)
    unwrapNode(mark, parent)
  }
  for (const parent of parents) {
    parent.normalize()
  }
}

/**
 * Removes all `<mark>` elements matching `markAttribute` within `root` and normalizes `root`.
 */
export function clearDomFindMarksInRoot(root: HTMLElement, markAttribute = 'data-kumi-find'): void {
  const existing = root.querySelectorAll<HTMLElement>(`mark[${markAttribute}]`)
  for (const mark of existing) {
    const parent = mark.parentNode
    if (!parent) continue
    unwrapNode(mark, parent)
  }
  root.normalize()
}

/**
 * Marks `marks[activeIndex]` with `data-active=""` (scrolling it into view) and clears `data-active` from all others.
 */
export function setActiveDomFindMark(marks: ArrayLike<HTMLElement>, activeIndex: number): void {
  for (let i = 0; i < marks.length; i += 1) {
    const mark = marks[i]
    if (!mark) continue
    if (i === activeIndex) {
      mark.setAttribute('data-active', '')
      if (typeof mark.scrollIntoView === 'function') {
        mark.scrollIntoView({ block: 'nearest' })
      }
    } else {
      mark.removeAttribute('data-active')
    }
  }
}

function hasSkippedAncestor(node: Node, root: HTMLElement, skipTags: ReadonlySet<string>): boolean {
  let parent = node.parentNode
  while (parent && parent !== root) {
    if (parent.nodeType === Node.ELEMENT_NODE && skipTags.has(parent.nodeName.toLowerCase())) {
      return true
    }
    parent = parent.parentNode
  }
  return false
}

function unwrapNode(node: Node, parent: Node): void {
  while (node.firstChild) {
    parent.insertBefore(node.firstChild, node)
  }
  parent.removeChild(node)
}
