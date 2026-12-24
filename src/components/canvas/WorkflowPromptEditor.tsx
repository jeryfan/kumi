'use client'
// High-order LLM Model Picker (with parameter studio popover) and structured Prompt Message Editor (with inline variable chips and fullscreen modal) for @jeryfan/kumi/canvas.
import {
  Braces,
  Check,
  Copy,
  Maximize2,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ModalOverlayAdapter } from '../../adapters/ModalOverlay.js'
import { PopoverAdapter } from '../../adapters/Popover.js'
import { SelectAdapter } from '../../adapters/Select.js'
import { TooltipAdapter } from '../../adapters/Tooltip.js'
import { cx } from '../../utils/index.js'
import { extractTemplateVariables } from './workflowEngine.js'
import { WorkflowParameterSlider } from './WorkflowNodeDrawer.js'
import type { WorkflowVariableGroup } from './workflowTypes.js'

export interface WorkflowModelOption {
  readonly id: string
  readonly label: string
  readonly provider: string
  readonly contextWindow?: string
  readonly badge?: string
  readonly icon?: ReactNode
}

export interface WorkflowModelParameters {
  readonly temperature: number
  readonly topP: number
  readonly maxTokens: number
  readonly temperatureEnabled?: boolean
  readonly topPEnabled?: boolean
  readonly maxTokensEnabled?: boolean
}

export interface WorkflowModelPickerProps {
  readonly modelId: string
  readonly models: readonly WorkflowModelOption[]
  readonly onModelChange: (modelId: string) => void
  readonly parameters?: WorkflowModelParameters
  readonly onParametersChange?: (next: WorkflowModelParameters) => void
  readonly disabled?: boolean
  readonly unstyled?: boolean
  readonly className?: string
}

export type WorkflowPromptRole = 'system' | 'user' | 'assistant'

export interface WorkflowPromptMessage {
  readonly id: string
  readonly role: WorkflowPromptRole
  readonly text: string
}

export interface WorkflowPromptEditorProps {
  readonly messages: readonly WorkflowPromptMessage[]
  readonly onChange: (messages: readonly WorkflowPromptMessage[]) => void
  readonly variableGroups: readonly WorkflowVariableGroup[]
  readonly maxMessages?: number
  readonly disabled?: boolean
  readonly unstyled?: boolean
  readonly className?: string
}

const ROLE_OPTIONS = [
  { value: 'system', label: 'SYSTEM' },
  { value: 'user', label: 'USER' },
  { value: 'assistant', label: 'ASSISTANT' }
] as const

const PARAMETER_PRESETS = [
  { id: 'creative', label: 'Creative', temperature: 0.85, topP: 0.95 },
  { id: 'balanced', label: 'Balanced', temperature: 0.4, topP: 0.85 },
  { id: 'precise', label: 'Precise', temperature: 0.1, topP: 0.7 }
] as const

