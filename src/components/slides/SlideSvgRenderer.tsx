// Internal SVG custom-shape, preset polygon/line, and decoration renderer for SlidesViewer (internal sibling — never export publicly).
import type { ReactNode } from 'react'
import { cx } from '../../utils/index.js'
import type { SlideBounds, SlideCustomPath, SlideDecoration } from './parser.js'

export interface SpatialDecorationViewProps {
  readonly decoration: SlideDecoration
  readonly imageUrl?: string
  readonly svgIdPrefix: string
  readonly unstyled: boolean
}

export interface CustomPathsSvgProps {
  readonly paths: readonly SlideCustomPath[]
  readonly bounds: SlideBounds
  readonly fill?: string
  readonly fillGradient?: string
  readonly imageUrl?: string
  readonly imageMode?: 'stretch' | 'tile'
  readonly stroke?: string
  readonly strokeWidthPx?: number
  readonly strokeDash?: 'solid' | 'dash' | 'dot'
  readonly svgIdPrefix: string
  readonly unstyled: boolean
}

interface ParsedSvgGradient {
  readonly radial: boolean
  readonly x1: string
  readonly y1: string
  readonly x2: string
  readonly y2: string
  readonly stops: readonly { readonly color: string; readonly offset: number }[]
}

const PRESET_SVG_POLYGONS: Readonly<Record<string, string>> = {
  triangle: '50,0 100,100 0,100',
  rtTriangle: '0,0 100,100 0,100',
  diamond: '50,0 100,50 50,100 0,50',
  rightArrow: '0,25 65,25 65,0 100,50 65,100 65,75 0,75',
  leftArrow: '100,25 35,25 35,0 0,50 35,100 35,75 100,75',
  upArrow: '50,0 100,35 75,35 75,100 25,100 25,35 0,35',
  downArrow: '25,0 75,0 75,65 100,65 50,100 0,65 25,65',
  pentagon: '50,0 100,38 81,100 19,100 0,38',
  hexagon: '25,0 75,0 100,50 75,100 25,100 0,50',
  chevron: '0,0 75,0 100,50 75,100 0,100 25,50'
}

