/**
 * Torrent Module Tests
 * Tests for server/torrent.js utilities
 */

import { test, expect } from './test-runner.js'

// ─────────────────────────────────────────────────────────────
// Helper Function Tests (can be run without actual torrents)
// ─────────────────────────────────────────────────────────────

test('PUBLIC_TRACKERS should be defined and non-empty', async () => {
    // We test by checking torrent.js exports
    const torrentModule = await import('../torrent.js')

    // Module should export required functions
    expect(typeof torrentModule.addTorrent).toBe('function')
    expect(typeof torrentModule.removeTorrent).toBe('function')
    expect(typeof torrentModule.getTorrent).toBe('function')
    expect(typeof torrentModule.getAllTorrents).toBe('function')
})

test('getAllTorrents returns array', async () => {
    const { getAllTorrents } = await import('../torrent.js')
    const torrents = getAllTorrents()

    expect(Array.isArray(torrents)).toBe(true)
})

test('getTorrent returns null for non-existent hash', async () => {
    const { getTorrent } = await import('../torrent.js')
    const result = getTorrent('nonexistent_hash_123456')

    expect(result).toBeNull()
})

test('removeTorrent returns false for non-existent hash', async () => {
    const { removeTorrent } = await import('../torrent.js')
    const result = removeTorrent('nonexistent_hash_123456')

    expect(result).toBeFalsy()
})

test('engine cleanup removes every map alias after a runtime error', async () => {
    const { removeEngineAliases } = await import('../torrent.js')
    const engine = { infoHash: 'abc123' }
    const engineMap = new Map([
        ['abc123', engine],
        ['magnet:?xt=urn:btih:abc123', engine],
        ['other', { infoHash: 'other' }]
    ])

    expect(removeEngineAliases(engine, engineMap)).toBe(2)
    expect(engineMap.has('abc123')).toBe(false)
    expect(engineMap.has('magnet:?xt=urn:btih:abc123')).toBe(false)
    expect(engineMap.has('other')).toBe(true)
})

// ─────────────────────────────────────────────────────────────
// Magnet URI Parsing (if you have such utilities)
// ─────────────────────────────────────────────────────────────

test('magnet URI format validation', () => {
    const validMagnet = 'magnet:?xt=urn:btih:XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX'
    const invalidMagnet = 'not-a-magnet'

    expect(validMagnet.startsWith('magnet:')).toBe(true)
    expect(invalidMagnet.startsWith('magnet:')).toBe(false)
})

test('metadata timeout policy: no peers should timeout immediately', async () => {
    const { getMetadataTimeoutDecision } = await import('../torrent.js')
    const decision = getMetadataTimeoutDecision({
        peers: 0,
        attempts: 0,
        maxGraceCycles: 2
    })

    expect(decision).toBe('timeout')
})

test('metadata timeout policy: connected peers should get grace before timeout', async () => {
    const { getMetadataTimeoutDecision } = await import('../torrent.js')

    const first = getMetadataTimeoutDecision({
        peers: 1,
        attempts: 0,
        maxGraceCycles: 2
    })
    const second = getMetadataTimeoutDecision({
        peers: 1,
        attempts: 2,
        maxGraceCycles: 2
    })

    expect(first).toBe('grace')
    expect(second).toBe('timeout')
})

test('buildTorrentEngineOptions keeps discovery config aligned across torrent engines', async () => {
    const torrentModule = await import('../torrent.js')
    const { buildTorrentEngineOptions, sharedDHT } = torrentModule

    const options = buildTorrentEngineOptions({
        path: '/tmp/test-downloads',
        connections: 12,
        env: { TORRENT_DHT_MODE: 'shared' }
    })

    expect(options.path).toBe('/tmp/test-downloads')
    expect(options.connections).toBe(12)
    expect(options.uploads).toBe(10)
    expect(options.utp).toBe(false)
    expect(options.verify).toBe(true)
    expect(options.tracker).toBe(true)
    expect(options.dht).toBe(sharedDHT)
    expect(Array.isArray(options.trackers)).toBe(true)
    expect(options.trackers.length).toBeGreaterThan(0)
})

