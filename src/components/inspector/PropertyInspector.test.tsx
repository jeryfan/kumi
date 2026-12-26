// Unit tests for PropertyInspector (@jeryfan/kumi/inspector).
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KumiProvider } from '../../provider/index.js'
import { PropertyInspector } from './PropertyInspector.js'
import type { InspectorSection, InspectorValues } from './types.js'

afterEach(cleanup)

const SAMPLE_SECTIONS: readonly InspectorSection[] = [
  {
    id: 'general',
    title: 'General',
    description: 'Core model and response settings',
    fields: [
      {
        key: 'title',
        label: 'Title',
        kind: 'text',
        defaultValue: 'LLM Synthesizer',
        validate: (value) =>
          typeof value === 'string' && value.trim().length === 0 ? 'Title is required' : null
      },
      {
        key: 'model',
        label: 'Model',
        kind: 'select',
        defaultValue: 'claude-sonnet-4',
        options: [
          {
            value: 'claude-sonnet-4',
            label: 'Claude Sonnet 4',
            description: 'Balanced'
          },
          {
            value: 'gemini-2.5-pro',
            label: 'Gemini 2.5 Pro',
            description: 'Reasoning'
          },
          { value: 'gpt-4.1', label: 'GPT-4.1' }
        ]
      },
      {
        key: 'temperature',
        label: 'Temperature',
        kind: 'slider',
        min: 0,
        max: 1,
        step: 0.1,
        defaultValue: 0.2
      },
      {
        key: 'stream',
        label: 'Stream output',
        kind: 'boolean',
        defaultValue: true
      }
    ]
  },
  {
    id: 'advanced',
    title: 'Advanced',
    defaultCollapsed: true,
    fields: [
      {
        key: 'timeoutMs',
        label: 'Timeout',
        kind: 'number',
        min: 500,
        max: 30000,
        step: 100,
        unit: 'ms',
        defaultValue: 4000
      },
      {
        key: 'fields',
        label: 'Input fields',
        kind: 'tags',
        defaultValue: ['user_query', 'locale']
      },
      {
        key: 'headers',
        label: 'Headers',
        kind: 'kv',
        defaultValue: [
          { key: 'X-Trace', value: 'enabled' },
          { key: 'X-Env', value: 'prod' },
          { key: 'X-Region', value: 'us-east' }
        ]
      },
      {
        key: 'accent',
        label: 'Accent',
        kind: 'color',
        defaultValue: '#4b718a'
      },
      {
        key: 'debugSecret',
        label: 'Debug secret',
        kind: 'text',
        hidden: (values) => values.stream !== false
      },
      {
        key: 'nodeId',
        label: 'Node ID',
        kind: 'readonly',
        defaultValue: 'node-llm'
      }
    ]
  }
]

function ControlledInspectorHarness() {
  const [values, setValues] = useState<InspectorValues>({
    title: 'LLM Synthesizer',
    model: 'claude-sonnet-4',
    temperature: 0.2,
    stream: true,
    timeoutMs: 4000,
    fields: ['user_query', 'locale'],
    headers: [
      { key: 'X-Trace', value: 'enabled' },
      { key: 'X-Env', value: 'prod' },
      { key: 'X-Region', value: 'us-east' }
    ],
    accent: '#4b718a',
    nodeId: 'node-llm'
  })

  return (
    <KumiProvider>
      <PropertyInspector
        sections={SAMPLE_SECTIONS}
        values={values}
        onValuesChange={(next) => setValues(next)}
      />
    </KumiProvider>
  )
}

function ExternalUndoNumberHarness() {
  const [timeoutMs, setTimeoutMs] = useState(4000)
  const onChange = vi.fn((next: Record<string, unknown>) => {
    if (typeof next.timeoutMs === 'number') setTimeoutMs(next.timeoutMs)
  })
  return (
    <div>
      <button type="button" onClick={() => setTimeoutMs(2000)}>
        External Undo
      </button>
      <PropertyInspector
        sections={SAMPLE_SECTIONS}
        defaultCollapsedSections={[]}
        values={{ timeoutMs }}
        onValuesChange={onChange}
      />
    </div>
  )
}

