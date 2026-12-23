// Default concise English UI and ARIA labels for TabGroup (overridable via `labels` prop).
import type { TabGroupLabels } from './types.js'

export const DEFAULT_TAB_GROUP_LABELS: TabGroupLabels = {
  tabList: 'Tabs',
  closeTab: (title: string) => `Close ${title}`,
  pinTab: 'Pin Tab',
  unpinTab: 'Unpin Tab',
  keepOpen: 'Keep Open',
  rename: 'Rename',
  duplicate: 'Duplicate',
  close: 'Close',
  closeOthers: 'Close Others',
  closeToRight: 'Close to the Right',
  closeAll: 'Close All',
  reopenClosed: 'Reopen Closed Tab',
  overflowMenu: 'All Tabs',
  scrollPrevious: 'Scroll to previous tabs',
  scrollNext: 'Scroll to next tabs',
  moreActions: 'Tab Actions',
  newTab: 'New Tab',
  newTabMenu: 'New Tab Options',
  searchTabsPlaceholder: 'Filter tabs...',
  noMatchingTabs: 'No matching tabs',
  loading: 'Loading...',
  running: 'Running',
  error: 'Error'
}

export function resolveTabGroupLabels(overrides?: Partial<TabGroupLabels>): TabGroupLabels {
  if (!overrides) return DEFAULT_TAB_GROUP_LABELS
  return {
    ...DEFAULT_TAB_GROUP_LABELS,
    ...overrides
  }
}