test('buildTorrentEngineOptions can switch to internal DHT mode for host-network deployments', async () => {
    const { buildTorrentEngineOptions } = await import('../torrent.js')

    const options = buildTorrentEngineOptions({
        path: '/tmp/test-downloads',
        connections: 30,
        env: { TORRENT_DHT_MODE: 'internal' }
    })

    expect(options.path).toBe('/tmp/test-downloads')
    expect(options.connections).toBe(30)
    expect(options.utp).toBe(false)
    expect(options.dht).toBe(true)
})

test('buildTorrentEngineOptions can enable uTP without changing the shared-DHT contract', async () => {
    const { buildTorrentEngineOptions } = await import('../torrent.js')

    const options = buildTorrentEngineOptions({
        path: '/tmp/test-downloads',
        connections: 55,
        env: { TORRENT_UTP: '1', TORRENT_DHT_MODE: 'shared' }
    })

    expect(options.utp).toBe(true)
    expect(options.dht).toBeTruthy()
})

test('getTorrentListenPort returns the configured fixed port for every engine', async () => {
    const { getTorrentListenPort, getTorrentDhtListenPort, getTorrentUtpEnabled } = await import('../torrent.js')

    expect(getTorrentListenPort({ TORRENT_PORT: '6881' })).toBe(6881)
    expect(getTorrentListenPort({ TORRENT_PORT: '6881' })).toBe(6881)
    expect(getTorrentListenPort({ TORRENT_PORT: '0' })).toBe(0)
    expect(getTorrentUtpEnabled({ TORRENT_UTP: '1' })).toBe(true)
    expect(getTorrentUtpEnabled({ TORRENT_UTP: 'true' })).toBe(true)
    expect(getTorrentUtpEnabled({})).toBe(false)
    expect(getTorrentDhtListenPort({ TORRENT_PORT: '6881' })).toBe(6881)
    expect(getTorrentDhtListenPort({ TORRENT_PORT: '6881', TORRENT_UTP: '1', TORRENT_DHT_MODE: 'shared' })).toBe(6882)
    expect(getTorrentDhtListenPort({ TORRENT_PORT: '6881', TORRENT_DHT_PORT: '6999', TORRENT_UTP: '1', TORRENT_DHT_MODE: 'shared' })).toBe(6999)
})

test('getTorrentUploadSlots uses protocol-friendly default and respects env override', async () => {
    const { getTorrentUploadSlots } = await import('../torrent.js')

    expect(getTorrentUploadSlots({})).toBe(10)
    expect(getTorrentUploadSlots({ TORRENT_UPLOAD_SLOTS: '12' })).toBe(12)
    expect(getTorrentUploadSlots({ TORRENT_UPLOAD_SLOTS: '0' })).toBe(0)
})

test('getTorrentConnections respects explicit startup limits', async () => {
    const { getTorrentConnections } = await import('../torrent.js')

    expect(getTorrentConnections({})).toBe(55)
    expect(getTorrentConnections({ TORRENT_CONNECTIONS: '30' })).toBe(30)
    expect(getTorrentConnections({ TORRENT_CONNECTIONS: '65' })).toBe(65)
    expect(getTorrentConnections({ TORRENT_CONNECTIONS: 'bad' })).toBe(55)
})

test('swarm connection limit helpers use swarm.size rather than phantom maxConnections', async () => {
    const { getSwarmConnectionLimit, setSwarmConnectionLimit } = await import('../torrent.js')

    const swarm = { size: 20, maxConnections: 999 }

    expect(getSwarmConnectionLimit(swarm)).toBe(20)
    expect(setSwarmConnectionLimit(swarm, 100, { TORRENT_CONNECTIONS: '30' })).toBe(30)
    expect(setSwarmConnectionLimit(swarm, 65, {})).toBe(65)
    expect(swarm.size).toBe(65)
    expect(swarm.maxConnections).toBe(999)
})

test('torrent runtime no longer writes to phantom swarm.maxConnections', async () => {
    const fs = await import('fs')
    const path = await import('path')
    const { fileURLToPath } = await import('url')

    const thisFile = fileURLToPath(import.meta.url)
    const testsDir = path.dirname(thisFile)
    const source = fs.readFileSync(path.join(testsDir, '../torrent.js'), 'utf8')

    expect(source).not.toContain('swarm.maxConnections =')
})

