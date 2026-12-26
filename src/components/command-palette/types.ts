// Public TypeScript contracts, slots, and labels for @jeryfan/kumi/command-palette (L2 shell domain).
import type { HTMLAttributes, ReactNode, Ref } from 'react'
import type { KumiDensity } from '../../provider/index.js'

export type CommandPaletteMode = 'modal' | 'inline'
export type CommandPalettePlacement = 'top' | 'center' | 'bottom'
export type CommandPaletteInputPosition = 'top' | 'bottom'

export interface CommandPaletteScope {
  readonly id: string
  readonly label: ReactNode
  readonly icon?: ReactNode
  readonly badge?: ReactNode
  readonly disabled?: boolean
}

export interface CommandItem {
  readonly id: string
  readonly label: string
  readonly subtitle?: string
  readonly group?: string
  readonly scope?: string
  readonly keywords?: readonly string[]
  readonly icon?: ReactNode
  readonly shortcut?: readonly string[]
  readonly badge?: ReactNode
  readonly disabled?: boolean
  readonly keepOpen?: boolean
  readonly children?: readonly CommandItem[]
  readonly pageTitle?: string
  readonly pagePlaceholder?: string
  readonly preview?: ReactNode
  readonly onSelect?: () => void | Promise<void>
}

export type CommandPaletteSlot =
  | 'root'
  | 'backdrop'
  | 'viewport'
  | 'popup'
  | 'header'
  | 'breadcrumbs'
  | 'input'
  | 'clearButton'
  | 'body'
  | 'list'
  | 'group'
  | 'groupHeading'
  | 'item'
  | 'itemIcon'
  | 'itemLabel'
  | 'itemSubtitle'
  | 'shortcut'
  | 'preview'
  | 'emptyState'
  | 'footer'
  | 'scopeBar'
  | 'scopeTab'
  | 'footerEnd'

export interface CommandPaletteLabels {
  readonly dialogTitle: string
  readonly searchPlaceholder: string
  readonly searchLabel: string
  readonly clearSearch: string
  readonly back: string
  readonly rootBreadcrumb: string
  readonly recentGroup: string
  readonly resultsLabel: string
  readonly emptyTitle: string
  readonly emptyDescription: string
  readonly loadingLabel: string
  readonly scopeBarLabel: string
  readonly navigateHint: string
  readonly selectHint: string
  readonly backHint: string
  readonly closeHint: string
}

export const DEFAULT_COMMAND_PALETTE_LABELS: CommandPaletteLabels = {
  dialogTitle: 'Command palette',
  searchPlaceholder: 'Search commands, workspaces, or files…',
  searchLabel: 'Search commands',
  clearSearch: 'Clear query',
  back: 'Go back',
  rootBreadcrumb: 'Commands',
  recentGroup: 'Recent',
  resultsLabel: 'Command results',
  emptyTitle: 'No matching commands',
  emptyDescription: 'Try a different keyword or clear the search query.',
  loadingLabel: 'Searching…',
  scopeBarLabel: 'Search scopes',
  navigateHint: 'Navigate',
  selectHint: 'Select',
  backHint: 'Back',
  closeHint: 'Close'
}

export interface CommandPaletteProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onSelect'
> {
  readonly items: readonly CommandItem[]
  readonly mode?: CommandPaletteMode
  readonly placement?: CommandPalettePlacement
  readonly inputPosition?: CommandPaletteInputPosition
  readonly density?: KumiDensity
  readonly open?: boolean
  readonly defaultOpen?: boolean
  readonly onOpenChange?: (open: boolean) => void
  readonly query?: string
  readonly defaultQuery?: string
  readonly onQueryChange?: (query: string) => void
  readonly scopes?: readonly CommandPaletteScope[]
  readonly activeScope?: string
  readonly defaultActiveScope?: string
  readonly onActiveScopeChange?: (scopeId: string) => void
  readonly recentIds?: readonly string[]
  readonly maxRecent?: number
  readonly loading?: boolean
  readonly filter?: boolean
  readonly closeOnSelect?: boolean
  readonly onSelectItem?: (item: CommandItem) => void
  readonly onSelectError?: (error: unknown, item: CommandItem) => void
  readonly renderPreview?: (activeItem: CommandItem | null) => ReactNode
  readonly footer?: ReactNode | boolean
  readonly footerEnd?: ReactNode
  readonly emptyState?: ReactNode
  readonly labels?: Partial<CommandPaletteLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<CommandPaletteSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