export function WorkflowModelPicker({
  modelId,
  models,
  onModelChange,
  parameters,
  onParametersChange,
  disabled = false,
  unstyled = false,
  className
}: WorkflowModelPickerProps): ReactNode {
  const selectOptions = useMemo(
    () =>
      models.map((m) => ({
        value: m.id,
        label: m.label,
        description: m.provider,
        badge: m.contextWindow ?? m.badge,
        icon: m.icon ?? <Sparkles size={13} />,
        group: m.provider
      })),
    [models]
  )

  return (
    <div className={cx(!unstyled && 'kumi-wf-model-picker', className) || undefined}>
      <div className={cx(!unstyled && 'kumi-wf-model-select-wrap') || undefined}>
        <SelectAdapter
          value={modelId}
          options={selectOptions}
          onValueChange={onModelChange}
          disabled={disabled}
          ariaLabel="Select model"
          unstyled={unstyled}
        />
      </div>

      {parameters && onParametersChange ? (
        <PopoverAdapter
          side="bottom"
          align="end"
          sideOffset={6}
          unstyled={unstyled}
          ariaLabel="Model parameters"
          popupClassName={cx(!unstyled && 'kumi-wf-model-params-popover') || undefined}
          trigger={
            <button
              type="button"
              disabled={disabled}
              aria-label="Configure model parameters"
              title="Model parameters"
              className={cx(!unstyled && 'kumi-wf-model-params-btn') || undefined}
            >
              <SlidersHorizontal size={13.5} aria-hidden="true" />
            </button>
          }
        >
          <div className={cx(!unstyled && 'kumi-wf-model-params-head') || undefined}>
            <span className={cx(!unstyled && 'kumi-wf-section-title') || undefined}>
              Model Parameters
            </span>
            <div className={cx(!unstyled && 'kumi-wf-model-presets') || undefined}>
              {PARAMETER_PRESETS.map((preset) => {
                const isMatch =
                  Math.abs(parameters.temperature - preset.temperature) < 0.05 &&
                  Math.abs(parameters.topP - preset.topP) < 0.05
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-active={isMatch ? '' : undefined}
                    onClick={() =>
                      onParametersChange({
                        ...parameters,
                        temperature: preset.temperature,
                        topP: preset.topP,
                        temperatureEnabled: true,
                        topPEnabled: true
                      })
                    }
                    className={cx(!unstyled && 'kumi-wf-model-preset-pill') || undefined}
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className={cx(!unstyled && 'kumi-wf-model-params-list') || undefined}>
            <WorkflowParameterSlider
              label="Temperature"
              hint="Controls randomness: lower values produce deterministic responses."
              value={parameters.temperature}
              min={0}
              max={1}
              step={0.05}
              formatValue={(v) => v.toFixed(2)}
              enabled={parameters.temperatureEnabled ?? true}
              onEnabledChange={(enabled) =>
                onParametersChange({ ...parameters, temperatureEnabled: enabled })
              }
              onChange={(temperature) => onParametersChange({ ...parameters, temperature })}
              unstyled={unstyled}
            />

            <WorkflowParameterSlider
              label="Top P"
              hint="Nucleus sampling probability cutoff."
              value={parameters.topP}
              min={0}
              max={1}
              step={0.05}
              formatValue={(v) => v.toFixed(2)}
              enabled={parameters.topPEnabled ?? true}
              onEnabledChange={(enabled) =>
                onParametersChange({ ...parameters, topPEnabled: enabled })
              }
              onChange={(topP) => onParametersChange({ ...parameters, topP })}
              unstyled={unstyled}
            />

            <WorkflowParameterSlider
              label="Max Tokens"
              hint="Upper limit on generated response tokens."
              value={parameters.maxTokens}
              min={128}
              max={8192}
              step={128}
              formatValue={(v) => `${v}`}
              enabled={parameters.maxTokensEnabled ?? true}
              onEnabledChange={(enabled) =>
                onParametersChange({ ...parameters, maxTokensEnabled: enabled })
              }
              onChange={(maxTokens) => onParametersChange({ ...parameters, maxTokens })}
              unstyled={unstyled}
            />
          </div>
        </PopoverAdapter>
      ) : null}
    </div>
  )
}

export function WorkflowPromptEditor({
  messages,
  onChange,
  variableGroups,
  maxMessages = 12,
  disabled = false,
  unstyled = false,
  className
}: WorkflowPromptEditorProps): ReactNode {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    },
    []
  )

  const expandedMessage = useMemo(
    () => messages.find((m) => m.id === expandedId) ?? null,
    [expandedId, messages]
  )

  const updateMessage = (id: string, patch: Partial<WorkflowPromptMessage>) => {
    onChange(messages.map((m) => (m.id === id ? { ...m, ...patch } : m)))
  }

  const removeMessage = (id: string) => {
    if (messages.length <= 1) return
    onChange(messages.filter((m) => m.id !== id))
    if (expandedId === id) setExpandedId(null)
  }

  const addMessage = () => {
    if (messages.length >= maxMessages) return
    const lastRole = messages[messages.length - 1]?.role
    const nextRole: WorkflowPromptRole = lastRole === 'user' ? 'assistant' : 'user'
    onChange([
      ...messages,
      {
        id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        role: nextRole,
        text: ''
      }
    ])
  }

  const handleCopy = (msg: WorkflowPromptMessage) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return
    void navigator.clipboard
      .writeText(msg.text)
      .then(() => {
        setCopiedId(msg.id)
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
        copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1500)
      })
      .catch(() => {
        // Why: Clipboard permission denial in restricted iframes should fail gracefully without throwing unhandled rejections.
      })
  }

  return (
    <div className={cx(!unstyled && 'kumi-wf-prompt-stack', className) || undefined}>
      {messages.map((msg) => (
        <PromptMessageCard
          key={msg.id}
          message={msg}
          variableGroups={variableGroups}
          canDelete={messages.length > 1 && !disabled}
          copied={copiedId === msg.id}
          disabled={disabled}
          unstyled={unstyled}
          onRoleChange={(role) => updateMessage(msg.id, { role })}
          onTextChange={(text) => updateMessage(msg.id, { text })}
          onCopy={() => handleCopy(msg)}
          onExpand={() => setExpandedId(msg.id)}
          onDelete={() => removeMessage(msg.id)}
        />
      ))}

      {!disabled && messages.length < maxMessages ? (
        <button
          type="button"
          onClick={addMessage}
          className={cx(!unstyled && 'kumi-wf-prompt-add-btn') || undefined}
        >
          <Plus size={12.5} aria-hidden="true" />
          <span>Add message</span>
        </button>
      ) : null}

      <ModalOverlayAdapter
        open={expandedMessage !== null}
        onOpenChange={(open) => {
          if (!open) setExpandedId(null)
        }}
        unstyled={unstyled}
        title="Edit prompt message"
        popupClassName={cx(!unstyled && 'kumi-wf-prompt-modal') || undefined}
      >
        {expandedMessage ? (
          <>
            <div className={cx(!unstyled && 'kumi-wf-prompt-modal-head') || undefined}>
              <span
                data-role={expandedMessage.role}
                className={cx(!unstyled && 'kumi-wf-prompt-role-tag') || undefined}
              >
                {expandedMessage.role.toUpperCase()}
              </span>
              <span className={cx(!unstyled && 'kumi-wf-prompt-modal-title') || undefined}>
                Prompt Editor
              </span>
              <PromptVariablePopover
                variableGroups={variableGroups}
                unstyled={unstyled}
                onInsert={(key) =>
                  updateMessage(expandedMessage.id, {
                    text: `${expandedMessage.text}{{${key}}}`
                  })
                }
              />
              <button
                type="button"
                aria-label="Close prompt editor"
                onClick={() => setExpandedId(null)}
                className={cx(!unstyled && 'kumi-wf-drawer-icon-btn') || undefined}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <textarea
              value={expandedMessage.text}
              rows={14}
              placeholder="Write your prompt here. Use {x} to insert upstream variables…"
              onChange={(event) => updateMessage(expandedMessage.id, { text: event.target.value })}
              className={cx(!unstyled && 'kumi-wf-prompt-modal-textarea') || undefined}
            />
          </>
        ) : null}
      </ModalOverlayAdapter>
    </div>
  )
}

