# KanbanBoard (`@jeryfan/kumi/kanban`)

> **Status**: Shipped  
> **Domain**: `editors` (zero optional peer dependencies)  
> **Subpaths**: `@jeryfan/kumi/kanban`, `@jeryfan/kumi/kanban.css`

## 1. Purpose & Positioning

`KanbanBoard` completes the `@jeryfan/kumi` `editors` triad alongside `WorkflowCanvas` (`@jeryfan/kumi/canvas`) and `DataGrid` (`@jeryfan/kumi/data-grid`). It delivers a turnkey Linear / Jira / Notion-caliber task and workflow board with zero optional peer dependencies, pairing tactile pointer drag-and-drop with full keyboard and menu parity.

## 2. Core Architecture & Contracts

- **Zero Optional Peers**: Uses native HTML5 Drag-and-Drop (`draggable`) for zero-bundle-overhead pointer moves, backed by complete keyboard reordering (`Alt+ArrowUp/Down/Left/Right`) and an accessible card action menu (`DropdownMenuAdapter` with `Move to...` submenu, `Move up`, `Move down`, custom actions, and `Delete`).
- **Controlled & Uncontrolled Parity**:
  - `cards` / `defaultCards` / `onCardsChange` + granular `onMoveCard`, `onCreateCard`, `onDeleteCard`
  - `collapsedColumnIds` / `defaultCollapsedColumnIds` / `onCollapsedColumnIdsChange`
  - `searchQuery` / `defaultSearchQuery` / `onSearchQueryChange`
  - `selectedCardId` / `defaultSelectedCardId` / `onSelectedCardIdChange`
- **Column Craft**:
  - Sticky column headers with status color indicator, count / WIP ratio pill (`at-limit` amber / `exceeded` red thresholds calculated against unfiltered totals), quick-add `+` action, and collapse toggle.
  - Collapsible vertical rails (`42px` wide) that display rotated column titles + card counts AND remain active drag-and-drop targets.
- **Card Craft & Filtered-Reorder Safety**:
  - Drop target resolution maps `overCardId` back to the column's full unfiltered list (`computeDropTargetIndex`) so dragging or keyboard-moving cards while a search filter is active never corrupts card ordering.
  - Inline quick-add card composer supports `Enter` submission (with `isComposing` IME guard), `Escape` cancellation with focus return, and single-commit settlement.
- **Accessibility & Styling**:
  - Scoped `[data-kumi-scope]` root with `role="region"`, per-column `aria-labelledby`, card focus navigation (`Arrow` keys) & movement (`Alt+Arrow` keys, RTL-aware) with deterministic focus retention, and a `role="status"` live region announcing every move/create/delete/collapse.
  - Full `unstyled`, `classNames`, `labels`, `density`, `ref`, `...rest`, RTL logical properties, and 4-block dark/light theme cascade inside `@layer components.kumi`.

## 3. Definition of Done

1. Pure `kanbanUtils.ts` covers `moveKanbanCard`, `computeDropTargetIndex`, `groupCardsByColumn`, `filterKanbanCards`, and `getWipStatus` with deterministic edge-case handling.
2. Full test coverage in `KanbanBoard.test.tsx` (12+ tests, `afterEach(cleanup)`).
3. Integrated natively as the **Sprint Board** tab in `#/docs` (`KnowledgeBrowserApp`) with linked document opening, priority filters, column collapse, WIP tracking, and quick-add.
4. Passes `pnpm run check`, `pnpm run verify:pack` (zero-peer matrix + clean `.d.ts`), `pnpm run playground:build`, red-team code/ARIA audit, and 2-pass Chromium visual QA in Light & Dark modes.