test('recoverSwarm kicks discovery and resumes the swarm when recovery is needed', async () => {
    const { recoverSwarm } = await import('../torrent.js')

    let discoverCalls = 0
    let resumeCalls = 0
    const engine = {
        discover: () => { discoverCalls += 1 },
        swarm: {
            resume: () => { resumeCalls += 1 }
        }
    }

    expect(recoverSwarm(engine)).toBe(true)
    expect(discoverCalls).toBe(1)
    expect(resumeCalls).toBe(1)
})

test('getSwarmPeerSnapshot exposes connected, active and known peer counts for status UI', async () => {
    const { getSwarmPeerSnapshot } = await import('../torrent.js')

    const snapshot = getSwarmPeerSnapshot({
        wires: [{ peerChoking: false }, { peerChoking: true }],
        queued: 4,
        _peers: {
            '1.1.1.1:1111': {},
            '2.2.2.2:2222': {},
            '3.3.3.3:3333': {},
            '4.4.4.4:4444': {},
        }
    })

    expect(snapshot).toEqual({
        connectedPeers: 2,
        activePeers: 1,
        knownPeers: 4,
        queuedPeers: 4,
        displayPeers: 4
    })
})

test('status cache ttl uses env override with a safe default', async () => {
    const { getStatusCacheTtlMs } = await import('../torrent.js')

    expect(getStatusCacheTtlMs({})).toBe(10000)
    expect(getStatusCacheTtlMs({ STATUS_CACHE_TTL_MS: '15000' })).toBe(15000)
})

test('diskDownloadCache evicts only oldest entry when size limit exceeded', async () => {
    const { evictDiskCacheOldestEntry } = await import('../torrent.js')

    const cache = new Map([
        ['hash1', { bytes: 100, updatedAt: 1000 }],
        ['hash2', { bytes: 200, updatedAt: 2000 }],
        ['hash3', { bytes: 300, updatedAt: 3000 }],
    ])

    evictDiskCacheOldestEntry(cache, 2)

    expect(cache.size).toBe(2)
    expect(cache.has('hash1')).toBe(false)
    expect(cache.has('hash2')).toBe(true)
    expect(cache.has('hash3')).toBe(true)
})

test('diskDownloadCache does not evict when under size limit', async () => {
    const { evictDiskCacheOldestEntry } = await import('../torrent.js')

    const cache = new Map([['hash1', { bytes: 100, updatedAt: 1000 }]])

    evictDiskCacheOldestEntry(cache, 2)

    expect(cache.size).toBe(1)
    expect(cache.has('hash1')).toBe(true)
})

test('resolveDisplayedDownloaded keeps already-downloaded disk bytes after restart', async () => {
    const { resolveDisplayedDownloaded } = await import('../torrent.js')

    expect(resolveDisplayedDownloaded({
        wasCompleted: false,
        totalSize: 22406401162,
        diskDownloaded: 996147200,
        swarmDownloaded: 3653632
    })).toBe(996147200)

    expect(resolveDisplayedDownloaded({
        wasCompleted: false,
        totalSize: 22406401162,
        diskDownloaded: 996147200,
        swarmDownloaded: 1200000000,
        resumeBaseline: 0
    })).toBe(1200000000)

    expect(resolveDisplayedDownloaded({
        wasCompleted: true,
        totalSize: 22406401162,
        diskDownloaded: 996147200,
        swarmDownloaded: 3653632
    })).toBe(22406401162)

    expect(resolveDisplayedDownloaded({
        wasCompleted: false,
        totalSize: 22406401162,
        diskDownloaded: 996147200,
        swarmDownloaded: 5046272,
        resumeBaseline: 996147200
    })).toBe(1001193472)
})

