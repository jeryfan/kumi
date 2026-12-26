// Internal one-shot Web Worker RPC client with scheme validation, factory checks, request correlation, and AbortSignal cancellation.

export type WorkerSource = string | (() => Worker)

export type WorkerRpcResolution<TResult> =
  | { readonly ok: true; readonly value: TResult }
  | { readonly ok: false; readonly message: string }

export interface RunWorkerRpcOptions<
  TRequest extends { readonly id: number },
  TResponse extends { readonly id: number },
  TResult
> {
  /** Worker script URL or factory returning a Web Worker instance. */
  readonly workerSrc: WorkerSource
  /** Lowercase domain name used in error messages (e.g. "slides" or "spreadsheet"). */
  readonly domainLabel: string
  /** AbortSignal canceling the RPC call and terminating the worker immediately. */
  readonly signal: AbortSignal
  /** Message used on the AbortError rejected when `signal` aborts. */
  readonly abortMessage: string
  /** Builds the correlated worker request message and optional Transferable list. */
  readonly buildRequest: (requestId: number) => {
    readonly message: TRequest
    readonly transfer?: Transferable[]
  }
  /** Extracts a typed result or error message from a correlated worker response. */
  readonly resolveResponse: (response: TResponse) => WorkerRpcResolution<TResult>
  /** Optional lifecycle hook registering/clearing the active Worker for unmount cleanup. */
  readonly onWorkerChange?: (worker: Worker | null) => void
}

const UNSAFE_WORKER_SCHEME_RE = /^\s*(?:javascript|vbscript|data)\s*:/i
let nextWorkerRequestId = 1

/**
 * Produces a stable React effect dependency key for a WorkerSource prop so inline factory closures do not respawn workers.
 */
export function getWorkerSrcKey(workerSrc: WorkerSource | null | undefined): string {
  if (workerSrc === undefined || workerSrc === null) return 'none'
  if (typeof workerSrc === 'function') return 'factory'
  return `url:${workerSrc}`
}

/**
 * Spawns a one-shot module Web Worker (from URL or validated factory), sends a correlated request,
 * handles AbortSignal cancellation and worker errors, and always cleans up listeners and terminates the worker.
 */
export function runWorkerRpc<
  TRequest extends { readonly id: number },
  TResponse extends { readonly id: number },
  TResult
>(options: RunWorkerRpcOptions<TRequest, TResponse, TResult>): Promise<TResult> {
  const {
    workerSrc,
    domainLabel,
    signal,
    abortMessage,
    buildRequest,
    resolveResponse,
    onWorkerChange
  } = options

  return new Promise<TResult>((resolve, reject) => {
    if (signal.aborted) {
      reject(createAbortError(abortMessage))
      return
    }

    let worker: Worker
    try {
      worker = instantiateWorker(workerSrc, domainLabel)
    } catch (err: unknown) {
      // Why: Convert Worker construction, scheme validation, or factory failures into a rejected promise for FileViewer error state.
      reject(err instanceof Error ? err : new Error(String(err)))
      return
    }

    onWorkerChange?.(worker)
    const requestId = nextWorkerRequestId
    nextWorkerRequestId += 1
    const capitalizedLabel = capitalize(domainLabel)
    let settled = false

    const cleanup = () => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      if (typeof worker.removeEventListener === 'function') {
        worker.removeEventListener('message', onMessage)
        worker.removeEventListener('error', onError)
        worker.removeEventListener('messageerror', onMessageError)
      }
      worker.terminate()
      onWorkerChange?.(null)
    }

    const onAbort = () => {
      if (settled) return
      cleanup()
      reject(createAbortError(abortMessage))
    }

    const onMessage = (event: MessageEvent<TResponse>) => {
      if (settled) return
      const data = event.data
      if (!data || data.id !== requestId) {
        return
      }
      cleanup()
      const outcome = resolveResponse(data)
      if (outcome.ok) {
        resolve(outcome.value)
      } else {
        reject(new Error(outcome.message))
      }
    }

    const onError = (event: ErrorEvent) => {
      if (settled) return
      cleanup()
      reject(new Error(event.message || `${capitalizedLabel} parser Web Worker failed.`))
    }

    const onMessageError = () => {
      if (settled) return
      cleanup()
      reject(new Error(`${capitalizedLabel} parser Web Worker message deserialization failed.`))
    }

    try {
      signal.addEventListener('abort', onAbort, { once: true })
      worker.addEventListener('message', onMessage)
      worker.addEventListener('error', onError)
      worker.addEventListener('messageerror', onMessageError)

      const { message, transfer } = buildRequest(requestId)
      worker.postMessage(message, transfer ?? [])
    } catch (err: unknown) {
      // Why: Ensure worker listeners and instance are cleaned up if attaching handlers or posting the payload throws synchronously.
      cleanup()
      reject(err instanceof Error ? err : new Error(String(err)))
    }
  })
}

function instantiateWorker(workerSrc: WorkerSource, domainLabel: string): Worker {
  if (typeof workerSrc === 'function') {
    let created: unknown
    try {
      created = workerSrc()
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err)
      throw new Error(`Invalid ${domainLabel} "workerSrc" worker factory: ${detail}`, {
        cause: err
      })
    }
    if (!isValidWorker(created)) {
      throw new Error(
        `Invalid ${domainLabel} "workerSrc" worker factory: expected "workerSrc()" to return a Worker object with postMessage(), terminate(), addEventListener(), and removeEventListener().`
      )
    }
    return created
  }

  const trimmed = workerSrc.trim()
  if (trimmed.length === 0 || UNSAFE_WORKER_SCHEME_RE.test(trimmed)) {
    throw new Error(
      `Invalid ${domainLabel} "workerSrc" scheme ("${trimmed}"): provide a local worker URL or "() => Worker" factory.`
    )
  }
  return new Worker(trimmed, { type: 'module' })
}

function isValidWorker(value: unknown): value is Worker {
  return (
    typeof value === 'object' &&
    value !== null &&
    'postMessage' in value &&
    typeof value.postMessage === 'function' &&
    'terminate' in value &&
    typeof value.terminate === 'function' &&
    'addEventListener' in value &&
    typeof value.addEventListener === 'function' &&
    'removeEventListener' in value &&
    typeof value.removeEventListener === 'function'
  )
}

function createAbortError(message: string): Error {
  const err = new Error(message)
  err.name = 'AbortError'
  return err
}

function capitalize(value: string): string {
  return value.length > 0 ? `${value[0]?.toUpperCase() ?? ''}${value.slice(1)}` : value
}
