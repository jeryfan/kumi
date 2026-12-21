// Thin Web Worker entrypoint for @jeryfan/kumi/slides/worker (compiled under tsconfig.worker.json; never import from UI or tests).
import { createSlidesWorkerHandler, type SlidesWorkerRequest } from './handler.js'

export { createSlidesWorkerHandler }

const handleMessage = createSlidesWorkerHandler((message, transfer) => {
  self.postMessage(message, transfer ?? [])
})

self.addEventListener('message', (event: MessageEvent<SlidesWorkerRequest>) => {
  void handleMessage(event.data)
})
