// Private barrel for internal L0 utilities (never re-export from src/index.ts or package.json).
export { clamp, cx, hasRenderableNode, mergeRefs, sanitizeDomId } from './utils.js'
export type { MergeableRef, RefCallbackLike, RefObjectLike } from './utils.js'
