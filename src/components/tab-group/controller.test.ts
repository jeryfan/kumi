// Unit tests for createTabRegistry and createTabController (Phases 1–2 DoD).
import { describe, expect, it, vi } from 'vitest'
import { createTabController, getTabControllerInternals } from './controller.js'
import { createTabRegistry, getTabRegistryDefinition } from './registry.js'
import type { TabControllerHandle } from './types.js'

interface DemoTabMap {
  file: { readonly path: string }
  settings: undefined
  search: { readonly query?: string }
}

function noop(): void {
  return undefined
}

function createDeferred<T>(): {
  readonly promise: Promise<T>
  readonly resolve: (value: T) => void
} {
  let resolveFn: (value: T) => void = noop
  const promise = new Promise<T>((resolve) => {
    resolveFn = resolve
  })
  return { promise, resolve: resolveFn }
}

describe('createTabRegistry & createTabController', () => {
  it('supports strongly typed registry, conditional TabOpenInput, and covariant TabControllerHandle', () => {
    const registry = createTabRegistry<DemoTabMap>()
      .register('file', {
        title: (params) => params.path.split('/').pop() ?? params.path,
        subtitle: (params) => params.path,
        icon: (params) => `icon:${params.path}`,
        dedupeKey: (params) => params.path,
        renameable: true,
        render: ({ tab }) => tab.params.path
      })
      .register('settings', {
        title: 'Settings',
        closable: false,
        render: () => 'Settings Page'
      })

    const controller = createTabController({ registry })
    // Compile-time covariance check: TabController<DemoTabMap> must assign cleanly to TabControllerHandle.
    const handle: TabControllerHandle = controller
    expect(handle.getSnapshot().tabs).toHaveLength(0)

    const fileTab = controller.open({ type: 'file', params: { path: '/src/app.ts' } })
    expect(fileTab.title).toBe('app.ts')
    expect(fileTab.subtitle).toBe('/src/app.ts')
    expect(typeof fileTab.icon).toBe('function')

    // Optional params allowed when undefined extends TMap[K].
    const settingsTab = controller.open({ type: 'settings' })
    expect(settingsTab.title).toBe('Settings')
    expect(settingsTab.closable).toBe(false)

    // updateParams recalculates derived title/subtitle unless manually renamed.
    controller.updateParams<'file'>(fileTab.id, () => ({ path: '/src/index.ts' }))
    const updated = controller.getSnapshot().tabs.find((t) => t.id === fileTab.id)
    expect(updated?.title).toBe('index.ts')
    expect(updated?.subtitle).toBe('/src/index.ts')

    // Once manually renamed, updateParams preserves user title.
    controller.rename(fileTab.id, 'Main Entry')
    controller.updateParams<'file'>(fileTab.id, () => ({ path: '/src/other.ts' }))
    const afterRename = controller.getSnapshot().tabs.find((t) => t.id === fileTab.id)
    expect(afterRename?.title).toBe('Main Entry')
    expect(afterRename?.subtitle).toBe('/src/other.ts')

    // Untyped default controller allows omitting type and params.
    const untyped = createTabController()
    const adHoc = untyped.open({ title: 'Untitled' })
    expect(adHoc.type).toBe('default')
    expect(adHoc.title).toBe('Untitled')
  })

  it('deduplicates tabs by dedupeKey and id, promoting preview tabs when reopened formally', () => {
    const registry = createTabRegistry<DemoTabMap>().register('file', {
      title: (p) => p.path,
      dedupeKey: (p) => p.path,
      render: () => null
    })
    const controller = createTabController({ registry })

    const first = controller.open({
      type: 'file',
      params: { path: '/a.ts' },
      preview: true
    })
    const second = controller.open({
      type: 'file',
      params: { path: '/b.ts' }
    })
    expect(controller.getSnapshot().activeId).toBe(second.id)

    // Opening /a.ts with preview: false focuses existing tab and promotes it to formal.
    const reopened = controller.open({
      type: 'file',
      params: { path: '/a.ts' },
      preview: false
    })
    expect(reopened.id).toBe(first.id)
    expect(reopened.preview).toBe(false)
    expect(controller.getSnapshot().tabs).toHaveLength(2)
    expect(controller.getSnapshot().activeId).toBe(first.id)
  })

  it('enforces single-slot preview replacement and promotion via keepOpen, setDirty, pin, and rename', () => {
    const controller = createTabController()
    controller.open({ id: 't1', title: 'One' })
    const p1 = controller.open({ id: 'p1', title: 'Preview 1', preview: true })
    controller.open({ id: 't2', title: 'Two' })

    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['t1', 'p1', 't2'])
    expect(p1.preview).toBe(true)

    // Opening another preview replaces p1 in-place without adding p1 to undoClose stack.
    controller.open({ id: 'p2', title: 'Preview 2', preview: true })
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['t1', 'p2', 't2'])
    expect(controller.getSnapshot().canUndoClose).toBe(false)

    // setDirty(true) promotes preview -> formal.
    controller.setDirty('p2', true)
    expect(controller.getSnapshot().tabs.find((t) => t.id === 'p2')?.preview).toBe(false)
    expect(controller.getSnapshot().tabs.find((t) => t.id === 'p2')?.dirty).toBe(true)

    // Next preview opens in a new slot.
    controller.open({ id: 'p3', title: 'Preview 3', preview: true })
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['t1', 'p2', 't2', 'p3'])

    // keepOpen promotes preview -> formal.
    controller.keepOpen('p3')
    expect(controller.getSnapshot().tabs.find((t) => t.id === 'p3')?.preview).toBe(false)

    // rename promotes preview -> formal.
    controller.open({ id: 'p4', title: 'Preview 4', preview: true })
    controller.rename('p4', 'Renamed 4')
    const p4 = controller.getSnapshot().tabs.find((t) => t.id === 'p4')
    expect(p4?.title).toBe('Renamed 4')
    expect(p4?.preview).toBe(false)
  })

  it('maintains pinned partition invariant across open, pin, unpin, reorder, and initialTabs', () => {
    const controller = createTabController({
      initialTabs: [
        { id: 'n1', title: 'Normal 1' },
        { id: 'p1', title: 'Pinned 1', pinned: true, preview: true },
        { id: 'n2', title: 'Normal 2' }
      ]
    })

    // Initial tabs normalized: pinned before normal, pinned never preview.
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['p1', 'n1', 'n2'])
    expect(controller.getSnapshot().tabs[0]?.preview).toBe(false)

    // Opening a pinned tab inserts at end of pinned section.
    controller.open({ id: 'p2', title: 'Pinned 2', pinned: true })
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['p1', 'p2', 'n1', 'n2'])

    // pin(n2) moves it right after p2.
    controller.pin('n2')
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['p1', 'p2', 'n2', 'n1'])

    // unpin(p1) moves it to start of normal section.
    controller.unpin('p1')
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['p2', 'n2', 'p1', 'n1'])

    // Reorder respects pinned boundary: pinned cannot enter normal, normal cannot enter pinned.
    controller.reorder(0, 3)
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['n2', 'p2', 'p1', 'n1'])

    controller.reorder(3, 0)
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['n2', 'p2', 'n1', 'p1'])
  })

  it('handles async onBeforeClose rejection, per-tab re-entry guard, and sequential batch close', async () => {
    const deferred = createDeferred<boolean>()
    const onBeforeClose = vi.fn((tab: { readonly id: string }) => {
      if (tab.id === 'slow') return deferred.promise
      if (tab.id === 'blocked') return Promise.resolve(false)
      return Promise.resolve(true)
    })

    const controller = createTabController({
      initialTabs: [
        { id: 'pin1', title: 'Pinned', pinned: true },
        { id: 'fixed', title: 'Fixed', closable: false },
        { id: 'slow', title: 'Slow', dirty: true },
        { id: 'blocked', title: 'Blocked', dirty: true },
        { id: 'ok1', title: 'OK 1' },
        { id: 'ok2', title: 'OK 2' }
      ],
      onBeforeClose
    })

    // Re-entry guard: double-clicking close on 'slow' only calls onBeforeClose once.
    const p1 = controller.close('slow')
    const p2 = controller.close('slow')
    expect(onBeforeClose).toHaveBeenCalledTimes(1)

    deferred.resolve(true)
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1).toBe(true)
    expect(r2).toBe(true)
    expect(controller.getSnapshot().tabs.some((t) => t.id === 'slow')).toBe(false)

    // closeToRight skips pinned, closable: false, and rejected tabs while closing approved ones.
    await controller.closeToRight('fixed')
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['pin1', 'fixed', 'blocked'])

    // Add more normal tabs and test closeOthers & closeAll.
    controller.open({ id: 'a', title: 'A' })
    controller.open({ id: 'b', title: 'B' })
    await controller.closeOthers('a')
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual([
      'pin1',
      'fixed',
      'blocked',
      'a'
    ])

    await controller.closeAll()
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['pin1', 'fixed', 'blocked'])
  })

  it('restores closed tabs to original index via undoClose and respects maxUndoHistory', async () => {
    const controller = createTabController({
      maxUndoHistory: 2,
      initialTabs: [
        { id: 'a', title: 'A' },
        { id: 'b', title: 'B' },
        { id: 'c', title: 'C' },
        { id: 'd', title: 'D' }
      ]
    })

    expect(controller.getSnapshot().canUndoClose).toBe(false)
    expect(controller.undoClose()).toBeNull()

    await controller.close('b')
    await controller.close('c')
    await controller.close('d')
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['a'])
    expect(controller.getSnapshot().canUndoClose).toBe(true)

    // Only last 2 closes retained (d, c).
    const restoredD = controller.undoClose()
    expect(restoredD?.id).toBe('d')
    const restoredC = controller.undoClose()
    expect(restoredC?.id).toBe('c')
    expect(controller.getSnapshot().canUndoClose).toBe(false)
    expect(controller.undoClose()).toBeNull()
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['a', 'c', 'd'])
    expect(controller.getSnapshot().activeId).toBe('c')
  })

  it('fires onEmpty strictly on >0 to 0 edge transitions', async () => {
    const onEmpty = vi.fn()
    const controller = createTabController({ onEmpty })

    // Never fires on initial empty mount or empty no-ops.
    expect(onEmpty).not.toHaveBeenCalled()
    await controller.closeAll()
    controller.activate(null)
    expect(onEmpty).not.toHaveBeenCalled()

    // Fires once when last tab closes.
    controller.open({ id: 'only', title: 'Only' })
    await controller.close('only')
    expect(onEmpty).toHaveBeenCalledTimes(1)

    // Does not re-fire while already empty.
    await controller.closeAll()
    expect(onEmpty).toHaveBeenCalledTimes(1)

    // Fires again on second >0 -> 0 transition.
    controller.open({ id: 'second', title: 'Second' })
    await controller.close('second')
    expect(onEmpty).toHaveBeenCalledTimes(2)
  })

  it('serializes JSON cleanly stripping non-serializable ReactNodes and defensively deserializes', () => {
    const registry = createTabRegistry<DemoTabMap>().register('file', {
      title: (p) => p.path,
      icon: () => 'hydrated-icon',
      render: () => null
    })

    const controller = createTabController({
      registry,
      initialTabs: [
        {
          id: 'f1',
          type: 'file',
          title: 'a.ts',
          params: { path: '/a.ts' },
          badge: { nonSerializable: true } as unknown as string, // Why: test verifies non-serializable ReactNode badges are stripped.
          tooltip: 'Tooltip node',
          dirty: true,
          status: 'running'
        },
        {
          id: 'p1',
          type: 'file',
          title: 'pinned.ts',
          params: { path: '/pinned.ts' },
          pinned: true
        }
      ],
      initialActiveId: 'f1'
    })

    const raw = controller.serialize()
    const parsed = JSON.parse(raw) as Record<string, unknown>
    expect(parsed.version).toBe(1)
    expect(parsed.activeId).toBe('f1')
    expect(raw).not.toContain('Tooltip node')
    expect(raw).not.toContain('nonSerializable')

    const restored = createTabController({ registry })
    expect(restored.deserialize(raw)).toBe(true)
    const snap = restored.getSnapshot()
    expect(snap.activeId).toBe('f1')
    expect(snap.tabs.map((t) => t.id)).toEqual(['p1', 'f1'])
    expect(snap.tabs[1]?.dirty).toBe(true)
    expect(snap.tabs[1]?.status).toBe('running')
    expect(typeof snap.tabs[0]?.icon).toBe('function')

    // Defensive rejection on invalid payloads without mutating current state.
    expect(restored.deserialize('{bad json')).toBe(false)
    expect(restored.deserialize(JSON.stringify({ version: 99, activeId: null, tabs: [] }))).toBe(
      false
    )
    expect(restored.deserialize(JSON.stringify({ version: 1, activeId: 123, tabs: [] }))).toBe(
      false
    )
    expect(
      restored.deserialize(
        JSON.stringify({ version: 1, activeId: null, tabs: [{ id: '', title: 'x', type: 't' }] })
      )
    ).toBe(false)
    expect(
      restored.deserialize(
        JSON.stringify({
          version: 1,
          activeId: 'u1',
          tabs: [{ id: 'u1', title: 'Unknown', type: 'unregistered' }]
        })
      )
    ).toBe(false)
    expect(
      restored.deserialize(
        JSON.stringify({
          version: 1,
          activeId: 'd1',
          tabs: [
            { id: 'd1', title: 'One', type: 'file' },
            { id: 'd1', title: 'Dup', type: 'file' }
          ]
        })
      )
    ).toBe(false)
    expect(restored.getSnapshot().tabs.map((t) => t.id)).toEqual(['p1', 'f1'])

    // Explicit activeId: null must be preserved across serialize/deserialize without auto-selecting the first tab.
    controller.activate(null)
    const nullActiveRaw = controller.serialize()
    expect(restored.deserialize(nullActiveRaw)).toBe(true)
    expect(restored.getSnapshot().activeId).toBeNull()
    expect(restored.getSnapshot().tabs.map((t) => t.id)).toEqual(['p1', 'f1'])
  })

  it('keeps SSR getServerSnapshot immutable across client mutations and supports subscribe/status/internals', () => {
    const controller = createTabController({
      initialTabs: [{ id: 'init', title: 'Initial' }]
    })
    const initialServerSnap = controller.getServerSnapshot()
    const listener = vi.fn()
    const unsubscribe = controller.subscribe(listener)

    controller.open({ id: 'client', title: 'Client' })
    controller.setStatus('client', 'loading')
    expect(listener).toHaveBeenCalledTimes(2)
    expect(controller.getSnapshot().tabs).toHaveLength(2)
    expect(controller.getSnapshot().tabs[1]?.status).toBe('loading')

    // Server snapshot stays immutable for hydration consistency.
    expect(controller.getServerSnapshot()).toBe(initialServerSnap)
    expect(controller.getServerSnapshot().tabs).toHaveLength(1)

    // Internal duplicate helper clones tab cleanly.
    const internals = getTabControllerInternals(controller)
    const dup = internals?.duplicate('client')
    expect(dup).not.toBeNull()
    expect(dup?.title).toBe('Client')
    expect(dup?.id).not.toBe('client')

    unsubscribe()
    controller.setStatus('client', 'idle')
    expect(listener).toHaveBeenCalledTimes(3)
  })

  it('keeps createTabRegistry immutable across register() calls', () => {
    const base = createTabRegistry<DemoTabMap>().register('file', {
      title: (p) => p.path,
      render: () => null
    })
    const extended = base.register('settings', {
      title: () => 'Settings',
      render: () => null
    })

    expect(getTabRegistryDefinition(base, 'file')).toBeDefined()
    expect(getTabRegistryDefinition(base, 'settings')).toBeUndefined()
    expect(getTabRegistryDefinition(extended, 'file')).toBeDefined()
    expect(getTabRegistryDefinition(extended, 'settings')).toBeDefined()
  })

  it('emits only once when open() deduplicates an existing tab and promotes it to pinned', () => {
    const controller = createTabController({
      initialTabs: [
        { id: 't1', title: 'Alpha', pinned: false },
        { id: 't2', title: 'Beta', pinned: false }
      ],
      initialActiveId: 't2'
    })
    const listener = vi.fn()
    controller.subscribe(listener)

    controller.open({ id: 't1', title: 'Alpha', pinned: true })

    expect(listener).toHaveBeenCalledTimes(1)
    const snap = controller.getSnapshot()
    expect(snap.activeId).toBe('t1')
    expect(snap.tabs.find((t) => t.id === 't1')?.pinned).toBe(true)
    expect(snap.tabs.map((t) => t.id)).toEqual(['t1', 't2'])
  })

  it('allows closing a deterministic-ID tab repeatedly after reopening without leaking pendingCloses', async () => {
    const controller = createTabController({
      initialTabs: [
        { id: 'doc:deck', title: 'kumi-deck.pptx' },
        { id: 'doc:notes', title: 'Notes.md' }
      ],
      initialActiveId: 'doc:deck'
    })

    // First synchronous close (no onBeforeClose hook)
    await expect(controller.close('doc:deck')).resolves.toBe(true)
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['doc:notes'])

    // Reopen with the exact same deterministic ID and close again
    controller.open({ id: 'doc:deck', title: 'kumi-deck.pptx' })
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['doc:notes', 'doc:deck'])

    await expect(controller.close('doc:deck')).resolves.toBe(true)
    expect(controller.getSnapshot().tabs.map((t) => t.id)).toEqual(['doc:notes'])
  })

  it('throws an explicit error when open() deduplicates an existing id with a mismatched type', () => {
    const registry = createTabRegistry<DemoTabMap>()
      .register('file', {
        title: (p) => p.path,
        render: () => null
      })
      .register('settings', {
        title: 'Settings',
        render: () => null
      })

    const controller = createTabController({ registry })
    const opened = controller.open({ id: 'shared-1', type: 'file', params: { path: '/a.ts' } })
    expect(opened.type).toBe('file')

    // Reopening with the same id and matching type succeeds and activates cleanly
    const deduped = controller.open({ id: 'shared-1', type: 'file', params: { path: '/a.ts' } })
    expect(deduped.id).toBe('shared-1')
    expect(deduped.type).toBe('file')

    // Opening with the same id and a different type must throw instead of silently casting
    expect(() => {
      controller.open({ id: 'shared-1', type: 'settings' })
    }).toThrow(/already exists with type "file"/)
  })
})