interface PromptMessageCardProps {
  readonly message: WorkflowPromptMessage
  readonly variableGroups: readonly WorkflowVariableGroup[]
  readonly canDelete: boolean
  readonly copied: boolean
  readonly disabled: boolean
  readonly unstyled: boolean
  readonly onRoleChange: (role: WorkflowPromptRole) => void
  readonly onTextChange: (text: string) => void
  readonly onCopy: () => void
  readonly onExpand: () => void
  readonly onDelete: () => void
}

function PromptMessageCard({
  message,
  variableGroups,
  canDelete,
  copied,
  disabled,
  unstyled,
  onRoleChange,
  onTextChange,
  onCopy,
  onExpand,
  onDelete
}: PromptMessageCardProps): ReactNode {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const referencedVars = useMemo(() => extractTemplateVariables(message.text), [message.text])
  const tokenEstimate = Math.max(0, Math.ceil(message.text.trim().length / 4))

  const insertVariableAtCursor = (key: string) => {
    const token = `{{${key}}}`
    const el = textareaRef.current
    if (!el) {
      onTextChange(`${message.text}${token}`)
      return
    }
    const start = el.selectionStart ?? message.text.length
    const end = el.selectionEnd ?? start
    const next = `${message.text.slice(0, start)}${token}${message.text.slice(end)}`
    onTextChange(next)
    window.requestAnimationFrame(() => {
      el.focus()
      const cursor = start + token.length
      el.setSelectionRange(cursor, cursor)
    })
  }

  return (
    <div data-role={message.role} className={cx(!unstyled && 'kumi-wf-prompt-card') || undefined}>
      <div className={cx(!unstyled && 'kumi-wf-prompt-card-head') || undefined}>
        <div className={cx(!unstyled && 'kumi-wf-prompt-role-select') || undefined}>
          <SelectAdapter
            value={message.role}
            options={ROLE_OPTIONS}
            size="sm"
            disabled={disabled}
            ariaLabel="Message role"
            unstyled={unstyled}
            onValueChange={(nextRole) => {
              if (nextRole === 'system' || nextRole === 'user' || nextRole === 'assistant') {
                onRoleChange(nextRole)
              }
            }}
          />
        </div>

        <span className={cx(!unstyled && 'kumi-wf-prompt-token-count') || undefined}>
          ~{tokenEstimate} tok
        </span>

        <div className={cx(!unstyled && 'kumi-wf-prompt-card-tools') || undefined}>
          {!disabled ? (
            <PromptVariablePopover
              variableGroups={variableGroups}
              unstyled={unstyled}
              onInsert={insertVariableAtCursor}
            />
          ) : null}

          <TooltipAdapter label={copied ? 'Copied' : 'Copy prompt'} unstyled={unstyled}>
            <button
              type="button"
              aria-label={copied ? 'Copied' : 'Copy prompt'}
              onClick={onCopy}
              className={cx(!unstyled && 'kumi-wf-prompt-tool-btn') || undefined}
            >
              {copied ? (
                <Check size={12} aria-hidden="true" />
              ) : (
                <Copy size={12} aria-hidden="true" />
              )}
            </button>
          </TooltipAdapter>

          <TooltipAdapter label="Expand editor" unstyled={unstyled}>
            <button
              type="button"
              aria-label="Expand editor"
              onClick={onExpand}
              className={cx(!unstyled && 'kumi-wf-prompt-tool-btn') || undefined}
            >
              <Maximize2 size={12} aria-hidden="true" />
            </button>
          </TooltipAdapter>

          {canDelete ? (
            <TooltipAdapter label="Delete message" unstyled={unstyled}>
              <button
                type="button"
                aria-label="Delete message"
                onClick={onDelete}
                data-danger=""
                className={cx(!unstyled && 'kumi-wf-prompt-tool-btn') || undefined}
              >
                <Trash2 size={12} aria-hidden="true" />
              </button>
            </TooltipAdapter>
          ) : null}
        </div>
      </div>

      <textarea
        ref={textareaRef}
        value={message.text}
        disabled={disabled}
        rows={message.role === 'system' ? 4 : 3}
        placeholder="Write your prompt here. Click {x} to insert variables…"
        onChange={(event) => onTextChange(event.target.value)}
        className={cx(!unstyled && 'kumi-wf-prompt-textarea') || undefined}
      />

      {referencedVars.length > 0 ? (
        <div className={cx(!unstyled && 'kumi-wf-prompt-var-strip') || undefined}>
          {referencedVars.map((varKey) => (
            <span key={varKey} className={cx(!unstyled && 'kumi-wf-prompt-var-pill') || undefined}>
              <Braces size={10} aria-hidden="true" />
              <span>{varKey}</span>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

interface PromptVariablePopoverProps {
  readonly variableGroups: readonly WorkflowVariableGroup[]
  readonly unstyled: boolean
  readonly onInsert: (key: string) => void
}

function PromptVariablePopover({
  variableGroups,
  unstyled,
  onInsert
}: PromptVariablePopoverProps): ReactNode {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return variableGroups.filter((g) => g.variables.length > 0)
    return variableGroups
      .map((g) => ({
        ...g,
        variables: g.variables.filter(
          (v) => v.key.toLowerCase().includes(q) || v.name.toLowerCase().includes(q)
        )
      }))
      .filter((g) => g.variables.length > 0)
  }, [query, variableGroups])

  return (
    <PopoverAdapter
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery('')
      }}
      side="bottom"
      align="end"
      sideOffset={4}
      initialFocus={inputRef}
      unstyled={unstyled}
      ariaLabel="Insert variable"
      popupClassName={cx(!unstyled && 'kumi-wf-var-popover') || undefined}
      trigger={
        <button
          type="button"
          aria-label="Insert variable"
          title="Insert variable"
          className={cx(!unstyled && 'kumi-wf-prompt-tool-btn') || undefined}
        >
          <Braces size={12} aria-hidden="true" />
        </button>
      }
    >
      <div className={cx(!unstyled && 'kumi-wf-var-search-row') || undefined}>
        <Search
          size={12}
          aria-hidden="true"
          className={cx(!unstyled && 'kumi-wf-var-search-icon') || undefined}
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          placeholder="Insert variable…"
          aria-label="Filter variables"
          onChange={(event) => setQuery(event.target.value)}
          className={cx(!unstyled && 'kumi-wf-var-search-input') || undefined}
        />
      </div>
      <div className={cx(!unstyled && 'kumi-wf-var-list') || undefined}>
        {filtered.length === 0 ? (
          <div className={cx(!unstyled && 'kumi-wf-var-empty') || undefined}>
            No matching variables.
          </div>
        ) : (
          filtered.map((group) => (
            <div key={group.id} className={cx(!unstyled && 'kumi-wf-var-group') || undefined}>
              <div className={cx(!unstyled && 'kumi-wf-var-group-title') || undefined}>
                <span>{group.title}</span>
              </div>
              {group.variables.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => {
                    onInsert(v.key)
                    setOpen(false)
                    setQuery('')
                  }}
                  className={cx(!unstyled && 'kumi-wf-var-option') || undefined}
                >
                  <Braces
                    size={11}
                    aria-hidden="true"
                    className={cx(!unstyled && 'kumi-wf-var-option-icon') || undefined}
                  />
                  <span className={cx(!unstyled && 'kumi-wf-var-option-name') || undefined}>
                    {v.name}
                  </span>
                  <span className={cx(!unstyled && 'kumi-wf-var-option-type') || undefined}>
                    {v.type}
                  </span>
                </button>
              ))}
            </div>
          ))
        )}
      </div>
    </PopoverAdapter>
  )
}
