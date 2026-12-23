# JsonViewer (`@jeryfan/kumi/json-viewer`)

> **Status**: Shipped  
> **Domain**: `viewers` (zero optional peer dependencies)  
> **Subpaths**: `@jeryfan/kumi/json-viewer`, `@jeryfan/kumi/json-viewer.css`

## 1. Purpose & Positioning

`JsonViewer` delivers a Chrome DevTools / Insomnia-caliber interactive JSON and structured data explorer — usable both as a standalone component (`<JsonViewer value={data} />`) for API/AI payload inspection AND as a zero-dependency `FileViewer` format plugin (`jsonViewerPlugin()`) that upgrades `.json` files from static text into collapsible, searchable, JSONPath-copyable trees.

## 2. Core Architecture & Contracts

- **Cycle-Safe Tree Engine (`jsonUtils.ts`)**:
  - Builds deterministic flattened visible nodes from arbitrary JS/JSON values (objects, arrays, primitives, `BigInt`, `undefined`, circular refs) with a configurable `maxNodes` safety guard.
  - Emits valid JSONPath strings (`$`, `$.exports["./kanban"].import`, `$.items[0].id`).
  - Supports alphabetical key sorting (`sortKeys`), configurable initial expand depth (`defaultExpandDepth`), and inline collapsed object/array previews.
- **Deep Search with Auto-Reveal**:
  - Searches keys, JSONPaths, and formatted primitive values (optional case sensitivity), automatically revealing ancestor paths for buried hits, highlighting match spans with `<mark>`, and jumping `1 / N` via Prev/Next controls.
- **Copy Path / Copy Value / Tree ↔ Raw Toggle**:
  - Row actions copy exact JSONPath or formatted JSON subtree with honest async clipboard verification.
  - Toolbar provides `Tree / Raw` mode switching, `Expand all` / `Collapse all`, `Sort keys`, `Match case`, search match jumper, and `Copy JSON`.
- **WAI-ARIA 1.2 & Visual Craft**:
  - `role="tree"` / `role="treeitem"` with `aria-level`, `aria-expanded`, roving `tabIndex`, `ArrowUp/Down/Left/Right`, `Home/End`, `Enter/Space`.
  - WCAG AA syntax-tinted primitives in Light & Dark modes (`4-block` theme cascade), `[data-kumi-scope]`, `data-kumi-density`, full `unstyled`/`classNames`/`labels`/`ref`/`...rest`.

## 3. Definition of Done

1. Pure `jsonUtils.ts` with cycle detection, JSONPath formatter, deep search + ancestor revelation, and safe formatting.
2. Full test coverage in `JsonViewer.test.tsx` (12+ tests, `afterEach(cleanup)`), including both standalone `<JsonViewer>` and `FileViewer` + `jsonViewerPlugin()` integration.
3. Registered in `playground/createPlaygroundRegistry.ts` so `kumi.config.json` in Code Studio (`#/ide`) and Knowledge Browser (`#/docs`) renders as a live interactive JSON Explorer.
4. Passes `pnpm run check`, `pnpm run verify:pack`, `pnpm run playground:build`, red-team audit, and 2-pass Chromium visual QA in Light & Dark modes.