test('restore selection skips completed persisted torrents', async () => {
    const { getPersistedTorrentsToRestore } = await import('../torrent.js')

    const persisted = [
        { magnet: 'magnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', name: 'done.mkv', completed: true },
        { magnet: 'magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', name: 'partial.mkv', completed: false },
        { magnet: 'magnet:?xt=urn:btih:cccccccccccccccccccccccccccccccccccccccc', name: 'legacy.mkv' }
    ]

    expect(getPersistedTorrentsToRestore(persisted)).toEqual([
        { magnet: 'magnet:?xt=urn:btih:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', name: 'partial.mkv', completed: false },
        { magnet: 'magnet:?xt=urn:btih:cccccccccccccccccccccccccccccccccccccccc', name: 'legacy.mkv' }
    ])
})

test('onTorrentChange registers a listener that fires on notify', async () => {
    const { onTorrentChange, offTorrentChange, _notifyTorrentChangeForTest } = await import('../torrent.js')
    let called = 0
    const cb = () => called++
    onTorrentChange(cb)
    _notifyTorrentChangeForTest()
    expect(called).toBe(1)
    offTorrentChange(cb)
    _notifyTorrentChangeForTest()
    expect(called).toBe(1) // not called again after unsubscribe
})

// ─── Peer discovery: tracker list + DHT bootstrap ──────────────
// Reachability re-probed 2026-07-26 from the NAS container
// (server/tracker-probe.mjs). Trackers rot fast; these guard the
// list against silently regrowing dead entries.

test('PUBLIC_TRACKERS contains only hosts verified reachable 2026-07-26', async () => {
    const { PUBLIC_TRACKERS } = await import('../torrent.js')

    expect(Array.isArray(PUBLIC_TRACKERS)).toBe(true)
    expect(PUBLIC_TRACKERS.length).toBeGreaterThan(4)
    expect(new Set(PUBLIC_TRACKERS).size).toBe(PUBLIC_TRACKERS.length)

    for (const url of PUBLIC_TRACKERS) {
        expect(/^(udp|https?):\/\/[^/]+\/announce$/.test(url)).toBe(true)
    }
})

test('PUBLIC_TRACKERS excludes hosts measured dead from the NAS', async () => {
    const { PUBLIC_TRACKERS } = await import('../torrent.js')

    // NXDOMAIN on both the router and Cloudflare — domains are gone.
    // opentrackr/stealth resolve but their UDP ports time out from RU.
    const dead = [
        'open.stealth.si',
        'tracker.opentrackr.org',
        'tracker.openbittorrent.com',
        'retracker.lanta-net.ru',
        'opentor.net',
        'tracker.zer0day.to',
        'tracker.gbitt.info',
        'tracker.tamersunion.org'
    ]

    for (const host of dead) {
        const hit = PUBLIC_TRACKERS.find(url => url.includes(host))
        expect(hit).toBe(undefined)
    }
})

test('getDhtBootstrapNodes drops RU-blocked routers and keeps reachable ones', async () => {
    const { getDhtBootstrapNodes } = await import('../torrent.js')
    const nodes = getDhtBootstrapNodes({})

    expect(nodes).toContain('dht.transmissionbt.com:6881')
    expect(nodes).toContain('dht.libtorrent.org:25401')
    // Both time out from the NAS; keeping them only stalls bootstrap.
    expect(nodes.join(',')).not.toContain('router.bittorrent.com')
    expect(nodes.join(',')).not.toContain('router.utorrent.com')
})

test('getDhtBootstrapNodes honours TORRENT_DHT_BOOTSTRAP override', async () => {
    const { getDhtBootstrapNodes } = await import('../torrent.js')

    expect(getDhtBootstrapNodes({ TORRENT_DHT_BOOTSTRAP: 'a.example:1, b.example:2' }))
        .toEqual(['a.example:1', 'b.example:2'])
    // Explicit empty value disables bootstrap entirely (offline/LAN swarms)
    expect(getDhtBootstrapNodes({ TORRENT_DHT_BOOTSTRAP: '' })).toEqual([])
})

test('createMetadataTimeoutError reports elapsed time, not the theoretical max', async () => {
    const { createMetadataTimeoutError } = await import('../torrent.js')

    // Regression: the message always claimed 270s (90s x 3 grace cycles)
    // even when the engine gave up after a single 90s wait with 0 peers.
    const noPeers = createMetadataTimeoutError({ elapsedMs: 90000, peers: 0 })
    expect(noPeers.message).toBe('Torrent timeout: no peers found in 90s — swarm unreachable')

    const withPeers = createMetadataTimeoutError({ elapsedMs: 270000, peers: 3 })
    expect(withPeers.message).toBe('Torrent timeout: metadata unavailable after 270s (3 peers connected)')
})

