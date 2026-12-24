// TanStack Router route tree with hash history, Zod search validation, and lazy route code-splitting (playground-only).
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
const LazyWorkStudioApp = lazy(() =>
  import('./apps/WorkStudioApp.js').then((mod) => ({ default: mod.WorkStudioApp }))
)
const LazyFlowCanvasApp = lazy(() =>
  import('./apps/FlowCanvasApp.js').then((mod) => ({ default: mod.FlowCanvasApp }))
)
const LazyAgentStudioApp = lazy(() =>
  import('./apps/AgentStudioApp.js').then((mod) => ({ default: mod.AgentStudioApp }))
)
const LazyTeamChatApp = lazy(() =>
  import('./apps/TeamChatApp.js').then((mod) => ({ default: mod.TeamChatApp }))
)
const LazyKnowledgeBrowserApp = lazy(() =>
  import('./apps/KnowledgeBrowserApp.js').then((mod) => ({ default: mod.KnowledgeBrowserApp }))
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
  section: z.enum(['explorer', 'search', 'run']).optional().catch(undefined)
})

export const workStudioSearchSchema = z.object({
  view: z.enum(['board', 'table']).optional().catch(undefined)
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

export const workStudioRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/workstudio',
  validateSearch: (search: Record<string, unknown>) => workStudioSearchSchema.parse(search),
  component: () => (
    <Suspense fallback={<RouteSuspenseFallback />}>
      <LazyWorkStudioApp />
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

export const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: () => (
    <Suspense fallback={<RouteSuspenseFallback />}>
      <LazyAppearanceApp />
    </Suspense>
  )
})

export const appearanceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/appearance',
  component: () => <Navigate to="/settings" replace />
})

const routeTree = rootRoute.addChildren([
  taskViewRoute,
  ideRoute,
  workStudioRoute,
  canvasRoute,
  agentRoute,
  teamChatRoute,
  docsRoute,
  settingsRoute,
  appearanceRoute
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
