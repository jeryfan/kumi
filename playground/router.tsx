// TanStack Router route tree with hash history (GitHub Pages compatible), Zod search validation, and lazy route code-splitting (playground-only).
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  Outlet
} from '@tanstack/react-router'
import { lazy, Suspense, type ReactNode } from 'react'
import { z } from 'zod'
import { TaskViewLauncher } from './TaskViewLauncher.js'
import { PlaygroundShellRoot } from './workspaceContext.js'

const LazyIdeStudioApp = lazy(() =>
  import('./apps/IdeStudioApp.js').then((mod) => ({ default: mod.IdeStudioApp }))
)
const LazyDealRoomApp = lazy(() =>
  import('./apps/DealRoomApp.js').then((mod) => ({ default: mod.DealRoomApp }))
)
const LazyKnowledgeBrowserApp = lazy(() =>
  import('./apps/KnowledgeBrowserApp.js').then((mod) => ({ default: mod.KnowledgeBrowserApp }))
)
const LazyTeamChatApp = lazy(() =>
  import('./apps/TeamChatApp.js').then((mod) => ({ default: mod.TeamChatApp }))
)
const LazyFlowCanvasApp = lazy(() =>
  import('./apps/FlowCanvasApp.js').then((mod) => ({ default: mod.FlowCanvasApp }))
)
const LazyAgentStudioApp = lazy(() =>
  import('./apps/AgentStudioApp.js').then((mod) => ({ default: mod.AgentStudioApp }))
)
const LazyDataGridApp = lazy(() =>
  import('./apps/DataGridApp.js').then((mod) => ({ default: mod.DataGridApp }))
)
const LazyAppearanceApp = lazy(() =>
  import('./apps/AppearanceApp.js').then((mod) => ({ default: mod.AppearanceApp }))
)

function RouteSuspenseFallback(): ReactNode {
  return (
    <div className="flex h-full w-full items-center justify-center bg-kumi-surface-subtle/50 text-xs font-medium text-kumi-fg-muted">
      Loading workspace…
    </div>
  )
}

export const ideSearchSchema = z.object({
  section: z.enum(['explorer', 'search', 'architecture']).optional().catch(undefined)
})

export const dealRoomSearchSchema = z.object({
  mode: z.enum(['single', 'compare']).optional().catch(undefined),
  file: z.string().optional().catch(undefined)
})

export const docsSearchSchema = z.object({
  tab: z.string().optional().catch(undefined)
})

export const teamChatSearchSchema = z.object({
  channel: z.string().optional().catch(undefined),
  view: z.enum(['messages', 'files']).optional().catch(undefined)
})

const rootRoute = createRootRoute({
  component: () => (
    <PlaygroundShellRoot>
      <Outlet />
    </PlaygroundShellRoot>
  ),
  notFoundComponent: () => <Navigate to="/" replace />
})

const taskViewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: TaskViewLauncher
})

export const ideRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ide',
  validateSearch: (search: Record<string, unknown>) => ideSearchSchema.parse(search),
  component: () => (
    <Suspense fallback={<RouteSuspenseFallback />}>
      <LazyIdeStudioApp />
    </Suspense>
  )
})

export const dealRoomRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/dealroom',
  validateSearch: (search: Record<string, unknown>) => dealRoomSearchSchema.parse(search),
  component: () => (
    <Suspense fallback={<RouteSuspenseFallback />}>
      <LazyDealRoomApp />
    </Suspense>
  )
})

export const docsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/docs',
  validateSearch: (search: Record<string, unknown>) => docsSearchSchema.parse(search),
  component: () => (
    <Suspense fallback={<RouteSuspenseFallback />}>
      <LazyKnowledgeBrowserApp />
    </Suspense>
  )
})

export const teamChatRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/im',
  validateSearch: (search: Record<string, unknown>) => teamChatSearchSchema.parse(search),
  component: () => (
    <Suspense fallback={<RouteSuspenseFallback />}>
      <LazyTeamChatApp />
    </Suspense>
  )
})

export const canvasRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/canvas',
  component: () => (
    <Suspense fallback={<RouteSuspenseFallback />}>
      <LazyFlowCanvasApp />
    </Suspense>
  )
})

export const agentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/agent',
  component: () => (
    <Suspense fallback={<RouteSuspenseFallback />}>
      <LazyAgentStudioApp />
    </Suspense>
  )
})

export const dataRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/data',
  component: () => (
    <Suspense fallback={<RouteSuspenseFallback />}>
      <LazyDataGridApp />
    </Suspense>
  )
})

export const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: () => (
    <Suspense fallback={<RouteSuspenseFallback />}>
      <LazyAppearanceApp />
    </Suspense>
  )
})

const routeTree = rootRoute.addChildren([
  taskViewRoute,
  ideRoute,
  dealRoomRoute,
  docsRoute,
  teamChatRoute,
  canvasRoute,
  agentRoute,
  dataRoute,
  settingsRoute
])

const hashHistory = createHashHistory()

export const playgroundRouter = createRouter({
  routeTree,
  history: hashHistory,
  defaultPreload: 'intent'
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof playgroundRouter
  }
}