export function SpatialDecorationView({
  decoration,
  imageUrl,
  svgIdPrefix,
  unstyled
}: SpatialDecorationViewProps): ReactNode {
  const { bounds } = decoration
  const transform = buildElementTransform(
    decoration.rotationDeg,
    decoration.flipH,
    decoration.flipV
  )

  if (decoration.customPaths && decoration.customPaths.length > 0) {
    return (
      <div
        aria-hidden="true"
        data-slot="slides-custom-shape"
        className={cx(!unstyled && 'kumi-slides-decoration') || undefined}
        style={{
          position: 'absolute',
          left: `${bounds.x}px`,
          top: `${bounds.y}px`,
          width: `${bounds.width}px`,
          height: `${bounds.height}px`,
          pointerEvents: 'none',
          transform,
          transformOrigin: transform ? 'center center' : undefined
        }}
      >
        <CustomPathsSvg
          paths={decoration.customPaths}
          bounds={bounds}
          fill={decoration.fill}
          fillGradient={decoration.fillGradient}
          imageUrl={imageUrl}
          imageMode={decoration.imageMode}
          stroke={decoration.stroke}
          strokeWidthPx={decoration.strokeWidthPx}
          strokeDash={decoration.strokeDash}
          svgIdPrefix={svgIdPrefix}
          unstyled={unstyled}
        />
      </div>
    )
  }

  const preset = decoration.presetGeometry
  if (preset === 'line' || preset === 'straightConnector1') {
    const strokeW = decoration.strokeWidthPx ?? 1.5
    const minDim = Math.max(strokeW * 2, 6)
    const boxW = Math.max(minDim, bounds.width)
    const boxH = Math.max(minDim, bounds.height)
    const padX = bounds.width < minDim ? (minDim - bounds.width) / 2 : 0
    const padY = bounds.height < minDim ? (minDim - bounds.height) / 2 : 0
    const x1 = padX
    const y1 = padY
    const x2 = padX + bounds.width
    const y2 = padY + bounds.height
    return (
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${boxW} ${boxH}`}
        className={cx(!unstyled && 'kumi-slides-custom-svg') || undefined}
        style={{
          position: 'absolute',
          left: `${bounds.x - padX}px`,
          top: `${bounds.y - padY}px`,
          width: `${boxW}px`,
          height: `${boxH}px`,
          overflow: 'visible',
          pointerEvents: 'none',
          transform,
          transformOrigin: transform ? 'center center' : undefined
        }}
      >
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={decoration.stroke ?? decoration.fill ?? 'currentColor'}
          strokeWidth={strokeW}
          strokeDasharray={resolveSvgDashArray(decoration.strokeDash, strokeW)}
        />
      </svg>
    )
  }

  const polygonPoints =
    preset && Object.hasOwn(PRESET_SVG_POLYGONS, preset) ? PRESET_SVG_POLYGONS[preset] : undefined
  if (polygonPoints) {
    const strokeW = decoration.strokeWidthPx ?? 1
    const scaleFactor = Math.sqrt(
      (100 / Math.max(1, bounds.width)) * (100 / Math.max(1, bounds.height))
    )
    const scaledStroke = strokeW * scaleFactor
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className={cx(!unstyled && 'kumi-slides-custom-svg') || undefined}
        style={{
          position: 'absolute',
          left: `${bounds.x}px`,
          top: `${bounds.y}px`,
          width: `${bounds.width}px`,
          height: `${bounds.height}px`,
          overflow: 'visible',
          pointerEvents: 'none',
          transform,
          transformOrigin: transform ? 'center center' : undefined
        }}
      >
        <polygon
          points={polygonPoints}
          fill={decoration.fill ?? 'none'}
          stroke={decoration.stroke}
          strokeWidth={decoration.stroke ? scaledStroke : undefined}
          strokeDasharray={
            decoration.stroke ? resolveSvgDashArray(decoration.strokeDash, scaledStroke) : undefined
          }
        />
      </svg>
    )
  }

  const borderRadius = resolveShapeBorderRadius(preset, decoration.radiusPx)
  const tileBg =
    imageUrl && decoration.imageMode === 'tile' ? `url("${imageUrl}")` : decoration.fillGradient

  return (
    <div
      aria-hidden="true"
      className={cx(!unstyled && 'kumi-slides-decoration') || undefined}
      style={{
        position: 'absolute',
        left: `${bounds.x}px`,
        top: `${bounds.y}px`,
        width: `${bounds.width}px`,
        height: `${bounds.height}px`,
        boxSizing: 'border-box',
        backgroundColor: decoration.fill,
        backgroundImage: tileBg,
        backgroundRepeat: imageUrl && decoration.imageMode === 'tile' ? 'repeat' : undefined,
        border: decoration.stroke
          ? `${decoration.strokeWidthPx ?? 1}px ${resolveStrokeCssStyle(decoration.strokeDash)} ${decoration.stroke}`
          : undefined,
        borderRadius,
        overflow: imageUrl ? 'hidden' : undefined,
        pointerEvents: 'none',
        transform,
        transformOrigin: transform ? 'center center' : undefined
      }}
    >
      {imageUrl && decoration.imageMode !== 'tile' ? (
        <img
          src={imageUrl}
          alt=""
          aria-hidden="true"
          draggable={false}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'fill',
            display: 'block'
          }}
        />
      ) : null}
    </div>
  )
}

export function CustomPathsSvg({
  paths,
  bounds,
  fill,
  fillGradient,
  imageUrl,
  stroke,
  strokeWidthPx,
  strokeDash,
  svgIdPrefix,
  unstyled
}: CustomPathsSvgProps): ReactNode {
  const parsedGradient = fillGradient ? parseCssGradientForSvg(fillGradient) : null

  return (
    <>
      {paths.map((pathItem, idx) => {
        const w = Math.max(1, pathItem.width)
        const h = Math.max(1, pathItem.height)
        const paintId = `${svgIdPrefix}-p${idx}`
        const strokeScale = Math.sqrt(
          (w / Math.max(1, bounds.width)) * (h / Math.max(1, bounds.height))
        )
        const scaledStrokeWidth = (strokeWidthPx ?? 1) * strokeScale
        const hasStroke = Boolean(stroke && pathItem.stroke !== false)

        let pathFill = 'none'
        let defsNode: ReactNode = null

        if (pathItem.fillMode !== 'none') {
          if (imageUrl) {
            pathFill = `url(#${paintId})`
            defsNode = (
              <defs>
                <pattern id={paintId} patternUnits="userSpaceOnUse" width={w} height={h}>
                  <image href={imageUrl} width={w} height={h} preserveAspectRatio="none" />
                </pattern>
              </defs>
            )
          } else if (parsedGradient) {
            pathFill = `url(#${paintId})`
            defsNode = (
              <defs>
                {parsedGradient.radial ? (
                  <radialGradient id={paintId} cx="50%" cy="50%" r="50%">
                    {parsedGradient.stops.map((stop, sIdx) => (
                      <stop key={sIdx} offset={`${stop.offset}%`} stopColor={stop.color} />
                    ))}
                  </radialGradient>
                ) : (
                  <linearGradient
                    id={paintId}
                    x1={parsedGradient.x1}
                    y1={parsedGradient.y1}
                    x2={parsedGradient.x2}
                    y2={parsedGradient.y2}
                  >
                    {parsedGradient.stops.map((stop, sIdx) => (
                      <stop key={sIdx} offset={`${stop.offset}%`} stopColor={stop.color} />
                    ))}
                  </linearGradient>
                )}
              </defs>
            )
          } else if (fill) {
            pathFill = fill
          }
        }

        return (
          <svg
            key={paintId}
            aria-hidden="true"
            viewBox={`0 0 ${w} ${h}`}
            preserveAspectRatio="none"
            className={cx(!unstyled && 'kumi-slides-custom-svg') || undefined}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              overflow: 'visible',
              display: 'block',
              pointerEvents: 'none'
            }}
          >
            {defsNode}
            <path
              d={pathItem.d}
              fill={pathFill}
              stroke={hasStroke ? stroke : undefined}
              strokeWidth={hasStroke ? scaledStrokeWidth : undefined}
              strokeDasharray={
                hasStroke ? resolveSvgDashArray(strokeDash, scaledStrokeWidth) : undefined
              }
            />
          </svg>
        )
      })}
    </>
  )
}

