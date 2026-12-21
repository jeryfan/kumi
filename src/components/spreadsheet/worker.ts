// Thin Web Worker entrypoint for @jeryfan/kumi/spreadsheet/worker (compiled under tsconfig.worker.json; never import from UI or tests).
import { createSpreadsheetWorkerHandler, type SpreadsheetWorkerRequest } from './handler.js'

export { createSpreadsheetWorkerHandler }

const handleMessage = createSpreadsheetWorkerHandler((message) => {
  self.postMessage(message, [])
})

self.addEventListener('message', (event: MessageEvent<SpreadsheetWorkerRequest>) => {
  void handleMessage(event.data)
})
