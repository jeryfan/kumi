// Pure static metadata for the routed desktop & web workspaces shown in Task View (playground-only).
export type WorkspaceAppRouteId =
  | 'ide'
  | 'dealroom'
  | 'docs'
  | 'im'
  | 'canvas'
  | 'agent'
  | 'data'
  | 'settings'

export type WorkspaceRoutePath =
  | '/'
  | '/ide'
  | '/dealroom'
  | '/docs'
  | '/im'
  | '/canvas'
  | '/agent'
  | '/data'
  | '/settings'

export interface WorkspaceAppMeta {
  readonly id: WorkspaceAppRouteId
  readonly to: Exclude<WorkspaceRoutePath, '/'>
  readonly name: string
  readonly badge: string
}

export const WORKSPACE_APPS: readonly WorkspaceAppMeta[] = [
  {
    id: 'ide',
    to: '/ide',
    name: 'Code Studio',
    badge: 'kumi-core · main'
  },
  {
    id: 'dealroom',
    to: '/dealroom',
    name: 'Deal Room',
    badge: '6 artifacts · Compare'
  },
  {
    id: 'docs',
    to: '/docs',
    name: 'Knowledge Browser',
    badge: 'Tabs · Sprint Board'
  },
  {
    id: 'im',
    to: '/im',
    name: 'Team Chat',
    badge: 'Pop-out reader'
  },
  {
    id: 'canvas',
    to: '/canvas',
    name: 'Flow Canvas',
    badge: '6 nodes · Workflow'
  },
  {
    id: 'agent',
    to: '/agent',
    name: 'Agent Studio',
    badge: 'Reasoning · Artifacts'
  },
  {
    id: 'data',
    to: '/data',
    name: 'Operations Grid',
    badge: '1,000 rows · Virtual'
  },
  {
    id: 'settings',
    to: '/settings',
    name: 'Appearance',
    badge: 'Live themes'
  }
] as const
