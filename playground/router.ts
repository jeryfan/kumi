// Hash-based multi-workspace router for Kumi Playground (GitHub Pages compatible, playground-only).
import { useCallback, useEffect, useState } from 'react'

export type PlaygroundRouteId = 'task-view' | 'ide' | 'dealroom' | 'docs' | 'im' | 'settings'

export type WorkspaceAppRouteId = Exclude<PlaygroundRouteId, 'task-view'>

export interface WorkspaceAppMeta {
  readonly id: WorkspaceAppRouteId
  readonly path: string
  readonly name: string
  readonly tagline: string
  readonly badge: string
}

export const WORKSPACE_APPS: readonly WorkspaceAppMeta[] = [
  {
    id: 'ide',
    path: '#/ide',
    name: 'Code Studio',
    tagline: 'Multi-pane engineering repository with split source, Mermaid flows, and notebooks.',
    badge: 'kumi-core · main'
  },
  {
    id: 'dealroom',
    path: '#/dealroom',
    name: 'Deal Room',
    tagline:
      'Side-by-side pitch decks, financial sheets, PDF specs, DOCX memos, and ZIP drill-down.',
    badge: '6 artifacts · Compare'
  },
  {
    id: 'docs',
    path: '#/docs',
    name: 'Knowledge Browser',
    tagline: 'Full-page multi-tab team hub with pinned OKR home, live notes, and scrollable tabs.',
    badge: 'Full-page tabs'
  },
  {
    id: 'im',
    path: '#/im',
    name: 'Team Chat',
    tagline: 'Desktop messaging with floating multi-tab file sub-window and resizable group notes.',
    badge: 'Pop-out reader'
  },
  {
    id: 'settings',
    path: '#/settings',
    name: 'Appearance',
    tagline:
      'System-wide Tender Silk presets, custom hex accent picker, polarity, density, and RTL.',
    badge: 'Live themes'
  }
] as const

const HASH_TO_ROUTE: Readonly<Record<string, PlaygroundRouteId>> = {
  '': 'task-view',
  '/': 'task-view',
  '/ide': 'ide',
  '/dealroom': 'dealroom',
  '/docs': 'docs',
  '/im': 'im',
  '/settings': 'settings'
}

export function routeToHash(route: PlaygroundRouteId): string {
  return route === 'task-view' ? '#/' : `#/${route}`
}

export function parseHashRoute(hash: string): PlaygroundRouteId {
  const normalized = hash.replace(/^#/, '').split('?')[0]?.replace(/\/+$/, '') ?? ''
  if (normalized === '') return 'task-view'
  const keyed = normalized.startsWith('/') ? normalized : `/${normalized}`
  return HASH_TO_ROUTE[keyed] ?? 'task-view'
}

export function usePlaygroundRoute(): {
  readonly route: PlaygroundRouteId
  readonly navigate: (next: PlaygroundRouteId) => void
} {
  const [route, setRoute] = useState<PlaygroundRouteId>(() => {
    if (typeof window === 'undefined') return 'task-view'
    return parseHashRoute(window.location.hash)
  })

  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleHashChange = () => {
      setRoute(parseHashRoute(window.location.hash))
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => {
      window.removeEventListener('hashchange', handleHashChange)
    }
  }, [])

  const navigate = useCallback((next: PlaygroundRouteId) => {
    setRoute(next)
    if (typeof window === 'undefined') return
    const targetHash = routeToHash(next)
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash
    }
  }, [])

  return { route, navigate }
}
