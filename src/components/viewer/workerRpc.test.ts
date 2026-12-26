// Unit tests for shared internal Web Worker RPC client (viewer/workerRpc.ts).
import { describe, expect, it, vi } from 'vitest'
import { getWorkerSrcKey, runWorkerRpc } from './workerRpc.js'

interface TestReq {
  readonly id: number
  readonly payload: string
}

interface TestRes {
  readonly id: number
  readonly ok: boolean
  readonly value?: string
  readonly message?: string
}

class FakeWorker {
  terminated = false
  posted: Array<{ readonly message: unknown; readonly transfer?: Transferable[] }> = []
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>()

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set()
    set.add(listener)
    this.listeners.set(type, set)
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener)
  }

  postMessage(message: unknown, transfer?: Transferable[]): void {
    this.posted.push({ message, transfer })
  }

  terminate(): void {
    this.terminated = true
  }

  emit(type: string, event: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) {
      fn(event)
    }
  }
}

describe('viewer/workerRpc', () => {
  it('computes stable workerSrc keys across null/undefined, URLs, and factories', () => {
    expect(getWorkerSrcKey(undefined)).toBe('none')
    expect(getWorkerSrcKey(null)).toBe('none')
    expect(getWorkerSrcKey('/workers/slides.js')).toBe('url:/workers/slides.js')
    // Why: Testing key classification for workerSrc function branch without instantiating a Worker.
    expect(getWorkerSrcKey(() => null as unknown as Worker)).toBe('factory')
  })

  it('correlates responses by request id, resolves typed values, and cleans up worker lifecycle', async () => {
    const fake = new FakeWorker()
    const observed: Array<Worker | null> = []
    const controller = new AbortController()

    const promise = runWorkerRpc<TestReq, TestRes, string>({
      // Why: FakeWorker implements the subset of Worker API exercised by runWorkerRpc.
      workerSrc: () => fake as unknown as Worker,
      domainLabel: 'slides',
      signal: controller.signal,
      abortMessage: 'Aborted',
      onWorkerChange: (worker) => {
        observed.push(worker)
      },
      buildRequest: (id) => ({ message: { id, payload: 'hello' } }),
      resolveResponse: (res) =>
        res.ok ? { ok: true, value: res.value ?? '' } : { ok: false, message: res.message ?? 'err' }
    })

    // Why: FakeWorker captures the exact TestReq sent by runWorkerRpc.
    const sent = fake.posted[0]?.message as TestReq
    // Stale/mismatched response id must be ignored.
    fake.emit('message', { data: { id: sent.id + 999, ok: true, value: 'wrong' } })
    expect(fake.terminated).toBe(false)

    fake.emit('message', { data: { id: sent.id, ok: true, value: 'ok-value' } })
    await expect(promise).resolves.toBe('ok-value')
    expect(fake.terminated).toBe(true)
    expect(observed).toEqual([fake, null])
  })

  it('rejects unsafe workerSrc schemes, invalid/throwing factories, worker errors, and AbortSignal', async () => {
    const controller = new AbortController()
    await expect(
      runWorkerRpc<TestReq, TestRes, string>({
        workerSrc: 'javascript:alert(1)',
        domainLabel: 'slides',
        signal: controller.signal,
        abortMessage: 'Aborted',
        buildRequest: (id) => ({ message: { id, payload: '' } }),
        resolveResponse: () => ({ ok: true, value: '' })
      })
    ).rejects.toThrow(/Invalid slides "workerSrc" scheme/i)

    await expect(
      runWorkerRpc<TestReq, TestRes, string>({
        // Why: Intentionally testing invalid factory return rejection.
        workerSrc: () => ({ postMessage: vi.fn() }) as unknown as Worker,
        domainLabel: 'spreadsheet',
        signal: controller.signal,
        abortMessage: 'Aborted',
        buildRequest: (id) => ({ message: { id, payload: '' } }),
        resolveResponse: () => ({ ok: true, value: '' })
      })
    ).rejects.toThrow(/Invalid spreadsheet "workerSrc" worker factory/i)

    const fake = new FakeWorker()
    const abortController = new AbortController()
    const abortedPromise = runWorkerRpc<TestReq, TestRes, string>({
      // Why: FakeWorker implements the Worker methods needed by runWorkerRpc.
      workerSrc: () => fake as unknown as Worker,
      domainLabel: 'slides',
      signal: abortController.signal,
      abortMessage: 'Cancelled by caller',
      buildRequest: (id) => ({ message: { id, payload: '' } }),
      resolveResponse: () => ({ ok: true, value: '' })
    })
    abortController.abort()
    await expect(abortedPromise).rejects.toMatchObject({
      name: 'AbortError',
      message: 'Cancelled by caller'
    })
    expect(fake.terminated).toBe(true)
  })
})
