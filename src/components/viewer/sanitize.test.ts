// Unit tests for Server-Safe viewer sanitization primitives (URL allowlist, mXSS HTML/Markdown sanitizer, static link rewriter).
import { describe, expect, it } from 'vitest'
import {
  injectBeforeDocumentBodyClose,
  injectIntoDocumentHead,
  isSafeViewerUrl,
  rewriteStaticHtmlLinks,
  sanitizeHtml,
  sanitizeMarkdownHtml,
  stripUnsafeDocumentTags
} from './sanitize.js'

describe('isSafeViewerUrl', () => {
  it('allows RFC 3986 relative paths without a colon before /, ?, or #', () => {
    expect(isSafeViewerUrl('../a.md')).toBe(true)
    expect(isSafeViewerUrl('images/foo.png')).toBe(true)
    expect(isSafeViewerUrl('/docs/a')).toBe(true)
    expect(isSafeViewerUrl('#section-1')).toBe(true)
    expect(isSafeViewerUrl('#heading:sub')).toBe(true)
    expect(isSafeViewerUrl('dir/file:v1.png')).toBe(true)
    expect(isSafeViewerUrl('?query=a:b')).toBe(true)
  })

  it('allows http, https, mailto, tel, and bitmap data:image URLs', () => {
    expect(isSafeViewerUrl('https://example.com/path?a=1#top')).toBe(true)
    expect(isSafeViewerUrl('HTTP://EXAMPLE.COM')).toBe(true)
    expect(isSafeViewerUrl('mailto:team@example.com')).toBe(true)
    expect(isSafeViewerUrl('tel:+15550100')).toBe(true)
    expect(isSafeViewerUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true)
    expect(isSafeViewerUrl('data:image/jpeg;base64,/9j/4AAQ')).toBe(true)
    expect(isSafeViewerUrl('data:image/webp;base64,UklGR')).toBe(true)
    expect(isSafeViewerUrl('data:image/gif;base64,R0lGODlh')).toBe(true)
  })

  it('rejects protocol-relative URLs and backslash authority tricks', () => {
    expect(isSafeViewerUrl('//evil.example/a.js')).toBe(false)
    expect(isSafeViewerUrl('\\\\evil.example\\share')).toBe(false)
    expect(isSafeViewerUrl('/\\evil.example')).toBe(false)
    expect(isSafeViewerUrl('\\/evil.example')).toBe(false)
  })

  it('rejects dangerous schemes, SVG/HTML data URIs, control chars, and entity obfuscation', () => {
    expect(isSafeViewerUrl('')).toBe(false)
    expect(isSafeViewerUrl('   ')).toBe(false)
    expect(isSafeViewerUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeViewerUrl('JAVASCRIPT:alert(1)')).toBe(false)
    expect(isSafeViewerUrl('vbscript:msgbox(1)')).toBe(false)
    expect(isSafeViewerUrl('data:text/html,<script>alert(1)</script>')).toBe(false)
    expect(isSafeViewerUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBe(false)
    expect(isSafeViewerUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false)
    expect(isSafeViewerUrl('blob:https://example.com/1234')).toBe(false)
    expect(isSafeViewerUrl('file:///etc/passwd')).toBe(false)

    // Control characters and HTML entity obfuscations
    expect(isSafeViewerUrl('java\tscript:alert(1)')).toBe(false)
    expect(isSafeViewerUrl('\u0000javascript:alert(1)')).toBe(false)
    expect(isSafeViewerUrl('java\nscript:alert(1)')).toBe(false)
    expect(isSafeViewerUrl('&#106;&#97;vascript:alert(1)')).toBe(false)
    expect(isSafeViewerUrl('&#x6A;avascript:alert(1)')).toBe(false)
    expect(isSafeViewerUrl('javascript&colon;alert(1)')).toBe(false)
    expect(isSafeViewerUrl('&amp;#106;avascript:alert(1)')).toBe(false)
    expect(isSafeViewerUrl('&#x09;javascript:alert(1)')).toBe(false)
  })
})

describe('sanitizeHtml & sanitizeMarkdownHtml', () => {
  it('strips comments and foreign/executable elements together with their bodies', () => {
    const input = [
      '<p>Safe</p>',
      '<!-- secret comment -->',
      '<script>window.pwned = 1;</script>',
      '<style>body { display: none; }</style>',
      '<svg><script>alert(1)</script><circle /></svg>',
      '<math><mtext><script>alert(2)</script></mtext></math>',
      '<noscript><img src=x onerror=alert(3)></noscript>',
      '<template><script>alert(4)</script></template>',
      '<xmp><script>alert(5)</script></xmp>',
      '<iframe src="https://evil.test">fallback</iframe>',
      '<object data="evil.swf">obj</object>',
      '<embed src="evil.swf">',
      '<form action="https://evil.test"><input type="text"></form>'
    ].join('')

    const output = sanitizeHtml(input)
    expect(output).toBe('<p>Safe</p>')
  })

  it('defeats classic mXSS mutation payloads by tokenizing and re-serializing', () => {
    const payloads = [
      '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
      '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">',
      '<svg><desc><![CDATA[</desc><script>alert(1)</script>]]></svg>',
      '<form><math><mtext></form><form><mglyph><style></math><img src=x onerror=alert(1)>',
      '<!--><script>alert(1)</script>-->',
      '<a href="&#106;&#97;vascript:alert(1)" onclick="alert(2)">Click</a>',
      '<img src="data:image/svg+xml,<svg onload=alert(1)>" onerror="alert(1)">'
    ]

    for (const payload of payloads) {
      const sanitized = sanitizeHtml(payload)
      expect(sanitized.toLowerCase()).not.toContain('<script')
      expect(sanitized.toLowerCase()).not.toContain('onerror')
      expect(sanitized.toLowerCase()).not.toContain('onclick')
      expect(sanitized.toLowerCase()).not.toContain('javascript:')
      expect(sanitized.toLowerCase()).not.toContain('image/svg+xml')
      expect(sanitized).not.toContain('<!--')
    }
  })

  it('enforces safe attributes, target=_blank rel hardening, and balanced tag closing', () => {
    const html =
      '<a href="https://example.com" target="_blank" onclick="evil()" style="color:red"><strong>Link</a>'
    const sanitized = sanitizeHtml(html)
    expect(sanitized).toBe(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer"><strong>Link</strong></a>'
    )
  })

  it('allows read-only task-list checkboxes in sanitizeMarkdownHtml while blocking other inputs', () => {
    const mdHtml =
      '<ul><li><input type="checkbox" checked name="x"> Done</li><li><input type="text" value="nope"></li></ul>'
    expect(sanitizeMarkdownHtml(mdHtml)).toBe(
      '<ul><li><input type="checkbox" disabled="" checked=""> Done</li><li></li></ul>'
    )
    expect(sanitizeHtml(mdHtml)).toBe('<ul><li> Done</li><li></li></ul>')
  })

  it('drops non-self-closing HTML5 void tags without swallowing subsequent markup and decodes standard named entities', () => {
    expect(sanitizeHtml('<meta charset="utf-8"><p>Hello &mdash; &copy; 2026</p>')).toBe(
      '<p>Hello \u2014 \u00A9 2026</p>'
    )
    expect(sanitizeHtml('<link rel="stylesheet" href="a.css"><p>Kept</p>')).toBe('<p>Kept</p>')
    expect(
      sanitizeHtml(
        '<base href="https://evil.test/"><embed src="x.swf"><frame src="y.html"><p>&ldquo;A&rdquo; &ndash; &hellip; &alpha;&le;&beta; &euro;10 &frac12;</p>'
      )
    ).toBe('<p>\u201CA\u201D \u2013 \u2026 \u03B1\u2264\u03B2 \u20AC10 \u00BD</p>')
    expect(
      sanitizeHtml('<head><meta charset="utf-8"><title>Ignored</title></head><p>After head</p>')
    ).toBe('<p>After head</p>')
  })
})

describe('rewriteStaticHtmlLinks', () => {
  it('keeps in-page # anchors and neutralizes external links, base, and meta refresh while keeping styles', () => {
    const input = [
      '<html><head>',
      '<base href="https://evil.test/">',
      '<meta http-equiv="refresh" content="0;url=https://evil.test">',
      '<style>a { color: blue; }</style>',
      '</head><body>',
      '<a href="#toc">Jump</a>',
      '<a href="https://external.example/page" target="_blank">External</a>',
      '<area href="javascript:alert(1)" alt="bad">',
      '</body></html>'
    ].join('')

    const rewritten = rewriteStaticHtmlLinks(input)
    expect(rewritten).toContain('<style>a { color: blue; }</style>')
    expect(rewritten).toContain('<a href="#toc">Jump</a>')
    expect(rewritten).not.toContain('<base')
    expect(rewritten).not.toContain('http-equiv="refresh"')
    expect(rewritten).not.toMatch(/\shref="https:\/\/external\.example\/page"/)
    expect(rewritten).toContain('data-kumi-blocked-href="https://external.example/page"')
    expect(rewritten).toContain('aria-disabled="true"')
    expect(rewritten).not.toMatch(/\shref="javascript:alert\(1\)"/)
  })

  it('rewrites external links and strips meta refresh inside <noscript> in static mode', () => {
    const input =
      '<noscript><a href="https://evil.example">Go</a><meta http-equiv="refresh" content="0;url=https://evil.example"></noscript>'
    const rewritten = rewriteStaticHtmlLinks(input)
    expect(rewritten).not.toMatch(/\shref="https:\/\/evil\.example"/)
    expect(rewritten).toContain('data-kumi-blocked-href="https://evil.example"')
    expect(rewritten).not.toContain('http-equiv="refresh"')
  })

  it('blocks rawtext smuggling, foreign/inert fake <head>/</body>, obfuscated meta refresh, and <a ping>', () => {
    const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">'

    // PoC 1: <iframe><head></head></iframe> must not capture CSP injection.
    const iframeHead =
      '<!doctype html><html><iframe><head></head></iframe><body><img src="https://evil.example/t.png"></body></html>'
    const iframeInjected = injectIntoDocumentHead(iframeHead, csp)
    expect(iframeInjected.indexOf(csp)).toBeLessThan(iframeInjected.indexOf('<iframe'))

    // PoC 2: <svg><head></head></svg> must not capture CSP injection.
    const svgHead =
      '<!doctype html><html><svg><head></head></svg><body><img src="https://evil.example/t.png"></body></html>'
    const svgInjected = injectIntoDocumentHead(svgHead, csp)
    expect(svgInjected.indexOf(csp)).toBeLessThan(svgInjected.indexOf('<svg'))

    // PoC 3: <iframe><script></iframe> smuggling in static mode.
    const smuggledStatic =
      '<iframe><script></iframe><a href="https://evil.example" ping="https://evil.example/ping">CLICK</a><meta http-equiv="refresh" content="0;url=https://evil.example"></script>'
    const rewrittenSmuggled = rewriteStaticHtmlLinks(smuggledStatic)
    expect(rewrittenSmuggled).not.toMatch(/\shref="https:\/\/evil\.example"/)
    expect(rewrittenSmuggled).not.toContain('ping=')
    expect(rewrittenSmuggled).not.toContain('http-equiv="refresh"')

    // PoC 4: <noscript><script></noscript> smuggling in interactive mode (scriptingEnabled: true).
    const smuggledInteractive =
      '<noscript><script></noscript><meta http-equiv="refresh" content="0;url=https://evil.example"></script>'
    const strippedInteractive = stripUnsafeDocumentTags(smuggledInteractive, {
      scriptingEnabled: true
    })
    expect(strippedInteractive).not.toContain('http-equiv="refresh"')

    // PoC 5: obfuscated meta refresh with tab/entity control chars and <a ping>.
    const obfuscated =
      '<meta http-equiv="re\tfresh" content="0;url=https://evil.example"><meta http-equiv="re&#9;fresh" content="0;url=https://evil.example"><a href="#sec" ping="https://evil.example/ping">Sec</a>'
    const rewrittenObfuscated = rewriteStaticHtmlLinks(obfuscated)
    expect(rewrittenObfuscated.toLowerCase()).not.toContain('http-equiv=')
    expect(rewrittenObfuscated).toContain('<a href="#sec">Sec</a>')
    expect(rewrittenObfuscated).not.toContain('ping=')

    // </body> inside <template>/<svg> must not capture bridge script injection.
    const bodySmuggled = '<html><body><template></body></template><p>ok</p></body></html>'
    const injectedBody = injectBeforeDocumentBodyClose(
      bodySmuggled,
      '<script id="bridge"></script>'
    )
    expect(injectedBody.indexOf('<script id="bridge"></script>')).toBeGreaterThan(
      injectedBody.indexOf('</template>')
    )
  })

  it('closes HTML5 abrupt empty comments (<!--> and <!--->) across CSP, tag strip, link rewrite, and sanitizeHtml', () => {
    const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">'

    // <!--> and <!---> end immediately in HTML5, so following <base>, <meta refresh>, <a href>, and <script> are live.
    for (const abrupt of ['<!-->', '<!--->']) {
      const html = `<html>${abrupt}<base href="https://evil.test/"><meta http-equiv="refresh" content="0;url=https://evil.test"><a href="https://evil.test">Click</a>--><head></head></html>`

      const withCsp = injectIntoDocumentHead(html, csp)
      expect(withCsp.indexOf(csp)).toBeLessThan(withCsp.indexOf(abrupt))

      const stripped = stripUnsafeDocumentTags(html, { scriptingEnabled: true })
      expect(stripped).not.toContain('<base')
      expect(stripped).not.toContain('http-equiv="refresh"')

      const rewritten = rewriteStaticHtmlLinks(html)
      expect(rewritten).not.toContain('<base')
      expect(rewritten).not.toContain('http-equiv="refresh"')
      expect(rewritten).not.toMatch(/\shref="https:\/\/evil\.test"/)
      expect(rewritten).toContain('data-kumi-blocked-href="https://evil.test"')

      const sanitized = sanitizeHtml(`${abrupt}<script>alert(1)</script><p>Safe</p>`)
      expect(sanitized.toLowerCase()).not.toContain('<script')
      expect(sanitized).not.toContain('alert(1)')
      expect(sanitized).toContain('<p>Safe</p>')
    }

    // Overlapping dashes (`--->`) also terminate comments properly.
    const tripleDash = '<!-- comment ---><a href="https://evil.test">Go</a>'
    const rewrittenTriple = rewriteStaticHtmlLinks(tripleDash)
    expect(rewrittenTriple).not.toMatch(/\shref="https:\/\/evil\.test"/)
    expect(rewrittenTriple).toContain('data-kumi-blocked-href="https://evil.test"')
  })

  it('does not treat HTML raw-text tags as self-closing in HTML namespace (blocking <textarea/> and <script/> bypasses)', () => {
    // <textarea/></body></textarea> must NOT trap bridge script injection inside textarea raw text.
    const textareaTrap = '<html><body><textarea/></body></textarea><p>live</p></body></html>'
    const injected = injectBeforeDocumentBodyClose(textareaTrap, '<script id="bridge"></script>', {
      scriptingEnabled: true
    })
    expect(injected.indexOf('<script id="bridge"></script>')).toBeGreaterThan(
      injected.indexOf('</textarea>')
    )

    // <title/> and <iframe/> with /> also consume raw text until their real close tag.
    const titleTrap = '<html><body><title/></body></title><p>ok</p></body></html>'
    const injectedTitle = injectBeforeDocumentBodyClose(titleTrap, '<script id="b"></script>')
    expect(injectedTitle.indexOf('<script id="b"></script>')).toBeGreaterThan(
      injectedTitle.indexOf('</title>')
    )

    // In sanitizeHtml, <script/>alert(1)</script> drops the raw text body cleanly.
    expect(sanitizeHtml('<p>A</p><script/>alert(1)</script><p>B</p>')).toBe('<p>A</p><p>B</p>')
    expect(sanitizeHtml('<p>A</p><textarea/>secret</textarea><p>B</p>')).toBe('<p>A</p><p>B</p>')
    expect(sanitizeHtml('<p>A</p><style/>body{display:none}</style><p>B</p>')).toBe(
      '<p>A</p><p>B</p>'
    )
    expect(sanitizeHtml('<p>A</p><xmp/><img src=x onerror=1></xmp><p>B</p>')).toBe(
      '<p>A</p><p>B</p>'
    )

    // In SVG foreign namespace, self-closing <style/> does not hide following SVG links from rewriting.
    const svgWithSelfClosingStyle =
      '<svg><style/><a xlink:href="https://evil.test/nav"><text>Click</text></a></svg>'
    const rewrittenSvg = rewriteStaticHtmlLinks(svgWithSelfClosingStyle)
    expect(rewrittenSvg).not.toContain('xlink:href="https://evil.test/nav"')
    expect(rewrittenSvg).toContain('data-kumi-blocked-href="https://evil.test/nav"')
  })

  it('rewrites and strips xlink:href and custom *:href attributes on static links', () => {
    const svgLinkHtml =
      '<svg><a xlink:href="https://evil.test/out" foo:href="javascript:alert(1)"><text>Bad</text></a><a xlink:href="#local"><text>Good</text></a></svg>'
    const rewritten = rewriteStaticHtmlLinks(svgLinkHtml)
    expect(rewritten).not.toContain('xlink:href="https://evil.test/out"')
    expect(rewritten).not.toContain('foo:href=')
    expect(rewritten).toContain('data-kumi-blocked-href=')
    expect(rewritten).toContain('aria-disabled="true"')
    expect(rewritten).toContain('xlink:href="#local"')
  })

  it('restricts data:image/* URLs in sanitizeHtml to img[src] only (rejects a[href] and cite)', () => {
    const pngDataUrl = 'data:image/png;base64,iVBORw0KGgo='
    const html = [
      `<img src="${pngDataUrl}" alt="ok">`,
      `<a href="${pngDataUrl}">Download</a>`,
      `<a href="&#100;ata:image/png;base64,iVBORw0KGgo=">Encoded</a>`,
      `<a href="da&#9;ta:image/png;base64,iVBORw0KGgo=">TabEncoded</a>`,
      `<blockquote cite="${pngDataUrl}">Quote</blockquote>`,
      `<q cite="${pngDataUrl}">Short</q>`
    ].join('')

    const sanitized = sanitizeHtml(html)
    expect(sanitized).toContain(`<img src="${pngDataUrl}" alt="ok">`)
    expect(sanitized).not.toContain('<a href=')
    expect(sanitized).not.toContain('cite=')
    expect(sanitized).toContain('<a>Download</a>')
    expect(sanitized).toContain('<blockquote>Quote</blockquote>')
    expect(sanitized).toContain('<q>Short</q>')
  })

  it('prevents HTML5 foreign-content parser differentials across <svg>/<math> raw-like tags, SVG <title>, and breakout tags', () => {
    // Foreign <textarea>, <style>, <title> stay in Data state in HTML5; breakout tags like <meta> pop back to HTML.
    const payloads = [
      '<svg><textarea><meta http-equiv="refresh" content="0;url=https://evil.test"><base href="https://evil.test/"><a href="https://evil.test/out">Go</a></textarea></svg>',
      '<svg><title><meta http-equiv="refresh" content="0;url=https://evil.test"><base href="https://evil.test/"><a href="https://evil.test/out">Go</a></title></svg>',
      '<svg><style><meta http-equiv="refresh" content="0;url=https://evil.test"><base href="https://evil.test/"><a href="https://evil.test/out">Go</a></style></svg>',
      '<svg><font><textarea><meta http-equiv="refresh" content="0;url=https://evil.test"><base href="https://evil.test/"><a href="https://evil.test/out">Go</a></textarea></font></svg>',
      '<math><textarea><meta http-equiv="refresh" content="0;url=https://evil.test"><base href="https://evil.test/"><a href="https://evil.test/out">Go</a></textarea></math>',
      '<math><annotation-xml><textarea><meta http-equiv="refresh" content="0;url=https://evil.test"><base href="https://evil.test/"><a href="https://evil.test/out">Go</a></textarea></annotation-xml></math>',
      '<math><mtext><mglyph><textarea><meta http-equiv="refresh" content="0;url=https://evil.test"><base href="https://evil.test/"><a href="https://evil.test/out">Go</a></textarea></mglyph></mtext></math>'
    ]

    for (const payload of payloads) {
      const rewritten = rewriteStaticHtmlLinks(payload)
      expect(rewritten).not.toContain('http-equiv="refresh"')
      expect(rewritten).not.toContain('<base')
      expect(rewritten).not.toMatch(/\shref="https:\/\/evil\.test\/out"/)
      expect(rewritten).toContain('data-kumi-blocked-href="https://evil.test/out"')

      const stripped = stripUnsafeDocumentTags(payload, { scriptingEnabled: true })
      expect(stripped).not.toContain('http-equiv="refresh"')
      expect(stripped).not.toContain('<base')

      const sanitized = sanitizeHtml(payload)
      expect(sanitized.toLowerCase()).not.toContain('http-equiv')
      expect(sanitized.toLowerCase()).not.toContain('<base')
      expect(sanitized.toLowerCase()).not.toContain('evil.test')
    }

    // Foreign-content breakout tags (<div>, <p>, <font color=...>, <br/>, </p>) pop <svg> before document </body>.
    const breakoutCases = [
      '<html><body><svg><div>ok</div></body></html>',
      '<html><body><svg><p>ok</p></body></html>',
      '<html><body><svg><font color="red">ok</font></body></html>',
      '<html><body><svg><br/><span>ok</span></body></html>',
      '<html><body><svg></p><section>ok</section></body></html>'
    ]
    for (const doc of breakoutCases) {
      const injected = injectBeforeDocumentBodyClose(doc, '<script id="bridge"></script>')
      expect(injected.indexOf('<script id="bridge"></script>')).toBeLessThan(
        injected.lastIndexOf('</body>')
      )
    }

    // Breakout inside <template><svg><p> stops at <template> and does not inject bridge inside inert <template>.
    const templateBreakout =
      '<html><body><template><svg><p></body></template><main>real</main></body></html>'
    const injectedTemplate = injectBeforeDocumentBodyClose(
      templateBreakout,
      '<script id="bridge"></script>'
    )
    expect(injectedTemplate.indexOf('<script id="bridge"></script>')).toBeGreaterThan(
      injectedTemplate.indexOf('</template>')
    )
    expect(injectedTemplate.indexOf('<script id="bridge"></script>')).toBeLessThan(
      injectedTemplate.lastIndexOf('</body>')
    )

    // SVG <title> is an HTML integration point: <script> inside it enters raw-text mode so inner </body> is ignored.
    const svgTitleScript =
      '<html><body><svg><title><script>var s="</body>";</script></title></svg><p>live</p></body></html>'
    const injectedSvgTitle = injectBeforeDocumentBodyClose(
      svgTitleScript,
      '<script id="bridge"></script>'
    )
    expect(injectedSvgTitle.indexOf('<script id="bridge"></script>')).toBeGreaterThan(
      injectedSvgTitle.indexOf('</svg>')
    )

    // sanitizeHtml drops mXSS payloads nested inside foreign <textarea>, <title>, and <style>.
    const foreignMxss = [
      '<svg><textarea><p><img src=x onerror=alert(1)></p></textarea></svg><p>ok</p>',
      '<svg><title><img src=x onerror=alert(1)></title></svg><p>ok</p>',
      '<svg><style><img src=x onerror=alert(1)></style></svg><p>ok</p>'
    ]
    for (const payload of foreignMxss) {
      const sanitized = sanitizeHtml(payload)
      expect(sanitized.toLowerCase()).not.toContain('onerror')
      expect(sanitized.toLowerCase()).not.toContain('<script')
      expect(sanitized).toBe('<p>ok</p>')
    }
  })

  it('scans thousands of raw-text elements in linear O(N) time without full-string lowercasing', () => {
    const chunk = '<style>/* </stylex> */ .a { color: red; }</STYLE><script>1</Script >'
    const largeHtml = `<html><head>${chunk.repeat(2000)}</head><body><a href="https://evil.test">X</a></body></html>`

    const start = performance.now()
    const rewritten = rewriteStaticHtmlLinks(largeHtml)
    const stripped = stripUnsafeDocumentTags(largeHtml, { scriptingEnabled: true })
    const injected = injectBeforeDocumentBodyClose(largeHtml, '<script id="b"></script>')
    const sanitized = sanitizeHtml(largeHtml)
    const elapsedMs = performance.now() - start

    expect(rewritten).toContain('data-kumi-blocked-href="https://evil.test"')
    expect(stripped).toContain('</html>')
    expect(injected.indexOf('<script id="b"></script>')).toBeLessThan(
      injected.lastIndexOf('</body>')
    )
    expect(sanitized).toBe('<a href="https://evil.test">X</a>')
    expect(elapsedMs).toBeLessThan(1000)
  })

  it('neutralizes HTML5 abrupt/bang comment termination, bogus comments, PIs, and scanTagToken parser desyncs', () => {
    // Abrupt empty comments (`<!-->`, `<!--->`) and bang-closed comments (`--!>`) close immediately in HTML5.
    const imgBreakout = sanitizeHtml('<!--><img src=x onerror=alert(1)>-->')
    expect(imgBreakout.toLowerCase()).not.toContain('onerror')
    expect(imgBreakout).not.toContain('<!--')
    expect(imgBreakout).toContain('<img src="x">')

    const scriptBreakout = sanitizeHtml('<!---><script>alert(1)</script>-->')
    expect(scriptBreakout.toLowerCase()).not.toContain('<script')
    expect(scriptBreakout).not.toContain('alert(1)')
    expect(scriptBreakout).not.toContain('<!--')

    const bangCommentBreakout = sanitizeHtml('<!-- foo --!><script>alert(1)</script>-->')
    expect(bangCommentBreakout.toLowerCase()).not.toContain('<script')
    expect(bangCommentBreakout).not.toContain('alert(1)')
    expect(bangCommentBreakout).not.toContain('--!>')

    const bangStaticRewrite = rewriteStaticHtmlLinks(
      '<!-- foo --!><a href="https://evil.test">Click</a>-->'
    )
    expect(bangStaticRewrite).not.toMatch(/\shref="https:\/\/evil\.test"/)
    expect(bangStaticRewrite).toContain('data-kumi-blocked-href="https://evil.test"')

    // Bogus comments (`<!foo>`) and XML processing instructions (`<?xml ...?>`) are never passed verbatim.
    for (const fn of [sanitizeHtml, sanitizeMarkdownHtml]) {
      const cleaned = fn('<!foo bar><?xml version="1.0" encoding="utf-8"?><p>Clean</p>')
      expect(cleaned).toBe('<p>Clean</p>')
      expect(cleaned).not.toContain('<!foo')
      expect(cleaned).not.toContain('<?xml')
    }

    // rewriteStaticHtmlLinks & stripUnsafeDocumentTags preserve only standard `<!DOCTYPE html>` and strip bogus `<!`/`<?`.
    const docWithBogus =
      '<!DOCTYPE html><!foo><!DOCTYPE html SYSTEM "evil"><?xml version="1.0"?><a href="https://evil.test">Go</a><base href="https://evil.test/"><p>ok</p><!unclosed'
    const rewrittenBogus = rewriteStaticHtmlLinks(docWithBogus)
    expect(rewrittenBogus.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(rewrittenBogus).not.toContain('<!foo')
    expect(rewrittenBogus).not.toContain('SYSTEM')
    expect(rewrittenBogus).not.toContain('<?xml')
    expect(rewrittenBogus).not.toContain('<!unclosed')
    expect(rewrittenBogus).not.toContain('<base')
    expect(rewrittenBogus).toContain('data-kumi-blocked-href="https://evil.test"')

    const strippedBogus = stripUnsafeDocumentTags(docWithBogus, { scriptingEnabled: true })
    expect(strippedBogus.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(strippedBogus).not.toContain('<!foo')
    expect(strippedBogus).not.toContain('<?xml')
    expect(strippedBogus).not.toContain('<base')

    // HTML5 tokenizer edge cases in scanTagToken & bogus end-tag comments.
    const desyncPayloads = [
      '</1<script><base href="https://evil.test/"><a href="https://evil.test">Go</a>',
      '<script=1><base href="https://evil.test/"><a href="https://evil.test">Go</a>',
      '<span x"="><script>" ><base href="https://evil.test/"><a href="https://evil.test">Go</a>',
      '<script>1</script title="><script>"><base href="https://evil.test/"><a href="https://evil.test">Go</a>'
    ]
    for (const payload of desyncPayloads) {
      const rewritten = rewriteStaticHtmlLinks(payload)
      expect(rewritten).not.toContain('<base')
      expect(rewritten).not.toMatch(/\shref="https:\/\/evil\.test"/)
      expect(rewritten).toContain('data-kumi-blocked-href="https://evil.test"')

      const stripped = stripUnsafeDocumentTags(payload, { scriptingEnabled: true })
      expect(stripped).not.toContain('<base')
    }

    // Unclosed quoted attributes and unclosed EOF comments are discarded cleanly matching HTML5 EOF-in-tag.
    expect(sanitizeHtml('<p>Keep</p><img src="x" title="unclosed')).toBe('<p>Keep</p>')
    expect(
      rewriteStaticHtmlLinks('<p>Keep</p><div title="unclosed <a href=https://evil.test>Go</a>')
    ).toBe('<p>Keep</p>')
    expect(stripUnsafeDocumentTags('<p>Keep</p><!-- unclosed comment')).toBe('<p>Keep</p>')
  })
})
