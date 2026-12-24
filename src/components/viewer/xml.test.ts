// Unit tests for pure TypeScript streaming XML parser (OOXML namespaces, CDATA, entities, DOCTYPE/ENTITY rejection, limits).
import { describe, expect, it } from 'vitest'
import {
  findChild,
  findChildren,
  findDescendants,
  getAttr,
  getTextContent,
  parseXml,
  XmlParseError
} from './xml.js'

describe('parseXml', () => {
  it('parses OOXML namespaces, attributes, self-closing tags, comments, PI, CDATA, and entities', () => {
    const xml = `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
      <!-- OOXML paragraph sample -->
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <w:body>
          <w:p>
            <w:r>
              <w:t xml:space="preserve">Hello &amp; &lt;world&gt; &#65; &#x1F600;</w:t>
              <w:br/>
              <w:t><![CDATA[<raw>&literal]]></w:t>
            </w:r>
          </w:p>
          <w:hyperlink r:id="rId4" w:anchor="sec1"/>
        </w:body>
      </w:document>`

    const doc = parseXml(xml)
    expect(doc.name).toBe('w:document')
    expect(doc.prefix).toBe('w')
    expect(doc.localName).toBe('document')
    expect(getAttr(doc, 'xmlns:w')).toBe(
      'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
    )

    const body = findChild(doc, 'body')
    expect(body?.name).toBe('w:body')

    const textRuns = body ? findDescendants(body, 't') : []
    expect(textRuns).toHaveLength(2)
    expect(textRuns[0] ? getTextContent(textRuns[0]) : '').toBe('Hello & <world> A 😀')
    expect(textRuns[1] ? getTextContent(textRuns[1]) : '').toBe('<raw>&literal')

    const hyperlink = body ? findChild(body, 'w:hyperlink') : undefined
    expect(hyperlink).toBeDefined()
    expect(hyperlink ? getAttr(hyperlink, 'r:id') : undefined).toBe('rId4')
    expect(hyperlink ? getAttr(hyperlink, 'id') : undefined).toBe('rId4')
    expect(hyperlink ? getAttr(hyperlink, 'anchor') : undefined).toBe('sec1')

    const bodyChildren = body ? findChildren(body) : []
    expect(bodyChildren).toHaveLength(2)
  })

  it('immediately rejects <!DOCTYPE and <!ENTITY declarations to prevent XXE and Billion Laughs', () => {
    const doctypeXml = '<?xml version="1.0"?><!DOCTYPE foo [<!ELEMENT foo ANY>]><foo/>'
    expect(() => parseXml(doctypeXml)).toThrowError(XmlParseError)
    try {
      parseXml(doctypeXml)
    } catch (err) {
      expect(err).toBeInstanceOf(XmlParseError)
      expect((err as XmlParseError).code).toBe('FORBIDDEN_DOCTYPE')
    }

    const entityXml = '<!entity lol "lololol"><root>&lol;</root>'
    try {
      parseXml(entityXml)
      expect.unreachable('should reject <!ENTITY')
    } catch (err) {
      expect(err).toBeInstanceOf(XmlParseError)
      expect((err as XmlParseError).code).toBe('FORBIDDEN_ENTITY')
    }
  })

  it('enforces maxNodes and maxDepth bounds', () => {
    expect(() => parseXml('<a><b/><c/><d/></a>', { maxNodes: 3 })).toThrowError(XmlParseError)
    try {
      parseXml('<a><b><c><d/></c></b></a>', { maxDepth: 2 })
      expect.unreachable('should exceed maxDepth')
    } catch (err) {
      expect(err).toBeInstanceOf(XmlParseError)
      expect((err as XmlParseError).code).toBe('MAX_DEPTH_EXCEEDED')
    }
  })

  it('uses null-prototype attribute dictionaries to prevent prototype pollution', () => {
    const el = parseXml('<item __proto__="polluted" constructor="bad" value="ok"/>')
    expect(Object.getPrototypeOf(el.attributes)).toBeNull()
    expect(getAttr(el, 'value')).toBe('ok')
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('throws descriptive errors on mismatched or unclosed tags', () => {
    expect(() => parseXml('<a><b></a>')).toThrowError(/Mismatched closing tag/)
    expect(() => parseXml('<a><b></b>')).toThrowError(/Unclosed XML element/)
    expect(() => parseXml('   ')).toThrowError(/no root element/)
  })

  it('safely handles numeric character references, NUL (&#0;), unpaired surrogates, and out-of-range code points', () => {
    const doc = parseXml(
      '<root attr="&#65;-&#x42;-&#0;-&#x0;-&#xD800;-&#xDFFF;-&#55296;-&#x110000;-&#x1F680;">&#65;&#0;&#x0;&#xD800;&#xDFFF;&#x110000;&#x1F680;</root>'
    )
    const text = getTextContent(doc)
    expect(text).toBe('A&#0;&#x0;&#xD800;&#xDFFF;&#x110000;🚀')
    expect(text).not.toContain('\u0000')
    expect(getAttr(doc, 'attr')).toBe('A-B-&#0;-&#x0;-&#xD800;-&#xDFFF;-&#55296;-&#x110000;-🚀')
  })

  it('resolves duplicate attributes deterministically (last wins) while keeping null-prototype dictionary', () => {
    const doc = parseXml('<node id="first" kind="alpha" id="second" />')
    expect(Object.getPrototypeOf(doc.attributes)).toBeNull()
    expect(getAttr(doc, 'id')).toBe('second')
    expect(getAttr(doc, 'kind')).toBe('alpha')
  })

  it('handles CDATA literal content, split ]]> sequences, unterminated CDATA, and out-of-root CDATA', () => {
    // XML encodes literal "]]>" inside CDATA by splitting across two CDATA sections: "]]]]><![CDATA[>"
    const doc = parseXml('<root><![CDATA[a < b & c ]]]]><![CDATA[> tail]]></root>')
    expect(getTextContent(doc)).toBe('a < b & c ]]> tail')

    expect(() => parseXml('<root><![CDATA[unterminated</root>')).toThrowError(XmlParseError)
    try {
      parseXml('<![CDATA[outside]]><root/>')
      expect.unreachable('should reject CDATA outside root')
    } catch (err) {
      expect(err).toBeInstanceOf(XmlParseError)
      expect((err as XmlParseError).code).toBe('SYNTAX_ERROR')
    }
  })

  it('enforces exact maxNodes boundary across both elements and text/CDATA nodes', () => {
    // 3 element nodes: <a>, <b/>, <c/>
    const exactElements = parseXml('<a><b/><c/></a>', { maxNodes: 3 })
    expect(findChildren(exactElements)).toHaveLength(2)

    try {
      parseXml('<a><b/><c/></a>', { maxNodes: 2 })
      expect.unreachable('should throw MAX_NODES_EXCEEDED when element count exceeds maxNodes')
    } catch (err) {
      expect(err).toBeInstanceOf(XmlParseError)
      expect((err as XmlParseError).code).toBe('MAX_NODES_EXCEEDED')
    }

    // 1 element node + 1 text node = 2 nodes
    const exactWithText = parseXml('<a>hello</a>', { maxNodes: 2 })
    expect(getTextContent(exactWithText)).toBe('hello')

    try {
      parseXml('<a>hello</a>', { maxNodes: 1 })
      expect.unreachable('should count text nodes against maxNodes')
    } catch (err) {
      expect(err).toBeInstanceOf(XmlParseError)
      expect((err as XmlParseError).code).toBe('MAX_NODES_EXCEEDED')
    }

    // 1 element node + 1 CDATA text node = 2 nodes
    const exactWithCdata = parseXml('<a><![CDATA[raw]]></a>', { maxNodes: 2 })
    expect(getTextContent(exactWithCdata)).toBe('raw')
    expect(() => parseXml('<a><![CDATA[raw]]></a>', { maxNodes: 1 })).toThrowError(XmlParseError)
  })
})
