// Unit tests for optional KumiProvider, nested inheritance, ref/prop forwarding, and scoped portal host.
import { cleanup, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { useAdapterPortalContainer } from '../adapters/PortalContext.js'
import { KumiProvider, useKumi } from './index.js'

afterEach(() => {
  cleanup()
})

function ContextProbe({ testIdPrefix = '' }: { readonly testIdPrefix?: string }) {
  const ctx = useKumi()
  const adapterContainer = useAdapterPortalContainer()
  const portalKind =
    ctx.portalContainer === null
      ? 'null'
      : 'current' in ctx.portalContainer
        ? ctx.portalContainer.current
          ? 'ref-attached'
          : 'ref-empty'
        : 'element'
  return (
    <div>
      <span data-testid={`${testIdPrefix}dir`}>{ctx.dir}</span>
      <span data-testid={`${testIdPrefix}density`}>{ctx.density}</span>
      <span data-testid={`${testIdPrefix}portal`}>{portalKind}</span>
      <span data-testid={`${testIdPrefix}portal-synced`}>
        {ctx.portalContainer === adapterContainer ? 'yes' : 'no'}
      </span>
    </div>
  )
}

describe('KumiProvider', () => {
  it('works with defaults when no KumiProvider wraps the consumer', () => {
    render(<ContextProbe />)
    expect(screen.getByTestId('dir').textContent).toBe('ltr')
    expect(screen.getByTestId('density').textContent).toBe('comfortable')
    expect(screen.getByTestId('portal').textContent).toBe('null')
    expect(screen.getByTestId('portal-synced').textContent).toBe('yes')
  })

  it('forwards ref and data attributes, sets data-kumi-scope, and syncs PortalContext', () => {
    const providerRef = createRef<HTMLDivElement>()
    const { container } = render(
      <KumiProvider ref={providerRef} data-theme="dark" dir="rtl">
        <ContextProbe />
      </KumiProvider>
    )

    const scope = container.querySelector('[data-kumi-scope]')
    const portalHost = container.querySelector('[data-kumi-portal-host]')
    expect(scope).toBe(providerRef.current)
    expect(scope?.getAttribute('data-theme')).toBe('dark')
    expect(scope?.getAttribute('dir')).toBe('rtl')
    expect(portalHost).not.toBeNull()
    expect(scope?.contains(portalHost)).toBe(true)
    expect(screen.getByTestId('portal-synced').textContent).toBe('yes')
  })

  it('creates an isolated portal host for nested visual overrides while reusing parent for pass-through nesting', () => {
    const { container } = render(
      <KumiProvider dir="rtl">
        <KumiProvider>
          <ContextProbe testIdPrefix="plain-" />
        </KumiProvider>
        <KumiProvider data-theme="dark" density="compact">
          <ContextProbe testIdPrefix="override-" />
        </KumiProvider>
      </KumiProvider>
    )

    expect(screen.getByTestId('plain-dir').textContent).toBe('rtl')
    expect(screen.getByTestId('override-dir').textContent).toBe('rtl')
    expect(screen.getByTestId('override-density').textContent).toBe('compact')
    // Root provider + visual-override nested provider each own a portal host; plain pass-through reuses root.
    const hosts = container.querySelectorAll('[data-kumi-portal-host]')
    expect(hosts.length).toBe(2)
  })

  it('keeps outer explicit portalContainer={null} suppressed inside nested providers', () => {
    const { container } = render(
      <KumiProvider portalContainer={null}>
        <KumiProvider density="compact">
          <ContextProbe />
        </KumiProvider>
      </KumiProvider>
    )

    expect(container.querySelectorAll('[data-kumi-portal-host]').length).toBe(0)
    expect(screen.getByTestId('portal').textContent).toBe('null')
    expect(screen.getByTestId('density').textContent).toBe('compact')
  })

  it('omits data-kumi-scope when unstyled is true', () => {
    const { container } = render(
      <KumiProvider unstyled portalContainer={null}>
        <ContextProbe />
      </KumiProvider>
    )
    expect(container.querySelector('[data-kumi-scope]')).toBeNull()
  })

  it('omits DOM dir attribute when dir prop is not explicitly provided so host RTL is preserved', () => {
    const { container } = render(
      <div dir="rtl">
        <KumiProvider data-testid="implicit-provider">
          <ContextProbe />
        </KumiProvider>
      </div>
    )

    const providerEl = screen.getByTestId('implicit-provider')
    expect(providerEl.hasAttribute('dir')).toBe(false)
    expect(container.querySelector('[dir="rtl"]')?.contains(providerEl)).toBe(true)
  })

  it('creates an independent scoped portal host when nesting unstyled={false} inside unstyled KumiProvider', () => {
    const { container } = render(
      <KumiProvider unstyled>
        <KumiProvider unstyled={false} data-testid="styled-nested">
          <ContextProbe testIdPrefix="nested-" />
        </KumiProvider>
      </KumiProvider>
    )

    const styledNested = screen.getByTestId('styled-nested')
    expect(styledNested.hasAttribute('data-kumi-scope')).toBe(true)
    const nestedHost = styledNested.querySelector('[data-kumi-portal-host]')
    expect(nestedHost).not.toBeNull()
    expect(container.querySelectorAll('[data-kumi-portal-host]').length).toBe(2)
    expect(screen.getByTestId('nested-portal-synced').textContent).toBe('yes')
  })

  it('does not spawn an extra portal host for benign nested data attributes like data-testid, but does for data-kumi-* overrides', () => {
    const { container } = render(
      <KumiProvider>
        <KumiProvider data-testid="benign-nested" data-analytics="home">
          <ContextProbe testIdPrefix="benign-" />
        </KumiProvider>
        <KumiProvider data-kumi-surface="elevated">
          <ContextProbe testIdPrefix="scoped-" />
        </KumiProvider>
      </KumiProvider>
    )

    // Root provider + data-kumi-* override = 2 hosts; benign data-testid nested provider reuses root host.
    expect(container.querySelectorAll('[data-kumi-portal-host]').length).toBe(2)
    expect(screen.getByTestId('benign-nested').querySelector('[data-kumi-portal-host]')).toBeNull()
    expect(screen.getByTestId('benign-portal-synced').textContent).toBe('yes')
    expect(screen.getByTestId('scoped-portal-synced').textContent).toBe('yes')
  })
})
