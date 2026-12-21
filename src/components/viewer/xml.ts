// Pure TypeScript streaming XML parser for browser, Node, and Web Workers (zero DOMParser, rejects DOCTYPE/ENTITY).

export interface XmlText {
  readonly type: 'text'
  readonly value: string
}

export interface XmlElement {
  readonly type: 'element'
  /** Full tag name including namespace prefix when present (e.g. "w:p" or "sheetData"). */
  readonly name: string
  /** Local tag name without namespace prefix (e.g. "p" or "sheetData"). */
  readonly localName: string
  /** Namespace prefix if present (e.g. "w"), or null. */
  readonly prefix: string | null
  /** Null-prototype attribute map preventing prototype pollution. */
  readonly attributes: Readonly<Record<string, string>>
  readonly children: readonly XmlNode[]
}

export type XmlNode = XmlElement | XmlText

export interface ParseXmlOptions {
  readonly maxNodes?: number
  readonly maxDepth?: number
}

export type XmlParseErrorCode =
  | 'FORBIDDEN_DOCTYPE'
  | 'FORBIDDEN_ENTITY'
  | 'MAX_NODES_EXCEEDED'
  | 'MAX_DEPTH_EXCEEDED'
  | 'SYNTAX_ERROR'
  | 'UNCLOSED_TAG'
  | 'MISMATCHED_TAG'
  | 'EMPTY_DOCUMENT'

export class XmlParseError extends Error {
  readonly code: XmlParseErrorCode

  constructor(code: XmlParseErrorCode, message: string) {
    super(message)
    this.name = 'XmlParseError'
    this.code = code
  }
}

