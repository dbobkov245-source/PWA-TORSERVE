/**
 * PWA-TorServe Test Entry Point
 * 
 * Run: node server/__tests__/run-tests.js
 */

import { runTests } from './test-runner.js'

// Import all test files (they register tests on import)
await import('./logger.test.js')
await import('./torrent.test.js')
await import('./watchdog.test.js')
await import('./range.test.js')
await import('./autodownloader.test.js')
await import('./providers-parsing.test.js')
await import('./aggregator.test.js')
await import('./searchCache.test.js')
await import('./local-library.test.js')
await import('./statusResponse.test.js')
await import('./deployment-config.test.js')
await import('./stream-source.test.js')
await import('./request-meta.test.js')
await import('./file-path.test.js')
await import('./db-torrent-delete.test.js')
await import('./search-magnet.test.js')
await import('./magnet-preflight.test.js')
await import('./ts-download.test.js')
await import('./proxy.test.js')
await import('./system-pressure.test.js')
await import('./stream-monitor.test.js')
await import('./operation-tracker.test.js')
await import('./diagnostic-collector.test.js')
await import('./dpad-trace.test.js')
await import('./ts-finished-file.test.js')
await import('./ts-stream-gap.test.js')
await import('./jacred-gate.test.js')
await import('./jacred-provider.test.js')
await import('./quality-discovery.test.js')
await import('./write-backpressure.test.js')
await import('./ts-boost-gate.test.js')
await import('./resume-store.test.js')
await import('./resume-routes.test.js')
await import('./trakt-diagnostics.test.js')
await import('./doh.test.js')
await import('./trakt-discovery.test.js')
await import('./torrentStreamRuntime.test.js')
await import('./stream-lifecycle.test.js')
await import('./db-queue.test.js')
await import('./proxy-lifecycle.test.js')
await import('./persistence-routes.test.js')
await import('./ts-transfer.test.js')
await import('./torrent-startup.test.js')

await import('./writer-guard.test.js')

// Run all registered tests
await runTests()
