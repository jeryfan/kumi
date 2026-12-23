// Root entry for Kumi Playground hosting TanStack Router with hash history and lazy-loaded workspaces (playground-only).
import { RouterProvider } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { playgroundRouter } from './router.js'

export function App(): ReactNode {
  return <RouterProvider router={playgroundRouter} />
}