const DEFAULT_MAX_NODES = 250_000
const DEFAULT_MAX_DEPTH = 256
const XML_ENTITY_RE = /&(?:#x([0-9a-f]+);|#([0-9]+);|(lt|gt|amp|quot|apos);)/gi

interface MutableXmlElement {
  readonly type: 'element'
  readonly name: string
  readonly localName: string
  readonly prefix: string | null
  readonly attributes: Record<string, string>
  readonly children: XmlNode[]
}

/**
 * Parses an XML string into a structured tree without DOMParser.
 * Immediately rejects `<!DOCTYPE` and `<!ENTITY` declarations at the tokenizer layer to defeat
 * XXE and Billion Laughs expansion, and enforces node count and nesting depth bounds.
 */
export function parseXml(xml: string, options: ParseXmlOptions = {}): XmlElement {
  if (typeof xml !== 'string') {
    throw new XmlParseError('SYNTAX_ERROR', 'XML input must be a string')
  }

  const maxNodes = options.maxNodes ?? DEFAULT_MAX_NODES
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH
  const len = xml.length
  let pos = xml.charCodeAt(0) === 0xfeff ? 1 : 0
  let nodeCount = 0
  let root: MutableXmlElement | null = null
  const stack: MutableXmlElement[] = []

  const bumpNodeCount = () => {
    nodeCount += 1
    if (nodeCount > maxNodes) {
      throw new XmlParseError(
        'MAX_NODES_EXCEEDED',
        `XML document exceeds maximum allowed node count (${maxNodes})`
      )
    }
  }

  while (pos < len) {
    const lt = xml.indexOf('<', pos)
    if (lt === -1) {
      const trailing = xml.slice(pos)
      if (stack.length > 0) {
        if (trailing.length > 0) {
          bumpNodeCount()
          stack[stack.length - 1]?.children.push({
            type: 'text',
            value: decodeXmlEntities(trailing)
          })
        }
      } else if (trailing.trim().length > 0) {
        throw new XmlParseError('SYNTAX_ERROR', 'Unexpected text outside root XML element')
      }
      break
    }

    if (lt > pos) {
      const textSegment = xml.slice(pos, lt)
      if (stack.length > 0) {
        bumpNodeCount()
        stack[stack.length - 1]?.children.push({
          type: 'text',
          value: decodeXmlEntities(textSegment)
        })
      } else if (textSegment.trim().length > 0) {
        throw new XmlParseError('SYNTAX_ERROR', 'Unexpected text outside root XML element')
      }
    }

    // Processing instruction: <?...?>
    if (xml[lt + 1] === '?') {
      const piEnd = xml.indexOf('?>', lt + 2)
      if (piEnd === -1) {
        throw new XmlParseError('SYNTAX_ERROR', 'Unterminated XML processing instruction')
      }
      pos = piEnd + 2
      continue
    }

    // Declarations / Comments / CDATA: <! ...
    if (xml[lt + 1] === '!') {
      // Comment: <!-- ... -->
      if (xml.startsWith('<!--', lt)) {
        const commentEnd = xml.indexOf('-->', lt + 4)
        if (commentEnd === -1) {
          throw new XmlParseError('SYNTAX_ERROR', 'Unterminated XML comment')
        }
        pos = commentEnd + 3
        continue
      }

      // CDATA: <![CDATA[ ... ]]>
      if (xml.startsWith('<![CDATA[', lt)) {
        const cdataEnd = xml.indexOf(']]>', lt + 9)
        if (cdataEnd === -1) {
          throw new XmlParseError('SYNTAX_ERROR', 'Unterminated CDATA section')
        }
        if (stack.length === 0) {
          throw new XmlParseError('SYNTAX_ERROR', 'CDATA section outside root XML element')
        }
        bumpNodeCount()
        stack[stack.length - 1]?.children.push({
          type: 'text',
          value: xml.slice(lt + 9, cdataEnd)
        })
        pos = cdataEnd + 3
        continue
      }

      // Immediately reject DOCTYPE and ENTITY declarations at tokenizer layer.
      const declPrefix = xml.slice(lt, lt + 10).toUpperCase()
      if (declPrefix.startsWith('<!DOCTYPE')) {
        throw new XmlParseError(
          'FORBIDDEN_DOCTYPE',
          'XML <!DOCTYPE> declarations are forbidden for security reasons'
        )
      }
      if (declPrefix.startsWith('<!ENTITY')) {
        throw new XmlParseError(
          'FORBIDDEN_ENTITY',
          'XML <!ENTITY> declarations are forbidden for security reasons'
        )
      }
      throw new XmlParseError('SYNTAX_ERROR', 'Unsupported or forbidden XML declaration')
    }

    // Closing tag: </name>
    if (xml[lt + 1] === '/') {
      const closeStart = lt + 2
      const nameEnd = readXmlNameEnd(xml, closeStart)
      if (nameEnd === closeStart) {
        throw new XmlParseError('SYNTAX_ERROR', 'Invalid XML closing tag name')
      }
      const closeName = xml.slice(closeStart, nameEnd)
      const afterSpace = skipXmlWhitespace(xml, nameEnd)
      if (xml[afterSpace] !== '>') {
        throw new XmlParseError('SYNTAX_ERROR', `Malformed closing tag </${closeName}>`)
      }
      const open = stack.pop()
      if (!open) {
        throw new XmlParseError('MISMATCHED_TAG', `Unexpected closing tag </${closeName}>`)
      }
      if (open.name !== closeName) {
        throw new XmlParseError(
          'MISMATCHED_TAG',
          `Mismatched closing tag </${closeName}>; expected </${open.name}>`
        )
      }
      pos = afterSpace + 1
      continue
    }

    // Opening or self-closing tag: <name attr="val" ...>
    const openResult = parseOpenTag(xml, lt)
    bumpNodeCount()

    const { prefix, localName } = splitXmlName(openResult.name)
    const element: MutableXmlElement = {
      type: 'element',
      name: openResult.name,
      localName,
      prefix,
      attributes: openResult.attributes,
      children: []
    }

    if (stack.length === 0) {
      if (root !== null) {
        throw new XmlParseError('SYNTAX_ERROR', 'XML document must contain a single root element')
      }
      root = element
    } else {
      stack[stack.length - 1]?.children.push(element)
    }

    if (!openResult.selfClosing) {
      if (stack.length + 1 > maxDepth) {
        throw new XmlParseError(
          'MAX_DEPTH_EXCEEDED',
          `XML nesting depth exceeds maximum allowed depth (${maxDepth})`
        )
      }
      stack.push(element)
    }

    pos = openResult.endIndex
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1]
    throw new XmlParseError('UNCLOSED_TAG', `Unclosed XML element <${unclosed?.name ?? ''}>`)
  }

  if (root === null) {
    throw new XmlParseError('EMPTY_DOCUMENT', 'XML document has no root element')
  }

  return root
}

