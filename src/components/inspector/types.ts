// Public TypeScript contracts for PropertyInspector (@jeryfan/kumi/inspector).
import type { HTMLAttributes, ReactNode, Ref } from 'react'

export type InspectorFieldKind =
  | 'text'
  | 'textarea'
  | 'code'
  | 'number'
  | 'slider'
  | 'boolean'
  | 'select'
  | 'color'
  | 'tags'
  | 'kv'
  | 'variable'
  | 'template'
  | 'readonly'
  | 'custom'

export type InspectorValues = Readonly<Record<string, unknown>>

export interface InspectorOption {
  readonly value: string
  readonly label: string
  readonly description?: string
  readonly disabled?: boolean
}

export interface InspectorVariableOption {
  readonly key: string
  readonly name: string
  readonly group?: string
  readonly valueType?: string
  readonly description?: string
}

export interface InspectorKvEntry {
  readonly key: string
  readonly value: string
}

export interface InspectorFieldValidation {
  readonly level: 'error' | 'warning'
  readonly message: string
}

export interface InspectorCustomFieldContext {
  readonly id: string
  readonly labelId: string
  readonly describedBy?: string
  readonly invalid: boolean
  readonly field: InspectorField
  readonly value: unknown
  readonly values: InspectorValues
  readonly disabled: boolean
  readonly readOnly: boolean
  readonly modified: boolean
  readonly onChange: (nextValue: unknown) => void
  readonly onReset: () => void
  readonly onFocus: () => void
  readonly onBlur: () => void
}

export interface InspectorField {
  readonly key: string
  readonly label: string
  readonly kind: InspectorFieldKind
  readonly description?: string
  readonly placeholder?: string
  readonly defaultValue?: unknown
  readonly disabled?: boolean
  readonly readOnly?: boolean
  readonly hidden?: boolean | ((values: InspectorValues) => boolean)
  readonly layout?: 'row' | 'stack'
  readonly min?: number
  readonly max?: number
  readonly step?: number
  readonly unit?: string
  readonly scrub?: boolean
  readonly rows?: number
  /** Opt-in Tab/Shift+Tab indentation for `kind: 'code'` fields (defaults to `false` so Tab navigates fields per WCAG 2.1.2). */
  readonly captureTab?: boolean
  readonly options?: readonly InspectorOption[]
  readonly variables?: readonly InspectorVariableOption[]
  readonly swatches?: readonly string[]
  readonly keyPlaceholder?: string
  readonly valuePlaceholder?: string
  readonly formatValue?: (value: unknown) => string
  readonly validate?: (
    value: unknown,
    values: InspectorValues
  ) => InspectorFieldValidation | string | null | undefined
  readonly render?: (context: InspectorCustomFieldContext) => ReactNode
}

export interface InspectorSection {
  readonly id: string
  readonly title: string
  readonly description?: string
  readonly icon?: ReactNode
  readonly badge?: ReactNode
  readonly actions?: ReactNode
  readonly defaultCollapsed?: boolean
  readonly collapsible?: boolean
  readonly fields: readonly InspectorField[]
}

export interface InspectorChangeDetail {
  readonly key: string
  readonly keys?: readonly string[]
  readonly value: unknown
  readonly previousValue: unknown
  readonly source: 'edit' | 'reset' | 'reset-all'
}

export interface InspectorLabels {
  readonly region: string
  readonly searchPlaceholder: string
  readonly searchLabel: string
  readonly clearSearch: string
  readonly resetField: (label: string) => string
  readonly resetAll: string
  readonly modifiedCount: (count: number) => string
  readonly emptyTitle: string
  readonly noMatchesTitle: string
  readonly noMatchesAction: string
  readonly selectPlaceholder: string
  readonly addTagPlaceholder: string
  readonly removeTag: (tag: string) => string
  readonly addKvPair: string
  readonly removeKvPair: (index: number) => string
  readonly keyPlaceholder: string
  readonly valuePlaceholder: string
  readonly kvKeyLabel: (label: string, index: number) => string
  readonly kvValueLabel: (label: string, index: number) => string
  readonly colorPickerLabel: (label: string) => string
  readonly scrubHint: string
  readonly variablePlaceholder: string
  readonly insertVariable: string
  readonly searchVariables: string
  readonly noVariables: string
  readonly clearVariable: string
  readonly unresolvedVariable: string
  readonly variablesGroup: string
  readonly templateSlashHint: string
}

export type InspectorSlot =
  | 'root'
  | 'header'
  | 'toolbar'
  | 'search'
  | 'body'
  | 'section'
  | 'sectionHeader'
  | 'sectionContent'
  | 'field'
  | 'fieldLabel'
  | 'fieldControl'
  | 'fieldDescription'
  | 'fieldValidation'
  | 'resetButton'
  | 'footer'
  | 'empty'

export interface PropertyInspectorProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onChange' | 'defaultValue'
> {
  readonly sections: readonly InspectorSection[]
  readonly values?: InspectorValues
  readonly defaultValues?: InspectorValues
  readonly onValuesChange?: (
    nextValues: Record<string, unknown>,
    detail: InspectorChangeDetail
  ) => void
  readonly onFieldFocus?: (fieldKey: string) => void
  readonly onFieldBlur?: (fieldKey: string) => void
  readonly collapsedSections?: readonly string[]
  readonly defaultCollapsedSections?: readonly string[]
  readonly onCollapsedSectionsChange?: (collapsedIds: string[]) => void
  readonly searchable?: boolean
  readonly searchQuery?: string
  readonly defaultSearchQuery?: string
  readonly onSearchQueryChange?: (query: string) => void
  readonly showResetAll?: boolean
  readonly onResetField?: (fieldKey: string, defaultValue: unknown) => void
  readonly onResetAll?: (resetValues: Record<string, unknown>) => void
  readonly layout?: 'auto' | 'row' | 'stack'
  readonly readOnly?: boolean
  readonly header?: ReactNode
  readonly footer?: ReactNode
  readonly emptyState?: ReactNode
  readonly labels?: Partial<InspectorLabels>
  readonly unstyled?: boolean
  readonly classNames?: Partial<Record<InspectorSlot, string>>
  readonly ref?: Ref<HTMLDivElement>
}
