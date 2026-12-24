// Pure static metadata for the 6 independent product applications launched from Task View (playground-only).
export type WorkspaceAppRouteId = 'ide' | 'workstudio' | 'canvas' | 'agent' | 'im' | 'docs'

export type WorkspaceRoutePath =
  | '/'
  | '/ide'
  | '/workstudio'
  | '/canvas'
  | '/agent'
  | '/im'
  | '/docs'
  | '/settings'

export interface WorkspaceAppMeta {
  readonly id: WorkspaceAppRouteId
  readonly to: Exclude<WorkspaceRoutePath, '/' | '/settings'>
  readonly name: string
  readonly badge: string
}

export const WORKSPACE_APPS: readonly WorkspaceAppMeta[] = [
  {
    id: 'ide',
    to: '/ide',
    name: 'Code Studio',
    badge: 'Repository · Editor'
  },
  {
    id: 'workstudio',
    to: '/workstudio',
    name: 'Work Studio',
    badge: 'Sprints · Issues'
  },
  {
    id: 'canvas',
    to: '/canvas',
    name: 'Workflow Studio',
    badge: 'Pipelines · Live Sync'
  },
  {
    id: 'agent',
    to: '/agent',
    name: 'Personal AI',
    badge: 'Assistant · Traces'
  },
  {
    id: 'im',
    to: '/im',
    name: 'Team Chat',
    badge: 'Channels · Threads'
  },
  {
    id: 'docs',
    to: '/docs',
    name: 'Team Wiki',
    badge: 'Knowledge · Docs'
  }
] as const
