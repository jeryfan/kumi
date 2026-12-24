// Internal slide canvas, spatial surface layout, text-box, and search-highlight renderer for SlidesViewer (internal sibling — never export publicly).
import { Info } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { useIsomorphicLayoutEffect } from '../../adapters/index.js'
import { cx, sanitizeDomId } from '../../utils/index.js'
import type {
  ParsedSlide,
  SlideDecoration,
  SlideImage,
  SlideTable,
  SlideTextBox
} from './parser.js'
import {
  buildElementTransform,
  CustomPathsSvg,
  resolveShapeBorderRadius,
  resolveStrokeCssStyle,
  SpatialDecorationView
} from './SlideSvgRenderer.js'

export interface MatchCounter {
  current: number
}

export interface SlideCanvasProps {
  readonly slide: ParsedSlide
  readonly slideWidthPx: number
  readonly slideHeightPx: number
  readonly aspectRatio: number
  readonly canvasWidth?: number
  readonly imageUrls: ReadonlyMap<string, string>
  readonly findQuery: string
  readonly findCaseSensitive: boolean
  readonly activeMatchIndex?: number
  readonly slideLabel: (index: number, title: string) => string
  readonly unsupportedElementsNotice: (elements: readonly string[]) => string
  readonly unstyled: boolean
}

export interface SpatialSlideSurfaceProps {
  readonly slide: ParsedSlide
  readonly slideWidthPx: number
  readonly slideHeightPx: number
  readonly imageUrls: ReadonlyMap<string, string>
  readonly findQuery: string
  readonly findCaseSensitive: boolean
  readonly activeMatchIndex?: number
  readonly explicitWidth?: number
  readonly fallbackWidth: number
  readonly interactive: boolean
  readonly unsupportedElementsNotice?: (elements: readonly string[]) => string
  readonly unstyled: boolean
}

export type OrderedSpatialLayer =
  | {
      readonly kind: 'decoration'
      readonly z: number
      readonly order: number
      readonly item: SlideDecoration
    }
  | {
      readonly kind: 'image'
      readonly z: number
      readonly order: number
      readonly item: SlideImage
    }
  | {
      readonly kind: 'textBox'
      readonly z: number
      readonly order: number
      readonly item: SlideTextBox
    }
  | {
      readonly kind: 'table'
      readonly z: number
      readonly order: number
      readonly item: SlideTable
    }

interface SlideTextBoxViewProps {
  readonly box: SlideTextBox
  readonly findQuery: string
  readonly findCaseSensitive: boolean
  readonly matchCounter?: MatchCounter
  readonly activeMatchIndex?: number
  readonly unstyled: boolean
}

const LIGHT_SURFACE_INK = '#181a1f'
const DARK_SURFACE_INK = '#f8fafc'

