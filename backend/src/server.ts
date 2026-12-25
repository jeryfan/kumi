// Production HTTP entrypoint launching Hono on 0.0.0.0:$PORT with background scheduler and graceful shutdown.

import { serve } from '@hono/node-server'
import { createKumiApp } from './app.js'
import { loadConfig } from './config.js'

const config = loadConfig()
const { app, services } = createKumiApp({ config })

if (config.schedulerEnabled) {
  services.scheduler.start()
}

const server = serve(
  {
    fetch: app.fetch,
    hostname: '0.0.0.0',
    port: config.port
  },
  (info) => {
    console.log(
      `[kumi-os-backend] listening on http://${info.address}:${info.port} (store=${services.store.mode}, db=${config.firestoreDatabaseId})`
    )
  }
)

function shutdown(signal: string): void {
  console.log(`[kumi-os-backend] received ${signal}, shutting down gracefully...`)
  services.scheduler.stop()
  server.close(() => {
    process.exit(0)
  })
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
