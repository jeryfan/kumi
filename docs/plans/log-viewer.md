# LogViewer (`@jeryfan/kumi/log-viewer`)

> **Status**: Shipped  
> **Domain**: `viewers` (zero optional peer dependencies)  
> **Subpaths**: `@jeryfan/kumi/log-viewer`, `@jeryfan/kumi/log-viewer.css`

## 1. Purpose & Positioning

`LogViewer` delivers a high-density, virtualized structured log and execution trace console for IDEs, AI agent runs, workflow engines, CI pipelines, and cloud dashboards — with zero optional peer dependencies.

## 2. Core Architecture & Contracts

- **Variable-Height Virtualization**: Prefix-sum O(log N) binary-search windowing with `ResizeObserver` measured heights handles 10,000+ log lines smoothly, including inline expanded JSON/stack-trace detail drawers and wrapped lines.
- **Structured Filtering & Highlighting**:
  - Level filter chips (`error`, `warn`, `info`, `success`, `debug`) with live tabular counters.
  - Substring search (with optional case-sensitivity toggle) highlighting every match via literal `<mark>` segments and Prev/Next match jumping (`1 / N`).
- **Auto-Follow Tail Mode**:
  - Pins to latest output as streaming entries arrive; pauses cleanly when the user scrolls upward and reveals a floating `"Jump to latest"` pill showing newly arrived count.
- **Controlled & Uncontrolled Parity**:
  - `levels` / `defaultLevels` / `onLevelsChange`
  - `searchQuery` / `defaultSearchQuery` / `onSearchQueryChange`
  - `caseSensitive` / `defaultCaseSensitive` / `onCaseSensitiveChange`
  - `wrapLines` / `defaultWrapLines` / `onWrapLinesChange`
  - `timestampFormat` / `defaultTimestampFormat` / `onTimestampFormatChange`
  - `follow` / `defaultFollow` / `onFollowChange`
  - `expandedIds` / `defaultExpandedIds` / `onExpandedIdsChange`
- **Accessibility & Styling**:
  - Scoped `[data-kumi-scope]` + `data-kumi-density`, full `unstyled` / `classNames` / `labels` / `ref` / `...rest`, keyboard row navigation, full 4-block dark/light theme cascade inside `@layer components.kumi`, arrow-free scrollbars, zero `!important`.

## 3. Definition of Done

1. Pure `logUtils.ts` with level counts, filtering, literal highlight segmentation, timestamp formatters, safe circular-proof JSON serializer, and O(log N) prefix-sum windowing.
2. Comprehensive unit & interaction tests in `LogViewer.test.tsx` (12+ tests, `afterEach(cleanup)`).
3. Integrated natively as the collapsible bottom **Output Console** inside `#/ide` (`IdeStudioApp`) with live streaming build/check simulation, level filters, and expandable trace payloads.
4. Passes `pnpm run check`, `pnpm run verify:pack`, `pnpm run playground:build`, red-team code/ARIA audit, and 2-pass Chromium visual QA in Light & Dark modes.