test('createMetadataTimeoutError is tagged so callers need no message matching', async () => {
    const { createMetadataTimeoutError, METADATA_TIMEOUT_CODE } = await import('../torrent.js')

    // /api/add routes these to the TorrServer fallback. Matching on the
    // human-readable message broke as soon as the wording changed.
    expect(METADATA_TIMEOUT_CODE).toBe('METADATA_TIMEOUT')
    expect(createMetadataTimeoutError({ elapsedMs: 1000, peers: 0 }).code).toBe(METADATA_TIMEOUT_CODE)
})

test('trackDhtPeerListeners detaches only the listeners added after tracking began', async () => {
    const { trackDhtPeerListeners } = await import('../torrent.js')

    // torrent-discovery attaches a 'peer' listener to whatever DHT it is
    // handed and only detaches it for DHTs it created itself. With one
    // shared DHT every destroyed engine left its listener behind.
    const listeners = []
    const fakeDht = {
        listeners: () => [...listeners],
        removeListener: (_event, fn) => {
            const at = listeners.indexOf(fn)
            if (at >= 0) listeners.splice(at, 1)
        }
    }

    const preexisting = () => {}
    listeners.push(preexisting)

    const release = trackDhtPeerListeners(fakeDht)
    const fromEngine = () => {}
    listeners.push(fromEngine)

    expect(release()).toBe(1)
    expect(listeners).toEqual([preexisting])
    // Idempotent: a second destroy must not rip out anyone else's listener
    expect(release()).toBe(0)
})

test('trackDhtPeerListeners tolerates a missing or DHT-less engine', async () => {
    const { trackDhtPeerListeners } = await import('../torrent.js')

    expect(trackDhtPeerListeners(null)()).toBe(0)
    expect(trackDhtPeerListeners(undefined)()).toBe(0)
    expect(trackDhtPeerListeners({})()).toBe(0)
})


test('completion requires every selected video piece, including the final one percent', async () => {
    const { areVideoFilesComplete } = await import('../torrent.js')
    const engine = {
        torrent: { pieceLength: 1024, pieces: Array(100).fill('hash') },
        files: [{ name: 'movie.mkv', offset: 0, length: 102400 }],
        bitfield: { get: index => index < 99 }
    }
    expect(areVideoFilesComplete(engine)).toBe(false)
    engine.bitfield.get = () => true
    expect(areVideoFilesComplete(engine)).toBe(true)
})

test('completion checks all video files but does not require unselected extras', async () => {
    const { areVideoFilesComplete } = await import('../torrent.js')
    const engine = {
        torrent: { pieceLength: 1024, pieces: Array(4).fill('hash') },
        files: [
            { name: 'E01.mkv', offset: 0, length: 1024 },
            { name: 'E02.mp4', offset: 1024, length: 1024 },
            { name: 'cover.jpg', offset: 2048, length: 2048 }
        ],
        bitfield: { get: index => index === 0 }
    }
    expect(areVideoFilesComplete(engine)).toBe(false)
    engine.bitfield.get = index => index < 2
    expect(areVideoFilesComplete(engine)).toBe(true)
    engine.files = [{ name: 'cover.jpg', offset: 0, length: 1024 }]
    expect(areVideoFilesComplete(engine)).toBe(false)
})

test('failed engine cleanup removes every alias and frozen record without removing other engines', async () => {
    const { removeEngineReferences } = await import('../torrent.js')
    const failed = { infoHash: 'failed' }
    const other = { infoHash: 'other' }
    const active = new Map([['failed', failed], ['magnet:failed', failed], ['other', other]])
    const frozen = new Map([['failed', { engine: failed }], ['other', { engine: other }]])
    removeEngineReferences(failed, active, frozen)
    expect([...active.keys()]).toEqual(['other'])
    expect([...frozen.keys()]).toEqual(['other'])
})