describe('PropertyInspector', () => {
  it('renders standalone without KumiProvider, displays section description, and retains focus on single reset', () => {
    const handleChange = vi.fn()
    render(<PropertyInspector sections={SAMPLE_SECTIONS} onValuesChange={handleChange} />)

    const region = screen.getByRole('region', { name: 'Property inspector' })
    expect(region.getAttribute('data-kumi-scope')).toBe('')
    expect(screen.getByText('Core model and response settings')).toBeTruthy()

    const advancedBtn = screen.getByRole('button', { name: 'Advanced' })
    expect(advancedBtn.getAttribute('aria-expanded')).toBe('false')
    expect(advancedBtn.getAttribute('aria-controls')).toBeNull()

    const titleInput = screen.getByLabelText('Title')
    fireEvent.change(titleInput, { target: { value: 'Router Node' } })

    expect(handleChange).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Router Node' }),
      expect.objectContaining({
        key: 'title',
        value: 'Router Node',
        source: 'edit'
      })
    )
    expect(screen.getByText('1 modified')).toBeTruthy()

    // Reset single field restores value and transfers focus back to Title input (never document.body)
    fireEvent.click(screen.getByRole('button', { name: 'Reset Title to default' }))
    expect(titleInput).toHaveProperty('value', 'LLM Synthesizer')
    expect(screen.queryByText('1 modified')).toBeNull()
    expect(document.activeElement).toBe(titleInput)
  })

  it('supports controlled edits, Reset All batch detail via onChange, and retains focus on Reset All', () => {
    render(<ControlledInspectorHarness />)

    const streamSwitch = screen.getByRole('switch', { name: 'Stream output' })
    expect(streamSwitch.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(streamSwitch)
    expect(streamSwitch.getAttribute('aria-checked')).toBe('false')

    const titleInput = screen.getByLabelText('Title')
    fireEvent.change(titleInput, { target: { value: '' } })
    expect(screen.getByRole('alert').textContent).toContain('Title is required')
    expect(titleInput.getAttribute('aria-invalid')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Advanced' }))
    expect(screen.getByLabelText('Debug secret')).toBeTruthy()

    // Reset All without onResetAll still resets all fields via onChange(nextRecord, { source: 'reset-all' })
    expect(screen.getByText('2 modified')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }))
    expect(titleInput).toHaveProperty('value', 'LLM Synthesizer')
    expect(streamSwitch.getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.activeElement).toBe(
      screen.getByRole('searchbox', { name: 'Filter properties' })
    )
  })

  it('filters across collapsed sections and clears search restoring focus', () => {
    render(<PropertyInspector sections={SAMPLE_SECTIONS} />)

    expect(screen.queryByLabelText('Timeout')).toBeNull()

    const searchInput = screen.getByRole('searchbox', {
      name: 'Filter properties'
    })
    fireEvent.change(searchInput, { target: { value: 'timeout' } })

    expect(screen.getByLabelText('Timeout')).toBeTruthy()
    expect(screen.queryByLabelText('Title')).toBeNull()

    fireEvent.change(searchInput, { target: { value: 'zzzz-no-match' } })
    expect(screen.getByText('No matching properties.')).toBeTruthy()

    fireEvent.click(screen.getByText('Clear filter'))
    expect(screen.getByLabelText('Title')).toBeTruthy()
    expect(document.activeElement).toBe(searchInput)
  })

  it('handles NumberControl external undo sync, no-op blur suppression, keyboard stepping, and clamping', () => {
    const onChange = vi.fn()
    render(
      <PropertyInspector
        sections={SAMPLE_SECTIONS}
        defaultCollapsedSections={[]}
        onValuesChange={onChange}
      />
    )

    const timeoutInput = screen.getByLabelText('Timeout')
    // Focus + blur without edits must emit zero onChange calls
    fireEvent.focus(timeoutInput)
    fireEvent.blur(timeoutInput)
    expect(onChange).not.toHaveBeenCalled()

    // Keyboard stepping with ArrowUp (+100) and Escape revert
    fireEvent.focus(timeoutInput)
    fireEvent.keyDown(timeoutInput, { key: 'ArrowUp' })
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ timeoutMs: 4100 }),
      expect.objectContaining({ key: 'timeoutMs', value: 4100 })
    )

    // Clamping above max (30000) on commit
    fireEvent.change(timeoutInput, { target: { value: '99999' } })
    fireEvent.blur(timeoutInput)
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ timeoutMs: 30000 }),
      expect.objectContaining({ key: 'timeoutMs', value: 30000 })
    )

    cleanup()

    // External update while focused resets stale draft and does not clobber on blur
    render(<ExternalUndoNumberHarness />)
    const focusedInput = screen.getByLabelText('Timeout')
    fireEvent.focus(focusedInput)
    fireEvent.click(screen.getByRole('button', { name: 'External Undo' }))
    expect(focusedInput).toHaveProperty('value', '2000')
    fireEvent.blur(focusedInput)
    expect(focusedInput).toHaveProperty('value', '2000')
  })

  it('supports pointer scrub on number labels and cleans up listeners + fires blur on unmount', () => {
    const onChange = vi.fn()
    const onFieldFocus = vi.fn()
    const onFieldBlur = vi.fn()
    const { unmount } = render(
      <PropertyInspector
        sections={SAMPLE_SECTIONS}
        defaultCollapsedSections={[]}
        onValuesChange={onChange}
        onFieldFocus={onFieldFocus}
        onFieldBlur={onFieldBlur}
      />
    )

    const label = screen.getByText('Timeout')
    fireEvent.pointerDown(label, { button: 0, clientX: 100, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 105, pointerId: 1 })
    fireEvent.pointerMove(window, { clientX: 113, pointerId: 1 })
    expect(onFieldFocus).toHaveBeenCalledWith('timeoutMs')
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ timeoutMs: 4200 }),
      expect.objectContaining({ key: 'timeoutMs', value: 4200 })
    )

    // Unmounting mid-scrub must clean up and close the open transaction
    unmount()
    expect(onFieldBlur).toHaveBeenCalledWith('timeoutMs')
  })

  it('handles select dropdown, slider, comma-separated tags, and stable middle-row KV removal', async () => {
    const handleChange = vi.fn()
    render(
      <KumiProvider>
        <PropertyInspector
          sections={SAMPLE_SECTIONS}
          defaultCollapsedSections={[]}
          onValuesChange={handleChange}
        />
      </KumiProvider>
    )

    // Slider
    const slider = screen.getByLabelText('Temperature')
    fireEvent.change(slider, { target: { value: '0.7' } })
    expect(handleChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ temperature: 0.7 }),
      expect.objectContaining({ key: 'temperature', value: 0.7 })
    )

    // Tags comma paste splitting + dedupe + remove
    const tagsInput = screen.getByLabelText('Input fields')
    fireEvent.change(tagsInput, {
      target: { value: 'session_id, trace_id, locale,' }
    })
    expect(screen.getByText('session_id')).toBeTruthy()
    expect(screen.getByText('trace_id')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove locale' }))
    expect(screen.queryByText('locale')).toBeNull()
    expect(document.activeElement).toBe(tagsInput)

    // KV middle-row removal preserves DOM node identity of trailing row
    const thirdRowInput = screen.getByLabelText('Headers key 3')
    fireEvent.click(screen.getByRole('button', { name: 'Remove entry 2' }))
    expect(screen.getByLabelText('Headers key 2')).toBe(thirdRowInput)

    // Select via SelectAdapter
    fireEvent.click(screen.getByRole('combobox', { name: 'Model' }))
    const geminiOption = await screen.findByRole('option', { name: /Gemini 2\.5 Pro/ })
    fireEvent.pointerDown(geminiOption)
    fireEvent.pointerUp(geminiOption)
    fireEvent.click(geminiOption)
    await waitFor(() => {
      expect(handleChange).toHaveBeenLastCalledWith(
        expect.objectContaining({ model: 'gemini-2.5-pro' }),
        expect.objectContaining({ key: 'model', value: 'gemini-2.5-pro' })
      )
    })
  })

  it('invokes onFieldFocus/onFieldBlur cleanly, supports color swatch click, and fires blur on unmount', () => {
    const onFieldFocus = vi.fn()
    const onFieldBlur = vi.fn()
    const onChange = vi.fn()
    const { unmount } = render(
      <PropertyInspector
        sections={SAMPLE_SECTIONS}
        defaultCollapsedSections={[]}
        onFieldFocus={onFieldFocus}
        onFieldBlur={onFieldBlur}
        onValuesChange={onChange}
      />
    )

    const titleInput = screen.getByLabelText('Title')
    fireEvent.focus(titleInput)
    expect(onFieldFocus).toHaveBeenCalledWith('title')

    fireEvent.click(screen.getByRole('button', { name: '#2563eb' }))
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ accent: '#2563eb' }),
      expect.objectContaining({ key: 'accent', value: '#2563eb' })
    )

    // Unmounting while Title is focused triggers cleanup blur
    unmount()
    expect(onFieldBlur).toHaveBeenCalledWith('title')
  })

  it('supports unstyled mode, custom classNames, custom labels, readOnly tags group, and standalone RTL inheritance', () => {
    const { container } = render(
      <div dir="rtl">
        <PropertyInspector
          sections={SAMPLE_SECTIONS}
          defaultCollapsedSections={[]}
          readOnly
          unstyled
          classNames={{ root: 'custom-root', section: 'custom-sec' }}
          labels={{ region: 'Propriétés', searchPlaceholder: 'Rechercher…' }}
        />
      </div>
    )

    const region = screen.getByRole('region', { name: 'Propriétés' })
    expect(region.getAttribute('data-kumi-scope')).toBeNull()
    expect(region.getAttribute('dir')).toBeNull()
    expect(region.className).toContain('custom-root')
    expect(container.querySelector('.kumi-inspector')).toBeNull()
    expect(screen.getByPlaceholderText('Rechercher…')).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Input fields' })).toBeTruthy()
  })

  it('supports variable picker and template fields with variable insertion and unresolved ref detection', () => {
    const onChange = vi.fn()
    const variableSections: readonly InspectorSection[] = [
      {
        id: 'vars',
        title: 'Bindings',
        fields: [
          {
            key: 'sourceVar',
            label: 'Query source',
            kind: 'variable',
            defaultValue: '',
            variables: [
              {
                key: 'start.query',
                name: 'query',
                group: 'Start',
                valueType: 'string'
              },
              {
                key: 'kb.score',
                name: 'score',
                group: 'Knowledge',
                valueType: 'number'
              }
            ]
          },
          {
            key: 'prompt',
            label: 'Prompt template',
            kind: 'template',
            defaultValue: 'Check {{unknown.key}}',
            variables: [
              {
                key: 'start.query',
                name: 'query',
                group: 'Start',
                valueType: 'string'
              }
            ]
          }
        ]
      }
    ]

    render(
      <KumiProvider>
        <PropertyInspector sections={variableSections} onValuesChange={onChange} />
      </KumiProvider>
    )

    // Pick a variable in 'variable' field.
    fireEvent.click(screen.getByRole('button', { name: 'Query source' }))
    fireEvent.click(screen.getByRole('option', { name: /score/i }))
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceVar: 'kb.score' }),
      expect.objectContaining({ key: 'sourceVar', value: 'kb.score' })
    )

    // Clear the selected variable cleanly.
    fireEvent.click(screen.getByRole('button', { name: 'Clear variable' }))
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceVar: '' }),
      expect.objectContaining({ key: 'sourceVar', value: '' })
    )

    // Template field flags unresolved ref and inserts upstream variable via {x} picker.
    const unresolvedChip = screen.getByTitle('Unresolved variable')
    expect(unresolvedChip.textContent).toContain('unknown.key')

    fireEvent.click(screen.getByRole('button', { name: 'Insert variable' }))
    fireEvent.click(screen.getByRole('option', { name: /query/i }))
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining('{{start.query}}')
      }),
      expect.objectContaining({ key: 'prompt' })
    )
  })

  it('flags unresolved bindings when variables list is explicitly empty (disconnected node)', () => {
    render(
      <PropertyInspector
        sections={[
          {
            id: 'bindings',
            title: 'Bindings',
            fields: [
              {
                key: 'sourceVar',
                label: 'Source variable',
                kind: 'variable',
                variables: []
              },
              {
                key: 'prompt',
                label: 'Prompt',
                kind: 'template',
                variables: []
              }
            ]
          }
        ]}
        values={{
          sourceVar: 'deleted.field',
          prompt: 'Hello {{deleted.field}}'
        }}
      />
    )

    const varTrigger = screen.getByRole('button', { name: 'Source variable' })
    expect(varTrigger.hasAttribute('data-unresolved')).toBe(true)
    expect(varTrigger.getAttribute('aria-invalid')).toBe('true')

    const unresolvedEls = screen.getAllByTitle('Unresolved variable')
    expect(unresolvedEls.length).toBe(2)
    const unresolvedChip = unresolvedEls.find((el) => el.tagName === 'SPAN')
    expect(unresolvedChip?.textContent).toContain('deleted.field')
    expect(unresolvedChip?.hasAttribute('data-unresolved')).toBe(true)
  })

  it('supports custom labels.templateSlashHint and opt-in captureTab Tab/Shift+Tab indentation with Escape exit on kind="code" textareas', () => {
    const onChange = vi.fn()
    render(
      <PropertyInspector
        sections={[
          {
            id: 'dev',
            title: 'Developer',
            fields: [
              {
                key: 'prompt',
                label: 'Prompt',
                kind: 'template',
                defaultValue: '',
                variables: [{ key: 'input.text', name: 'text', group: 'Start' }]
              },
              {
                key: 'script',
                label: 'Script',
                kind: 'code',
                captureTab: true,
                defaultValue: 'line1\nline2'
              }
            ]
          }
        ]}
        labels={{ templateSlashHint: 'Press / for vars' }}
        onValuesChange={onChange}
      />
    )

    expect(screen.getByText('Press / for vars')).toBeTruthy()
    expect(screen.queryByText('Type /')).toBeNull()

    // Why: Narrow HTMLElement to HTMLTextAreaElement for selectionStart/selectionEnd assertions.
    const codeArea = screen.getByLabelText('Script') as HTMLTextAreaElement
    codeArea.setSelectionRange(0, 0)
    fireEvent.keyDown(codeArea, { key: 'Tab' })
    expect(codeArea.value).toBe('  line1\nline2')
    expect(codeArea.selectionStart).toBe(2)

    // Multi-line selection indent & Shift+Tab outdent
    codeArea.setSelectionRange(0, codeArea.value.length)
    fireEvent.keyDown(codeArea, { key: 'Tab' })
    expect(codeArea.value).toBe('    line1\n  line2')

    codeArea.setSelectionRange(0, codeArea.value.length)
    fireEvent.keyDown(codeArea, { key: 'Tab', shiftKey: true })
    expect(codeArea.value).toBe('  line1\nline2')

    // Escape arms one-shot focus exit even when captureTab is enabled
    fireEvent.keyDown(codeArea, { key: 'Escape' })
    const escapedTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    act(() => {
      codeArea.dispatchEvent(escapedTab)
    })
    expect(escapedTab.defaultPrevented).toBe(false)
    expect(codeArea.value).toBe('  line1\nline2')
  })

  it('resets fields with special characters (quotes/backslashes) in field.key without throwing DOMException', () => {
    const specialKey = 'foo"bar\\baz'
    const onChange = vi.fn()
    render(
      <PropertyInspector
        sections={[
          {
            id: 'special',
            title: 'Special',
            fields: [
              {
                key: specialKey,
                label: 'Quoted Key',
                kind: 'text',
                defaultValue: 'initial'
              }
            ]
          }
        ]}
        onValuesChange={onChange}
      />
    )

    const input = screen.getByLabelText('Quoted Key')
    fireEvent.change(input, { target: { value: 'edited' } })
    expect(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Reset Quoted Key to default' }))
    }).not.toThrow()
    expect(input).toHaveProperty('value', 'initial')
    expect(document.activeElement).toBe(input)
  })

  it('restores focus cleanly on Reset in unstyled mode for both direct controls and KV groups via data-slot fallback', () => {
    render(
      <PropertyInspector
        unstyled
        sections={[
          {
            id: 'headless',
            title: 'Headless',
            fields: [
              {
                key: 'title',
                label: 'Title',
                kind: 'text',
                defaultValue: 'Alpha'
              },
              {
                key: 'env',
                label: 'Env',
                kind: 'kv',
                defaultValue: [{ key: 'NODE_ENV', value: 'prod' }]
              }
            ]
          }
        ]}
      />
    )

    const titleInput = screen.getByLabelText('Title')
    fireEvent.change(titleInput, { target: { value: 'Beta' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reset Title to default' }))
    expect(titleInput).toHaveProperty('value', 'Alpha')
    expect(document.activeElement).toBe(titleInput)

    // KV container is non-focusable -> exercises [data-slot="field"] + [data-slot="field-control"] fallback without .kumi-* classes
    const envKeyInput = screen.getByLabelText('Env key 1')
    fireEvent.change(envKeyInput, { target: { value: 'CUSTOM' } })
    fireEvent.click(screen.getByRole('button', { name: 'Reset Env to default' }))
    expect(screen.getByLabelText('Env key 1')).toHaveProperty('value', 'NODE_ENV')
    expect(document.activeElement).toBe(screen.getByLabelText('Env key 1'))
  })

  it('fires onFieldFocus and onFieldBlur cleanly for boolean (SwitchAdapter) and select (SelectAdapter) fields', () => {
    const onFieldFocus = vi.fn()
    const onFieldBlur = vi.fn()
    render(
      <PropertyInspector
        sections={SAMPLE_SECTIONS}
        onFieldFocus={onFieldFocus}
        onFieldBlur={onFieldBlur}
      />
    )

    const switchEl = screen.getByRole('switch', { name: 'Stream output' })
    fireEvent.focus(switchEl)
    expect(onFieldFocus).toHaveBeenCalledWith('stream')
    fireEvent.blur(switchEl)
    expect(onFieldBlur).toHaveBeenCalledWith('stream')

    const selectEl = screen.getByRole('combobox', { name: 'Model' })
    fireEvent.focus(selectEl)
    expect(onFieldFocus).toHaveBeenCalledWith('model')
    fireEvent.blur(selectEl)
    expect(onFieldBlur).toHaveBeenCalledWith('model')
  })

  it('guards number-label scrub against mismatched pointerId and cancels cleanly when buttons === 0', () => {
    const onChange = vi.fn()
    const onFieldFocus = vi.fn()
    const onFieldBlur = vi.fn()
    render(
      <PropertyInspector
        sections={SAMPLE_SECTIONS}
        defaultCollapsedSections={[]}
        onValuesChange={onChange}
        onFieldFocus={onFieldFocus}
        onFieldBlur={onFieldBlur}
      />
    )

    const label = screen.getByText('Timeout')
    fireEvent.pointerDown(label, { button: 0, buttons: 1, clientX: 100, pointerId: 1 })
    // Second pointer with different pointerId must be ignored
    fireEvent.pointerMove(window, { clientX: 200, pointerId: 2, buttons: 1 })
    expect(onChange).not.toHaveBeenCalled()

    // Active pointer begins scrubbing
    fireEvent.pointerMove(window, { clientX: 105, pointerId: 1, buttons: 1 })
    fireEvent.pointerMove(window, { clientX: 113, pointerId: 1, buttons: 1 })
    expect(onFieldFocus).toHaveBeenCalledWith('timeoutMs')
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ timeoutMs: 4200 }),
      expect.objectContaining({ key: 'timeoutMs', value: 4200 })
    )

    // Releasing mouse button outside window (buttons === 0) cancels scrub and closes focus transaction
    fireEvent.pointerMove(window, { clientX: 140, pointerId: 1, buttons: 0 })
    expect(onFieldBlur).toHaveBeenCalledWith('timeoutMs')
    const callsAfterRelease = onChange.mock.calls.length
    fireEvent.pointerMove(window, { clientX: 180, pointerId: 1, buttons: 1 })
    expect(onChange.mock.calls.length).toBe(callsAfterRelease)
  })

  it('propagates standalone dir="rtl" via DirectionAdapter to portaled SelectAdapter and VariablePickerPopover', async () => {
    render(
      <PropertyInspector
        dir="rtl"
        sections={[
          {
            id: 'rtl-sec',
            title: 'RTL',
            fields: [
              {
                key: 'model',
                label: 'Model',
                kind: 'select',
                defaultValue: 'a',
                options: [
                  { value: 'a', label: 'Alpha' },
                  { value: 'b', label: 'Beta' }
                ]
              }
            ]
          }
        ]}
      />
    )

    fireEvent.click(screen.getByRole('combobox', { name: 'Model' }))
    const betaOpt = await screen.findByRole('option', { name: /Beta/ })
    expect(betaOpt.closest('[dir="rtl"]')).toBeTruthy()
  })

  it('guards TagsControl and VariablePickerPopover during CJK IME composition', () => {
    const onChange = vi.fn()
    render(
      <PropertyInspector
        sections={[
          {
            id: 'ime',
            title: 'IME',
            fields: [
              {
                key: 'tags',
                label: 'Tags',
                kind: 'tags',
                defaultValue: ['existing']
              },
              {
                key: 'varField',
                label: 'Binding',
                kind: 'variable',
                defaultValue: '',
                variables: [{ key: 'node.out', name: 'out' }]
              }
            ]
          }
        ]}
        onValuesChange={onChange}
      />
    )

    // TagsControl ignores Enter and comma while IME composing
    const tagsInput = screen.getByLabelText('Tags')
    fireEvent.compositionStart(tagsInput)
    fireEvent.change(tagsInput, { target: { value: '日本語,' } })
    fireEvent.keyDown(tagsInput, { key: 'Enter' })
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.compositionEnd(tagsInput)
    fireEvent.keyDown(tagsInput, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ tags: ['existing', '日本語'] }),
      expect.objectContaining({ key: 'tags' })
    )

    onChange.mockClear()

    // VariablePickerPopover ignores Enter while IME composing
    fireEvent.click(screen.getByRole('button', { name: 'Binding' }))
    const search = screen.getByRole('combobox', { name: 'Search variables…' })
    fireEvent.compositionStart(search)
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.compositionEnd(search)
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ varField: 'node.out' }),
      expect.objectContaining({ key: 'varField', value: 'node.out' })
    )
  })

  it('does not hijack Home/End in VariablePickerPopover search input and supports custom labels.variablesGroup', () => {
    render(
      <PropertyInspector
        sections={[
          {
            id: 'vars',
            title: 'Vars',
            fields: [
              {
                key: 'binding',
                label: 'Binding',
                kind: 'variable',
                defaultValue: '',
                variables: [
                  { key: 'a', name: 'alpha' },
                  { key: 'b', name: 'beta' }
                ]
              }
            ]
          }
        ]}
        labels={{ variablesGroup: 'Inputs' }}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Binding' }))
    expect(screen.getByText('Inputs')).toBeTruthy()
    expect(screen.queryByText('Variables')).toBeNull()

    const search = screen.getByRole('combobox', { name: 'Search variables…' })
    const homeEvt = new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true })
    search.dispatchEvent(homeEvt)
    expect(homeEvt.defaultPrevented).toBe(false)

    const endEvt = new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })
    search.dispatchEvent(endEvt)
    expect(endEvt.defaultPrevented).toBe(false)
  })

  it('preserves React 19 ref cleanup callback via mergeRefs', () => {
    const cleanupSpy = vi.fn()
    const refCallback = vi.fn(() => cleanupSpy)
    const { unmount } = render(<PropertyInspector ref={refCallback} sections={SAMPLE_SECTIONS} />)

    expect(refCallback).toHaveBeenCalledTimes(1)
    expect(cleanupSpy).not.toHaveBeenCalled()
    unmount()
    expect(cleanupSpy).toHaveBeenCalledTimes(1)
  })

  it('focuses the numeric input when clicking an in-flow unit suffix and exposes wrapper state attributes', () => {
    const { container } = render(
      <PropertyInspector
        sections={[
          {
            id: 'limits',
            title: 'Limits',
            fields: [
              {
                key: 'maxTokens',
                label: 'Max tokens',
                kind: 'number',
                unit: 'tokens',
                defaultValue: 4096
              },
              {
                key: 'rateLimit',
                label: 'Rate limit',
                kind: 'number',
                unit: 'req/s',
                defaultValue: 60,
                readOnly: true
              }
            ]
          }
        ]}
      />
    )

    const tokenInput = screen.getByLabelText('Max tokens')
    const tokenUnit = screen.getByText('tokens')
    expect(tokenInput.className).toContain('kumi-inspector-number-input')
    expect(tokenInput.className).not.toContain('kumi-inspector-input')
    fireEvent.mouseDown(tokenUnit, { button: 0 })
    expect(document.activeElement).toBe(tokenInput)

    const wrappers = container.querySelectorAll('.kumi-inspector-number-wrap')
    expect(wrappers[0]?.getAttribute('data-readonly')).toBeNull()
    expect(wrappers[1]?.getAttribute('data-readonly')).toBe('true')
  })

  it('guards template slash trigger during IME composition and resets open picker when readOnly toggles on', () => {
    const onValuesChange = vi.fn()
    const sections: readonly InspectorSection[] = [
      {
        id: 'tpl',
        title: 'Template',
        fields: [
          {
            key: 'prompt',
            label: 'Prompt',
            kind: 'template',
            defaultValue: 'Hi ',
            variables: [{ key: 'user.name', name: 'name', group: 'User', valueType: 'string' }]
          }
        ]
      }
    ]

    const { rerender } = render(
      <KumiProvider>
        <PropertyInspector sections={sections} onValuesChange={onValuesChange} />
      </KumiProvider>
    )

    const textarea = screen.getByLabelText('Prompt') as HTMLTextAreaElement // Why: template field renders a native textarea control.

    // Typing `/` during IME composition must NOT open the variable picker
    fireEvent.compositionStart(textarea)
    fireEvent.change(textarea, { target: { value: 'Hi /', selectionStart: 4 } })
    expect(screen.queryByRole('listbox', { name: 'Insert variable' })).toBeNull()
    fireEvent.compositionEnd(textarea)

    // Typing `/` after composition ends opens the variable picker cleanly
    fireEvent.change(textarea, { target: { value: 'Hi / ', selectionStart: 5 } })
    fireEvent.change(textarea, { target: { value: 'Hi / /', selectionStart: 6 } })
    expect(screen.getByRole('listbox', { name: 'Insert variable' })).toBeTruthy()

    // Locking the inspector closes the picker and prevents stale reopen on unlock
    rerender(
      <KumiProvider>
        <PropertyInspector sections={sections} readOnly onValuesChange={onValuesChange} />
      </KumiProvider>
    )
    expect(screen.queryByRole('listbox', { name: 'Insert variable' })).toBeNull()

    rerender(
      <KumiProvider>
        <PropertyInspector sections={sections} readOnly={false} onValuesChange={onValuesChange} />
      </KumiProvider>
    )
    expect(screen.queryByRole('listbox', { name: 'Insert variable' })).toBeNull()
  })

  it('fires both onValuesChange and onResetAll when resetting all modified fields', () => {
    const callOrder: string[] = []
    const onValuesChange = vi.fn((_next: Record<string, unknown>, _detail: unknown) => {
      callOrder.push('onValuesChange')
    })
    const onResetAll = vi.fn((_next: Record<string, unknown>) => {
      callOrder.push('onResetAll')
    })

    function ControlledResetHarness() {
      const [values, setValues] = useState<InspectorValues>({
        title: 'Custom Title',
        stream: false
      })
      return (
        <PropertyInspector
          sections={SAMPLE_SECTIONS}
          values={values}
          onValuesChange={(next, detail) => {
            onValuesChange(next, detail)
            setValues(next)
          }}
          onResetAll={onResetAll}
        />
      )
    }

    render(<ControlledResetHarness />)
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }))

    expect(onValuesChange).toHaveBeenCalledTimes(1)
    expect(onValuesChange).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'LLM Synthesizer', stream: true }),
      expect.objectContaining({
        key: '*',
        keys: ['title', 'stream'],
        source: 'reset-all'
      })
    )
    expect(onResetAll).toHaveBeenCalledTimes(1)
    expect(onResetAll).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'LLM Synthesizer', stream: true })
    )
    expect(callOrder).toEqual(['onValuesChange', 'onResetAll'])
    expect(screen.getByLabelText('Title')).toHaveProperty('value', 'LLM Synthesizer')
  })

  it('emits onValuesChange when entering 0 into an unset numeric field', () => {
    const onValuesChange = vi.fn()
    render(
      <PropertyInspector
        sections={[
          {
            id: 'nums',
            title: 'Numbers',
            fields: [
              {
                key: 'retries',
                label: 'Retries',
                kind: 'number',
                min: 0,
                max: 5
              }
            ]
          }
        ]}
        values={{}}
        onValuesChange={onValuesChange}
      />
    )

    const retriesInput = screen.getByLabelText('Retries')
    expect(retriesInput).toHaveProperty('value', '')

    // Focus + blur while unset must remain a no-op.
    fireEvent.focus(retriesInput)
    fireEvent.blur(retriesInput)
    expect(onValuesChange).not.toHaveBeenCalled()

    // Entering 0 on an undefined numeric field must emit 0 instead of swallowing it.
    fireEvent.focus(retriesInput)
    fireEvent.change(retriesInput, { target: { value: '0' } })
    expect(onValuesChange).toHaveBeenCalledTimes(1)
    expect(onValuesChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ retries: 0 }),
      expect.objectContaining({
        key: 'retries',
        value: 0,
        previousValue: undefined,
        source: 'edit'
      })
    )
  })

  it('navigates grouped variable options with ArrowDown/ArrowUp in rendered grouped order', () => {
    const onValuesChange = vi.fn()
    render(
      <KumiProvider>
        <PropertyInspector
          sections={[
            {
              id: 'vars',
              title: 'Bindings',
              fields: [
                {
                  key: 'sourceVar',
                  label: 'Source variable',
                  kind: 'variable',
                  defaultValue: '',
                  // Interleaved groups: rendered order is Alpha (a1, a2) then Beta (b1).
                  variables: [
                    { key: 'alpha.one', name: 'one', group: 'Alpha' },
                    { key: 'beta.first', name: 'first', group: 'Beta' },
                    { key: 'alpha.two', name: 'two', group: 'Alpha' }
                  ]
                }
              ]
            }
          ]}
          onValuesChange={onValuesChange}
        />
      </KumiProvider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Source variable' }))
    const search = screen.getByRole('combobox', { name: 'Search variables…' })
    const options = screen.getAllByRole('option')
    expect(options.map((el) => el.textContent)).toEqual(['one', 'two', 'first'])

    // Initial active is Alpha/one (index 0)
    expect(options[0]?.hasAttribute('data-active')).toBe(true)

    // ArrowDown moves to rendered second item Alpha/two (NOT unsorted array index 1 Beta/first)
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    expect(options[1]?.hasAttribute('data-active')).toBe(true)
    expect(search.getAttribute('aria-activedescendant')).toBe(options[1]?.id)

    // ArrowDown again moves to Beta/first
    fireEvent.keyDown(search, { key: 'ArrowDown' })
    expect(options[2]?.hasAttribute('data-active')).toBe(true)

    // ArrowUp returns to Alpha/two and Enter picks alpha.two
    fireEvent.keyDown(search, { key: 'ArrowUp' })
    expect(options[1]?.hasAttribute('data-active')).toBe(true)
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(onValuesChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceVar: 'alpha.two' }),
      expect.objectContaining({ key: 'sourceVar', value: 'alpha.two' })
    )
  })

  it('does not preventDefault on Tab by default for kind="code" fields and uses valid ARIA elements for options and readonly fields', () => {
    const onValuesChange = vi.fn()
    render(
      <KumiProvider>
        <PropertyInspector
          sections={[
            {
              id: 'a11y',
              title: 'Accessibility',
              fields: [
                {
                  key: 'script',
                  label: 'Script',
                  kind: 'code',
                  defaultValue: 'return 1'
                },
                {
                  key: 'binding',
                  label: 'Binding',
                  kind: 'variable',
                  defaultValue: '',
                  variables: [
                    { key: 'ctx.user', name: 'user', group: 'Context', valueType: 'string' },
                    { key: 'ctx.role', name: 'role', group: 'Context', valueType: 'string' }
                  ]
                },
                {
                  key: 'nodeId',
                  label: 'Node ID',
                  kind: 'readonly',
                  defaultValue: 'node-42'
                }
              ]
            }
          ]}
          onValuesChange={onValuesChange}
        />
      </KumiProvider>
    )

    // Tab on kind="code" does NOT call preventDefault() by default (WCAG 2.1.2)
    // Why: Narrow HTMLElement to HTMLTextAreaElement for value/selection assertions.
    const codeArea = screen.getByLabelText('Script') as HTMLTextAreaElement
    codeArea.focus()
    codeArea.setSelectionRange(0, 0)
    const tabEvent = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    act(() => {
      codeArea.dispatchEvent(tabEvent)
    })
    expect(tabEvent.defaultPrevented).toBe(false)
    expect(codeArea.value).toBe('return 1')
    expect(onValuesChange).not.toHaveBeenCalled()

    // Readonly field uses semantic role="group" (not non-semantic <span aria-labelledby>)
    const readonlyGroup = screen.getByRole('group', { name: 'Node ID' })
    expect(readonlyGroup.tagName).toBe('DIV')
    expect(readonlyGroup.textContent).toBe('node-42')
    expect(document.querySelectorAll('span[aria-label], span[aria-labelledby]')).toHaveLength(0)

    // Variable picker options are <div role="option" tabIndex={-1}>, never <button role="option">
    fireEvent.click(screen.getByRole('button', { name: 'Binding' }))
    const listbox = screen.getByRole('listbox', { name: 'Binding' })
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(2)
    for (const opt of options) {
      expect(opt.tagName).toBe('DIV')
      expect(opt.getAttribute('tabindex')).toBe('-1')
    }
    expect(listbox.querySelectorAll('button[role="option"]')).toHaveLength(0)

    // Clicking <div role="option"> still selects cleanly
    const secondOpt = options[1]
    if (!secondOpt) throw new Error('Expected second variable option')
    fireEvent.click(secondOpt)
    expect(onValuesChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ binding: 'ctx.role' }),
      expect.objectContaining({ key: 'binding', value: 'ctx.role' })
    )
  })
})