export function SlideCanvas({
  slide,
  slideWidthPx,
  slideHeightPx,
  aspectRatio,
  canvasWidth,
  imageUrls,
  findQuery,
  findCaseSensitive,
  activeMatchIndex,
  slideLabel,
  unsupportedElementsNotice,
  unstyled
}: SlideCanvasProps): ReactNode {
  const spatial = hasSpatialElements(slide)
  const sizedWidth = canvasWidth !== undefined ? `${canvasWidth}px` : undefined

  if (spatial) {
    return (
      <article
        dir="ltr"
        aria-label={slideLabel(slide.index, slide.title)}
        data-slot="slides-canvas"
        data-slide-index={slide.index}
        data-spatial=""
        className={cx(!unstyled && 'kumi-slides-canvas') || undefined}
        style={{
          aspectRatio: String(aspectRatio),
          width: sizedWidth
        }}
      >
        <SpatialSlideSurface
          slide={slide}
          slideWidthPx={slideWidthPx}
          slideHeightPx={slideHeightPx}
          imageUrls={imageUrls}
          findQuery={findQuery}
          findCaseSensitive={findCaseSensitive}
          activeMatchIndex={activeMatchIndex}
          explicitWidth={canvasWidth}
          fallbackWidth={canvasWidth ?? 760}
          interactive
          unsupportedElementsNotice={unsupportedElementsNotice}
          unstyled={unstyled}
        />
      </article>
    )
  }

  const surfaceBg = slide.backgroundColor ?? '#FFFFFF'
  const surfaceInk = getContrastInkColor(surfaceBg, slide.backgroundGradient)
  const matchCounter: MatchCounter = { current: 0 }

  return (
    <article
      dir="ltr"
      aria-label={slideLabel(slide.index, slide.title)}
      data-slot="slides-canvas"
      data-slide-index={slide.index}
      data-custom-bg=""
      className={cx(!unstyled && 'kumi-slides-canvas') || undefined}
      style={{
        aspectRatio: String(aspectRatio),
        width: sizedWidth,
        backgroundColor: surfaceBg,
        backgroundImage: slide.backgroundGradient,
        color: surfaceInk
      }}
    >
      <div className={cx(!unstyled && 'kumi-slides-canvas-inner') || undefined}>
        {slide.textBoxes.map((box) => (
          <SlideTextBoxView
            key={box.id}
            box={box}
            findQuery={findQuery}
            findCaseSensitive={findCaseSensitive}
            matchCounter={matchCounter}
            activeMatchIndex={activeMatchIndex}
            unstyled={unstyled}
          />
        ))}

        {slide.images.length > 0 ? (
          <div className={cx(!unstyled && 'kumi-slides-images') || undefined}>
            {slide.images.map((img) => {
              const src = imageUrls.get(img.id)
              if (!src) return null
              return (
                <figure key={img.id} className={cx(!unstyled && 'kumi-slides-figure') || undefined}>
                  <img
                    src={src}
                    alt={img.alt ?? img.name}
                    draggable={false}
                    className={cx(!unstyled && 'kumi-slides-image') || undefined}
                  />
                </figure>
              )
            })}
          </div>
        ) : null}

        {slide.tables.map((table) => (
          <div key={table.id} className={cx(!unstyled && 'kumi-slides-table-wrap') || undefined}>
            <table className={cx(!unstyled && 'kumi-slides-table') || undefined}>
              <tbody>
                {table.rows.map((row, rowIdx) => (
                  <tr key={`${table.id}-r-${rowIdx}`}>
                    {row.map((cell, cellIdx) => {
                      const CellTag = rowIdx === 0 ? 'th' : 'td'
                      return (
                        <CellTag key={`${table.id}-r-${rowIdx}-c-${cellIdx}`}>
                          {renderHighlightedText(
                            cell.text,
                            findQuery,
                            findCaseSensitive,
                            unstyled,
                            matchCounter,
                            activeMatchIndex
                          )}
                        </CellTag>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

        {slide.unsupportedElements.length > 0 ? (
          <div
            role="note"
            data-slot="slides-omitted-notice"
            className={cx(!unstyled && 'kumi-slides-notice') || undefined}
          >
            <Info size={14} aria-hidden="true" />
            <span>{unsupportedElementsNotice(slide.unsupportedElements)}</span>
          </div>
        ) : null}
      </div>
    </article>
  )
}

export function SpatialSlideSurface({
  slide,
  slideWidthPx,
  slideHeightPx,
  imageUrls,
  findQuery,
  findCaseSensitive,
  activeMatchIndex,
  explicitWidth,
  fallbackWidth,
  interactive,
  unsupportedElementsNotice,
  unstyled
}: SpatialSlideSurfaceProps): ReactNode {
  const svgIdPrefix = sanitizeDomId('kumi-slide', useId())
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const [measuredWidth, setMeasuredWidth] = useState(fallbackWidth)

  useIsomorphicLayoutEffect(() => {
    if (explicitWidth !== undefined && explicitWidth > 0) {
      return
    }
    const node = viewportRef.current
    if (!node) return
    const sync = () => {
      if (node.clientWidth > 0) {
        setMeasuredWidth((prev) => (prev === node.clientWidth ? prev : node.clientWidth))
      }
    }
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(sync)
    observer.observe(node)
    return () => {
      observer.disconnect()
    }
  }, [explicitWidth])

  const effectiveWidth =
    explicitWidth !== undefined && explicitWidth > 0 ? explicitWidth : measuredWidth
  const scale = slideWidthPx > 0 ? effectiveWidth / slideWidthPx : 1
  const surfaceBg = slide.backgroundColor ?? '#FFFFFF'
  const surfaceInk = getContrastInkColor(surfaceBg, slide.backgroundGradient)
  const bgImgSrc = slide.backgroundImage ? imageUrls.get(slide.backgroundImage.id) : undefined
  const matchCounter: MatchCounter = { current: 0 }

  const boundedTextBoxes = slide.textBoxes.filter((box) => box.bounds !== undefined)
  const unboundedTextBoxes = slide.textBoxes.filter((box) => box.bounds === undefined)
  const boundedImages = slide.images.filter((img) => img.bounds !== undefined)
  const unboundedImages = slide.images.filter((img) => img.bounds === undefined)
  const boundedTables = slide.tables.filter((tbl) => tbl.bounds !== undefined)
  const unboundedTables = slide.tables.filter((tbl) => tbl.bounds === undefined)

  const spatialLayers = buildOrderedSpatialLayers(
    slide.decorations ?? [],
    boundedImages,
    boundedTextBoxes,
    boundedTables
  )

  const hasFallbackFlow =
    unboundedTextBoxes.length > 0 || unboundedImages.length > 0 || unboundedTables.length > 0
  const showOmittedNotice =
    interactive && slide.unsupportedElements.length > 0 && unsupportedElementsNotice !== undefined

  let maxPositionedBottom = 0
  for (const box of boundedTextBoxes) {
    if (box.bounds) {
      maxPositionedBottom = Math.max(maxPositionedBottom, box.bounds.y + box.bounds.height)
    }
  }
  for (const img of boundedImages) {
    if (img.bounds) {
      maxPositionedBottom = Math.max(maxPositionedBottom, img.bounds.y + img.bounds.height)
    }
  }
  for (const tbl of boundedTables) {
    if (tbl.bounds) {
      maxPositionedBottom = Math.max(maxPositionedBottom, tbl.bounds.y + tbl.bounds.height)
    }
  }
  const fallbackTop =
    maxPositionedBottom > 0
      ? Math.min(maxPositionedBottom + 16, Math.round(slideHeightPx * 0.5))
      : 28

  return (
    <div
      ref={viewportRef}
      dir="ltr"
      data-slot="slides-spatial-viewport"
      className={cx(!unstyled && 'kumi-slides-spatial-viewport') || undefined}
    >
      <div
        data-slot="slides-spatial-surface"
        className={cx(!unstyled && 'kumi-slides-spatial-surface') || undefined}
        style={{
          width: `${slideWidthPx}px`,
          height: `${slideHeightPx}px`,
          transform: `scale(${scale})`,
          backgroundColor: surfaceBg,
          backgroundImage: slide.backgroundGradient,
          color: surfaceInk,
          pointerEvents: interactive ? 'auto' : 'none',
          userSelect: interactive ? 'text' : 'none'
        }}
      >
        {bgImgSrc && slide.backgroundImage ? (
          slide.backgroundImage.mode === 'tile' ? (
            <div
              aria-hidden="true"
              data-slot="slides-bg-image"
              className={cx(!unstyled && 'kumi-slides-bg-tile') || undefined}
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                backgroundImage: `url("${bgImgSrc}")`,
                backgroundRepeat: 'repeat',
                backgroundSize: 'auto'
              }}
            />
          ) : (
            <img
              src={bgImgSrc}
              alt=""
              aria-hidden="true"
              draggable={false}
              data-slot="slides-bg-image"
              className={cx(!unstyled && 'kumi-slides-bg-image') || undefined}
              style={
                unstyled
                  ? {
                      position: 'absolute',
                      inset: 0,
                      width: '100%',
                      height: '100%',
                      objectFit: 'fill',
                      pointerEvents: 'none',
                      userSelect: 'none'
                    }
                  : undefined
              }
            />
          )
        ) : null}

        {spatialLayers.map((layer, layerIdx) => {
          switch (layer.kind) {
            case 'decoration':
              return (
                <SpatialDecorationView
                  key={layer.item.id}
                  decoration={layer.item}
                  imageUrl={layer.item.imageId ? imageUrls.get(layer.item.imageId) : undefined}
                  svgIdPrefix={`${svgIdPrefix}-d${layerIdx}`}
                  unstyled={unstyled}
                />
              )
            case 'image': {
              const img = layer.item
              if (!img.bounds) return null
              const src = imageUrls.get(img.id)
              if (!src) return null
              const imgTransform = buildElementTransform(img.rotationDeg, img.flipH, img.flipV)
              return (
                <img
                  key={img.id}
                  src={src}
                  alt={img.alt ?? img.name}
                  draggable={false}
                  className={cx(!unstyled && 'kumi-slides-spatial-image') || undefined}
                  style={{
                    position: unstyled ? 'absolute' : undefined,
                    display: unstyled ? 'block' : undefined,
                    left: `${img.bounds.x}px`,
                    top: `${img.bounds.y}px`,
                    width: `${img.bounds.width}px`,
                    height: `${img.bounds.height}px`,
                    transform: imgTransform,
                    transformOrigin: imgTransform ? 'center center' : undefined
                  }}
                />
              )
            }
            case 'textBox': {
              const box = layer.item
              if (!box.bounds) return null
              const hasCustomPaths = Boolean(box.customPaths && box.customPaths.length > 0)
              const boxTransform = buildElementTransform(box.rotationDeg, box.flipH, box.flipV)
              const borderRadius = resolveShapeBorderRadius(box.presetGeometry, box.radiusPx)
              const justifyContent =
                box.verticalAlign === 'middle'
                  ? 'center'
                  : box.verticalAlign === 'bottom'
                    ? 'flex-end'
                    : 'flex-start'
              return (
                <div
                  key={box.id}
                  className={cx(!unstyled && 'kumi-slides-spatial-box') || undefined}
                  style={{
                    position: unstyled ? 'absolute' : undefined,
                    left: `${box.bounds.x}px`,
                    top: `${box.bounds.y}px`,
                    width: `${box.bounds.width}px`,
                    height: `${box.bounds.height}px`,
                    justifyContent,
                    backgroundColor: hasCustomPaths ? undefined : box.fill,
                    backgroundImage: hasCustomPaths ? undefined : box.fillGradient,
                    color:
                      box.fill || box.fillGradient
                        ? getContrastInkColor(box.fill ?? surfaceBg, box.fillGradient)
                        : undefined,
                    border:
                      !hasCustomPaths && box.stroke
                        ? `${box.strokeWidthPx ?? 1}px ${resolveStrokeCssStyle(box.strokeDash)} ${box.stroke}`
                        : undefined,
                    borderRadius: hasCustomPaths ? undefined : borderRadius,
                    transform: boxTransform,
                    transformOrigin: boxTransform ? 'center center' : undefined
                  }}
                >
                  {hasCustomPaths && box.customPaths ? (
                    <CustomPathsSvg
                      paths={box.customPaths}
                      bounds={box.bounds}
                      fill={box.fill}
                      fillGradient={box.fillGradient}
                      stroke={box.stroke}
                      strokeWidthPx={box.strokeWidthPx}
                      strokeDash={box.strokeDash}
                      svgIdPrefix={`${svgIdPrefix}-tb${layerIdx}`}
                      unstyled={unstyled}
                    />
                  ) : null}
                  {box.paragraphs.map((para, idx) => (
                    <p
                      key={`${box.id}-sp-${idx}`}
                      data-bullet={para.bullet ? '' : undefined}
                      className={
                        cx(
                          !unstyled && 'kumi-slides-spatial-paragraph',
                          !unstyled && para.bullet && 'kumi-slides-spatial-paragraph-bullet'
                        ) || undefined
                      }
                      style={{
                        position: hasCustomPaths ? 'relative' : undefined,
                        textAlign: para.align,
                        paddingInlineStart: para.level ? `${para.level * 18}px` : undefined
                      }}
                    >
                      {para.bullet ? (
                        <span
                          aria-hidden="true"
                          className={cx(!unstyled && 'kumi-slides-bullet-dot') || undefined}
                        >
                          •
                        </span>
                      ) : null}
                      <span>
                        {renderParagraphRuns(
                          para.runs,
                          findQuery,
                          findCaseSensitive,
                          unstyled,
                          matchCounter,
                          activeMatchIndex
                        )}
                      </span>
                    </p>
                  ))}
                </div>
              )
            }
            case 'table': {
              const table = layer.item
              if (!table.bounds) return null
              return (
                <div
                  key={table.id}
                  className={cx(!unstyled && 'kumi-slides-spatial-table-box') || undefined}
                  style={{
                    position: unstyled ? 'absolute' : undefined,
                    left: `${table.bounds.x}px`,
                    top: `${table.bounds.y}px`,
                    width: `${table.bounds.width}px`,
                    height: `${table.bounds.height}px`
                  }}
                >
                  <table className={cx(!unstyled && 'kumi-slides-table') || undefined}>
                    <tbody>
                      {table.rows.map((row, rowIdx) => (
                        <tr key={`${table.id}-r-${rowIdx}`}>
                          {row.map((cell, cellIdx) => {
                            const CellTag = rowIdx === 0 ? 'th' : 'td'
                            return (
                              <CellTag key={`${table.id}-r-${rowIdx}-c-${cellIdx}`}>
                                {renderHighlightedText(
                                  cell.text,
                                  findQuery,
                                  findCaseSensitive,
                                  unstyled,
                                  matchCounter,
                                  activeMatchIndex
                                )}
                              </CellTag>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            }
          }
        })}
        {hasFallbackFlow ? (
          <div
            data-slot="slides-spatial-fallback"
            className={cx(!unstyled && 'kumi-slides-spatial-fallback') || undefined}
            style={{
              top: `${fallbackTop}px`,
              bottom: showOmittedNotice ? '52px' : '20px',
              overflow: interactive ? 'auto' : 'hidden'
            }}
          >
            {unboundedTextBoxes.map((box) => (
              <SlideTextBoxView
                key={box.id}
                box={box}
                findQuery={findQuery}
                findCaseSensitive={findCaseSensitive}
                matchCounter={matchCounter}
                activeMatchIndex={activeMatchIndex}
                unstyled={unstyled}
              />
            ))}
            {unboundedImages.length > 0 ? (
              <div className={cx(!unstyled && 'kumi-slides-images') || undefined}>
                {unboundedImages.map((img) => {
                  const src = imageUrls.get(img.id)
                  if (!src) return null
                  return (
                    <figure
                      key={img.id}
                      className={cx(!unstyled && 'kumi-slides-figure') || undefined}
                    >
                      <img
                        src={src}
                        alt={img.alt ?? img.name}
                        draggable={false}
                        className={cx(!unstyled && 'kumi-slides-image') || undefined}
                      />
                    </figure>
                  )
                })}
              </div>
            ) : null}
            {unboundedTables.map((table) => (
              <div
                key={table.id}
                className={cx(!unstyled && 'kumi-slides-table-wrap') || undefined}
              >
                <table className={cx(!unstyled && 'kumi-slides-table') || undefined}>
                  <tbody>
                    {table.rows.map((row, rowIdx) => (
                      <tr key={`${table.id}-r-${rowIdx}`}>
                        {row.map((cell, cellIdx) => {
                          const CellTag = rowIdx === 0 ? 'th' : 'td'
                          return (
                            <CellTag key={`${table.id}-r-${rowIdx}-c-${cellIdx}`}>
                              {renderHighlightedText(
                                cell.text,
                                findQuery,
                                findCaseSensitive,
                                unstyled,
                                matchCounter,
                                activeMatchIndex
                              )}
                            </CellTag>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        ) : null}
        {showOmittedNotice ? (
          <div
            role="note"
            data-slot="slides-omitted-notice"
            className={
              cx(!unstyled && 'kumi-slides-notice', !unstyled && 'kumi-slides-spatial-notice') ||
              undefined
            }
          >
            <Info size={14} aria-hidden="true" />
            <span>{unsupportedElementsNotice(slide.unsupportedElements)}</span>
          </div>
        ) : null}
      </div>
    </div>
  )
}

export function hasSpatialElements(slide: ParsedSlide): boolean {
  return (
    slide.backgroundImage !== undefined ||
    slide.backgroundGradient !== undefined ||
    slide.textBoxes.some((box) => box.bounds !== undefined) ||
    slide.images.some((img) => img.bounds !== undefined) ||
    slide.tables.some((tbl) => tbl.bounds !== undefined) ||
    Boolean(slide.decorations && slide.decorations.length > 0)
  )
}

export function buildOrderedSpatialLayers(
  decorations: readonly SlideDecoration[],
  images: readonly SlideImage[],
  textBoxes: readonly SlideTextBox[],
  tables: readonly SlideTable[]
): readonly OrderedSpatialLayer[] {
  const layers: OrderedSpatialLayer[] = []
  let hasExplicitZ = false
  let order = 0

  for (const item of decorations) {
    if (item.zOrder !== undefined) hasExplicitZ = true
    layers.push({ kind: 'decoration', z: item.zOrder ?? order, order, item })
    order += 1
  }
  for (const item of images) {
    if (item.zOrder !== undefined) hasExplicitZ = true
    layers.push({ kind: 'image', z: item.zOrder ?? 100_000 + order, order, item })
    order += 1
  }
  for (const item of textBoxes) {
    if (item.zOrder !== undefined) hasExplicitZ = true
    layers.push({ kind: 'textBox', z: item.zOrder ?? 200_000 + order, order, item })
    order += 1
  }
  for (const item of tables) {
    if (item.zOrder !== undefined) hasExplicitZ = true
    layers.push({ kind: 'table', z: item.zOrder ?? 300_000 + order, order, item })
    order += 1
  }

  if (hasExplicitZ) {
    layers.sort((a, b) => (a.z !== b.z ? a.z - b.z : a.order - b.order))
  }
  return layers
}

export function renderHighlightedText(
  text: string,
  query: string,
  caseSensitive: boolean,
  unstyled: boolean,
  matchCounter?: MatchCounter,
  activeMatchIndex?: number
): ReactNode {
  if (query.length === 0 || text.length === 0) {
    return text
  }
  const haystack = caseSensitive ? text : text.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()
  const parts: ReactNode[] = []
  let pos = 0
  let matchIdx = 0

  while (pos < text.length) {
    const idx = haystack.indexOf(needle, pos)
    if (idx === -1) {
      parts.push(text.slice(pos))
      break
    }
    if (idx > pos) {
      parts.push(text.slice(pos, idx))
    }
    const globalLocalIdx = matchCounter ? matchCounter.current : -1
    if (matchCounter) {
      matchCounter.current += 1
    }
    const isActive = activeMatchIndex !== undefined && globalLocalIdx === activeMatchIndex
    parts.push(
      <mark
        key={`m-${matchIdx}`}
        data-active={isActive ? '' : undefined}
        className={cx(!unstyled && 'kumi-slides-highlight') || undefined}
      >
        {text.slice(idx, idx + query.length)}
      </mark>
    )
    matchIdx += 1
    pos = idx + query.length
  }

  return parts.length > 0 ? parts : text
}

export function resolveEffectiveDirection(
  el: HTMLElement | null,
  contextDir: 'ltr' | 'rtl'
): 'ltr' | 'rtl' {
  if (el && typeof getComputedStyle === 'function') {
    const computed = getComputedStyle(el).direction
    if (computed === 'rtl') return 'rtl'
    const closestDir = el.closest('[dir]')?.getAttribute('dir')?.toLowerCase()
    if (closestDir === 'rtl') return 'rtl'
    if (closestDir === 'ltr') return 'ltr'
  }
  return contextDir
}

function SlideTextBoxView({
  box,
  findQuery,
  findCaseSensitive,
  matchCounter,
  activeMatchIndex,
  unstyled
}: SlideTextBoxViewProps): ReactNode {
  if (box.kind === 'title') {
    return (
      <div className={cx(!unstyled && 'kumi-slides-textbox-title') || undefined}>
        {box.paragraphs.map((para, idx) => (
          <h2
            key={`${box.id}-p-${idx}`}
            className={cx(!unstyled && 'kumi-slides-title') || undefined}
          >
            {renderParagraphRuns(
              para.runs,
              findQuery,
              findCaseSensitive,
              unstyled,
              matchCounter,
              activeMatchIndex
            )}
          </h2>
        ))}
      </div>
    )
  }

  if (box.kind === 'subtitle') {
    return (
      <div className={cx(!unstyled && 'kumi-slides-textbox-subtitle') || undefined}>
        {box.paragraphs.map((para, idx) => (
          <h3
            key={`${box.id}-p-${idx}`}
            className={cx(!unstyled && 'kumi-slides-subtitle') || undefined}
          >
            {renderParagraphRuns(
              para.runs,
              findQuery,
              findCaseSensitive,
              unstyled,
              matchCounter,
              activeMatchIndex
            )}
          </h3>
        ))}
      </div>
    )
  }

  return (
    <div className={cx(!unstyled && 'kumi-slides-textbox-body') || undefined}>
      {box.paragraphs.map((para, idx) => (
        <p
          key={`${box.id}-p-${idx}`}
          data-bullet={para.bullet ? '' : undefined}
          className={
            cx(
              !unstyled && 'kumi-slides-paragraph',
              !unstyled && para.bullet && 'kumi-slides-paragraph-bullet'
            ) || undefined
          }
          style={para.level ? { paddingInlineStart: `${para.level * 18}px` } : undefined}
        >
          {para.bullet ? (
            <span
              aria-hidden="true"
              className={cx(!unstyled && 'kumi-slides-bullet-dot') || undefined}
            >
              •
            </span>
          ) : null}
          <span>
            {renderParagraphRuns(
              para.runs,
              findQuery,
              findCaseSensitive,
              unstyled,
              matchCounter,
              activeMatchIndex
            )}
          </span>
        </p>
      ))}
    </div>
  )
}

function renderParagraphRuns(
  runs: readonly {
    readonly text: string
    readonly bold?: boolean
    readonly italic?: boolean
    readonly underline?: boolean
    readonly color?: string
    readonly fontSizePx?: number
  }[],
  findQuery: string,
  caseSensitive: boolean,
  unstyled: boolean,
  matchCounter?: MatchCounter,
  activeMatchIndex?: number
): ReactNode {
  return runs.map((run, idx) => {
    if (run.text === '\n') {
      return <br key={`br-${idx}`} />
    }
    const content = renderHighlightedText(
      run.text,
      findQuery,
      caseSensitive,
      unstyled,
      matchCounter,
      activeMatchIndex
    )
    const style =
      run.bold || run.italic || run.underline || run.color || run.fontSizePx
        ? {
            fontWeight: run.bold ? 600 : undefined,
            fontStyle: run.italic ? 'italic' : undefined,
            textDecoration: run.underline ? 'underline' : undefined,
            color: run.color,
            fontSize: run.fontSizePx ? `${run.fontSizePx}px` : undefined
          }
        : undefined
    return (
      <span key={`run-${idx}`} style={style}>
        {content}
      </span>
    )
  })
}

const COLOR_HEX_RE = /#([0-9a-fA-F]{6})/
const COLOR_RGBA_RE =
  /rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([0-9]*\.?[0-9]+))?\s*\)/i

function getContrastInkColor(backgroundColor: string, backgroundGradient?: string): string {
  const sample = backgroundGradient ?? backgroundColor
  const rgb = parseRgbChannelsForContrast(sample) ?? parseRgbChannelsForContrast(backgroundColor)
  if (!rgb) {
    return LIGHT_SURFACE_INK
  }
  const luminance =
    0.2126 * srgbChannelToLinear(rgb.r) +
    0.7152 * srgbChannelToLinear(rgb.g) +
    0.0722 * srgbChannelToLinear(rgb.b)
  return luminance < 0.4 ? DARK_SURFACE_INK : LIGHT_SURFACE_INK
}

function parseRgbChannelsForContrast(
  raw: string
): { readonly r: number; readonly g: number; readonly b: number } | null {
  const rgbaMatch = COLOR_RGBA_RE.exec(raw)
  if (rgbaMatch) {
    const r = Number.parseInt(rgbaMatch[1] ?? '255', 10) / 255
    const g = Number.parseInt(rgbaMatch[2] ?? '255', 10) / 255
    const b = Number.parseInt(rgbaMatch[3] ?? '255', 10) / 255
    const a = rgbaMatch[4] !== undefined ? Number.parseFloat(rgbaMatch[4]) : 1
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || !Number.isFinite(a)) {
      return null
    }
    const alpha = Math.min(1, Math.max(0, a))
    return {
      r: r * alpha + (1 - alpha),
      g: g * alpha + (1 - alpha),
      b: b * alpha + (1 - alpha)
    }
  }
  const hexMatch = COLOR_HEX_RE.exec(raw)
  if (hexMatch?.[1]) {
    const hex = hexMatch[1]
    return {
      r: Number.parseInt(hex.slice(0, 2), 16) / 255,
      g: Number.parseInt(hex.slice(2, 4), 16) / 255,
      b: Number.parseInt(hex.slice(4, 6), 16) / 255
    }
  }
  return null
}

function srgbChannelToLinear(channel: number): number {
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}