export function buildElementTransform(
  rotationDeg?: number,
  flipH?: boolean,
  flipV?: boolean
): string | undefined {
  const parts: string[] = []
  if (rotationDeg && rotationDeg !== 0) {
    parts.push(`rotate(${rotationDeg}deg)`)
  }
  if (flipH) {
    parts.push('scaleX(-1)')
  }
  if (flipV) {
    parts.push('scaleY(-1)')
  }
  return parts.length > 0 ? parts.join(' ') : undefined
}

export function resolveShapeBorderRadius(preset?: string, radiusPx?: number): string | undefined {
  if (preset === 'ellipse') return '50%'
  return radiusPx !== undefined ? `${radiusPx}px` : undefined
}

export function resolveStrokeCssStyle(dash?: 'solid' | 'dash' | 'dot'): string {
  if (dash === 'dash') return 'dashed'
  if (dash === 'dot') return 'dotted'
  return 'solid'
}

export function resolveSvgDashArray(
  dash: 'solid' | 'dash' | 'dot' | undefined,
  strokeWidth: number
): string | undefined {
  if (dash === 'dash') return `${strokeWidth * 4} ${strokeWidth * 2.5}`
  if (dash === 'dot') return `${strokeWidth * 1.5} ${strokeWidth * 2}`
  return undefined
}

const LINEAR_GRAD_RE = /^linear-gradient\(\s*([+-]?\d*\.?\d+)deg\s*,\s*(.+)\)$/i
const RADIAL_GRAD_RE = /^radial-gradient\(\s*circle\s*,\s*(.+)\)$/i
const GRAD_STOP_RE = /(#[0-9a-fA-F]{6}|rgba?\([^)]+\))\s+([+-]?\d*\.?\d+)%/g

function parseCssGradientForSvg(css: string): ParsedSvgGradient | null {
  const trimmed = css.trim()
  const radMatch = RADIAL_GRAD_RE.exec(trimmed)
  const linMatch = LINEAR_GRAD_RE.exec(trimmed)
  const stopStr = radMatch?.[1] ?? linMatch?.[2]
  if (!stopStr) return null

  const stops: Array<{ readonly color: string; readonly offset: number }> = []
  GRAD_STOP_RE.lastIndex = 0
  let match: RegExpExecArray | null = null
  while ((match = GRAD_STOP_RE.exec(stopStr)) !== null) {
    const color = match[1]
    const offset = Number.parseFloat(match[2] ?? '0')
    if (color && Number.isFinite(offset)) {
      stops.push({ color, offset })
    }
  }
  if (stops.length === 0) return null

  if (radMatch) {
    return { radial: true, x1: '0%', y1: '0%', x2: '100%', y2: '100%', stops }
  }

  const deg = Number.parseFloat(linMatch?.[1] ?? '180')
  const rad = ((deg - 90) * Math.PI) / 180
  const dx = Math.cos(rad)
  const dy = Math.sin(rad)
  const x1 = `${Math.round((50 - dx * 50) * 10) / 10}%`
  const y1 = `${Math.round((50 - dy * 50) * 10) / 10}%`
  const x2 = `${Math.round((50 + dx * 50) * 10) / 10}%`
  const y2 = `${Math.round((50 + dy * 50) * 10) / 10}%`
  return { radial: false, x1, y1, x2, y2, stops }
}
