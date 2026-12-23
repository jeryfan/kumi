// React context and useContent hook allowing descendants to inspect or control an enclosing <Content> surface.
import { createContext, useContext } from 'react'
import type { ContentContextValue } from './types.js'

const DEFAULT_CONTENT_CONTEXT: ContentContextValue = {
  surface: 'default',
  active: false,
  loading: false,
  maximized: false,
  setMaximized: () => undefined,
  toggleMaximized: () => undefined,
  width: undefined,
  height: undefined,
  unstyled: false
}

export const ContentContext = createContext<ContentContextValue>(DEFAULT_CONTENT_CONTEXT)

/** Reads live state and maximize actions from the nearest enclosing `<Content>` container. */
export function useContent(): ContentContextValue {
  return useContext(ContentContext)
}