/**
 * Finds the first direct child element matching exact `name` (or `localName` when `name` has no prefix).
 */
export function findChild(element: XmlElement, name: string): XmlElement | undefined {
  const matchLocal = !name.includes(':')
  for (const child of element.children) {
    if (child.type !== 'element') continue
    if (child.name === name || (matchLocal && child.localName === name)) {
      return child
    }
  }
  return undefined
}

/**
 * Finds direct child elements (optionally filtered by exact `name`, or `localName` when `name` has no prefix).
 */
export function findChildren(element: XmlElement, name?: string): readonly XmlElement[] {
  const results: XmlElement[] = []
  const matchLocal = name !== undefined && !name.includes(':')
  for (const child of element.children) {
    if (child.type !== 'element') continue
    if (name === undefined || child.name === name || (matchLocal && child.localName === name)) {
      results.push(child)
    }
  }
  return results
}

/**
 * Recursively collects descendant elements matching exact `name` (or `localName` when `name` has no prefix).
 */
export function findDescendants(element: XmlElement, name: string): readonly XmlElement[] {
  const results: XmlElement[] = []
  const matchLocal = !name.includes(':')
  const visit = (current: XmlElement) => {
    for (const child of current.children) {
      if (child.type !== 'element') continue
      if (child.name === name || (matchLocal && child.localName === name)) {
        results.push(child)
      }
      visit(child)
    }
  }
  visit(element)
  return results
}

/**
 * Concatenates all descendant text content of an XML node.
 */
export function getTextContent(node: XmlNode): string {
  if (node.type === 'text') {
    return node.value
  }
  const parts: string[] = []
  const visit = (current: XmlElement) => {
    for (const child of current.children) {
      if (child.type === 'text') {
        parts.push(child.value)
      } else {
        visit(child)
      }
    }
  }
  visit(node)
  return parts.join('')
}

/**
 * Reads an attribute value by exact name, falling back to local name match when `name` has no prefix.
 */
export function getAttr(element: XmlElement, name: string): string | undefined {
  if (Object.hasOwn(element.attributes, name)) {
    return element.attributes[name]
  }
  if (!name.includes(':')) {
    const suffix = `:${name}`
    for (const key of Object.keys(element.attributes)) {
      if (key.endsWith(suffix)) {
        return element.attributes[key]
      }
    }
  }
  return undefined
}

interface ParsedOpenTag {
  readonly name: string
  readonly attributes: Record<string, string>
  readonly selfClosing: boolean
  readonly endIndex: number
}

