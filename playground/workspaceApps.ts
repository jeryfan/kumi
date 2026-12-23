// Pure static metadata for the five routed desktop & web workspaces shown in Task View (playground-only).
export type WorkspaceAppRouteId = 'ide' | 'dealroom' | 'docs' | 'im' | 'settings'

export type WorkspaceRoutePath = '/' | '/ide' | '/dealroom' | '/docs' | '/im' | '/settings'

export interface WorkspaceAppMeta {
  readonly id: WorkspaceAppRouteId
  readonly to: Exclude<WorkspaceRoutePath, '/'>
  readonly name: string
  readonly tagline: string
  readonly badge: string
}

export const WORKSPACE_APPS: readonly WorkspaceAppMeta[] = [
  {
    id: 'ide',
    to: '/ide',
    name: 'Code Studio',
    tagline: 'Multi-pane engineering repository with split source, Mermaid flows, and notebooks.',
    badge: 'kumi-core · main'
  },
  {
    id: 'dealroom',
    to: '/dealroom',
    name: 'Deal Room',
    tagline:
      'Side-by-side pitch decks, financial sheets, PDF specs, DOCX memos, and ZIP drill-down.',
    badge: '6 artifacts · Compare'
  },
  {
    id: 'docs',
    to: '/docs',
    name: 'Knowledge Browser',
    tagline: 'Full-page multi-tab team hub with pinned OKR home, live notes, and scrollable tabs.',
    badge: 'Full-page tabs'
  },
  {
    id: 'im',
    to: '/im',
    name: 'Team Chat',
    tagline: 'Desktop messaging with floating multi-tab file sub-window and resizable group notes.',
    badge: 'Pop-out reader'
  },
  {
    id: 'settings',
    to: '/settings',
    name: 'Appearance',
    tagline:
      'System-wide Tender Silk presets, custom hex accent picker, polarity, density, and RTL.',
    badge: 'Live themes'
  }
] as const