function parseOpenTag(xml: string, start: number): ParsedOpenTag {
  const len = xml.length
  let pos = start + 1
  const nameEnd = readXmlNameEnd(xml, pos)
  if (nameEnd === pos) {
    throw new XmlParseError('SYNTAX_ERROR', 'Invalid XML tag name')
  }
  const name = xml.slice(pos, nameEnd)
  pos = nameEnd

  // Why: Null-prototype dictionary prevents __proto__/constructor attribute names from polluting Object.prototype.
  const attributes = Object.create(null) as Record<string, string>

  while (pos < len) {
    const wsStart = pos
    pos = skipXmlWhitespace(xml, pos)
    if (pos >= len) {
      throw new XmlParseError('SYNTAX_ERROR', `Unterminated opening tag <${name}>`)
    }

    const ch = xml[pos]
    if (ch === '>') {
      return { name, attributes, selfClosing: false, endIndex: pos + 1 }
    }
    if (ch === '/') {
      if (xml[pos + 1] !== '>') {
        throw new XmlParseError('SYNTAX_ERROR', `Expected ">" after "/" in <${name}/>`)
      }
      return { name, attributes, selfClosing: true, endIndex: pos + 2 }
    }

    if (pos === wsStart) {
      throw new XmlParseError('SYNTAX_ERROR', `Expected whitespace before attribute in <${name}>`)
    }

    const attrEnd = readXmlNameEnd(xml, pos)
    if (attrEnd === pos) {
      throw new XmlParseError('SYNTAX_ERROR', `Invalid attribute name in <${name}>`)
    }
    const attrName = xml.slice(pos, attrEnd)
    pos = skipXmlWhitespace(xml, attrEnd)

    if (xml[pos] !== '=') {
      throw new XmlParseError('SYNTAX_ERROR', `Expected "=" after attribute "${attrName}"`)
    }
    pos = skipXmlWhitespace(xml, pos + 1)

    const quote = xml[pos]
    if (quote !== '"' && quote !== "'") {
      throw new XmlParseError('SYNTAX_ERROR', `Expected quoted value for attribute "${attrName}"`)
    }
    pos += 1
    const valEnd = xml.indexOf(quote, pos)
    if (valEnd === -1) {
      throw new XmlParseError('SYNTAX_ERROR', `Unterminated attribute value for "${attrName}"`)
    }
    attributes[attrName] = decodeXmlEntities(xml.slice(pos, valEnd))
    pos = valEnd + 1
  }

  throw new XmlParseError('SYNTAX_ERROR', `Unterminated opening tag <${name}>`)
}

function splitXmlName(fullName: string): {
  readonly prefix: string | null
  readonly localName: string
} {
  const colonIdx = fullName.indexOf(':')
  if (colonIdx === -1) {
    return { prefix: null, localName: fullName }
  }
  return {
    prefix: fullName.slice(0, colonIdx),
    localName: fullName.slice(colonIdx + 1)
  }
}

function decodeXmlEntities(input: string): string {
  if (!input.includes('&')) {
    return input
  }
  XML_ENTITY_RE.lastIndex = 0
  return input.replace(
    XML_ENTITY_RE,
    (full, hex: string | undefined, dec: string | undefined, named: string | undefined) => {
      if (hex !== undefined) {
        return codePointToChar(Number.parseInt(hex, 16), full)
      }
      if (dec !== undefined) {
        return codePointToChar(Number.parseInt(dec, 10), full)
      }
      switch (named?.toLowerCase()) {
        case 'lt':
          return '<'
        case 'gt':
          return '>'
        case 'amp':
          return '&'
        case 'quot':
          return '"'
        case 'apos':
          return "'"
        default:
          return full
      }
    }
  )
}

function codePointToChar(codePoint: number, fallback: string): string {
  if (
    !Number.isFinite(codePoint) ||
    codePoint <= 0 ||
    codePoint > 0x10ffff ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff)
  ) {
    return fallback
  }
  return String.fromCodePoint(codePoint)
}

function skipXmlWhitespace(str: string, pos: number): number {
  let idx = pos
  while (idx < str.length) {
    const code = str.charCodeAt(idx)
    if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
      idx += 1
    } else {
      break
    }
  }
  return idx
}

function readXmlNameEnd(str: string, start: number): number {
  let idx = start
  if (idx >= str.length || !isXmlNameStartChar(str.charCodeAt(idx))) {
    return start
  }
  idx += 1
  while (idx < str.length && isXmlNameChar(str.charCodeAt(idx))) {
    idx += 1
  }
  return idx
}

function isXmlNameStartChar(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    code === 0x5f || // _
    code === 0x3a || // :
    code >= 0xc0
  )
}

function isXmlNameChar(code: number): boolean {
  return (
    isXmlNameStartChar(code) ||
    (code >= 0x30 && code <= 0x39) ||
    code === 0x2d || // -
    code === 0x2e // .
  )
}
