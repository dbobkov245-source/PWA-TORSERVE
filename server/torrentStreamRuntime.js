import fs from 'fs'
import path from 'path'
import Module, { createRequire } from 'module'

const require = createRequire(import.meta.url)
const STOCK_TORRENT_MAX_REQUESTS = 5
const DEFAULT_TORRENT_MAX_REQUESTS = 32
const SWARM_INIT_SOURCE = 'var swarm = pws(infoHash, opts.id, { size: (opts.connections || opts.size), speed: 10 })'
const SWARM_INIT_PATCHED = 'var swarm = pws(infoHash, opts.id, { size: (opts.connections || opts.size), speed: 10, utp: opts.utp })'
const DEFAULT_MAX_PENDING_WRITE_MB = 64
// Write backpressure. A verified piece goes to ImmediateChunkStore, which holds
// the buffer until the disk write completes and never slows the swarm down, so
// a network faster than the disk queues pieces without bound (lab: 1.46GB in 9s
// at 20MB/s disk; NAS: OOM-killed at the 768MB cgroup every minute). Count the
// queued bytes and stop asking peers for more while they exceed the budget;
// each finished write re-runs the request loop.
const PIECE_PUT_SOURCE = '      engine.store.put(index, buffer)\n'
const PIECE_PUT_PATCHED = [
    '      engine.pendingWriteBytes = (engine.pendingWriteBytes || 0) + buffer.length',
    '      engine.store.put(index, buffer, function () {',
    '        engine.pendingWriteBytes -= buffer.length',
    '        onupdatetick()',
    '      })',
    ''
].join('\n')
const WIRE_UPDATE_SOURCE = '      if (wire.peerChoking) return\n'
const WIRE_UPDATE_PATCHED = WIRE_UPDATE_SOURCE +
    '      if (engine.pendingWriteBytes >= MAX_PENDING_WRITE_BYTES) return\n'
const runtimeCache = new Map()

// One pool per compiled runtime, shared by all native downloads. Charge a
// whole piece before its first reservation, including as-yet missing blocks.
// Keep the charge through verification and the asynchronous disk write.
export function createPiecePool(limit) {
    let used = 0
    const waiting = new Set()
    return function attach(engine, wake, discard) {
        const held = new Map()
        engine.reservedPieceBytes = 0
        function release(index) {
            const entry = held.get(index)
            if (!entry) return
            held.delete(index)
            used -= entry.bytes
            engine.reservedPieceBytes -= entry.bytes
            for (const resume of waiting) process.nextTick(resume)
            waiting.clear()
        }
        function sweep() {
            const now = Date.now()
            for (const [index, entry] of held) {
                if (entry.writing || now - entry.last < 30000) continue
                // Abandoned selection or disconnected source. Keep any
                // live requests, discard only unverified, idle fragments.
                if (discard(index)) release(index)
            }
        }
        const timer = setInterval(sweep, 5000)
        timer.unref()
        return {
            reserve(index, bytes) {
                if (held.has(index)) return true
                // Permit one oversized piece only when the pool is empty.
                if (used && used + bytes > limit) {
                    waiting.add(wake)
                    return false
                }
                held.set(index, { bytes, last: Date.now() })
                used += bytes
                engine.reservedPieceBytes += bytes
                return true
            },
            touch(index) {
                const entry = held.get(index)
                if (entry) entry.last = Date.now()
            },
            writing(index) {
                held.get(index).writing = true
            },
            release,
            close() {
                clearInterval(timer)
                waiting.delete(wake)
                for (const [index, entry] of held) if (!entry.writing) release(index)
            }
        }
    }
}

function patchPieceBudget(source, bytes) {
    const changes = [
        ['var torrentStream = function', 'var attachPool = (' + createPiecePool.toString() + ')(' + bytes + ')\nvar torrentStream = function'],
        ['  var destroyed = false', '  var pool\n  var destroyed = false'],
        ['    var onrequest = function', `    pool = attachPool(engine, function () {
      if (!destroyed) onupdate()
    }, function (index) {
      if (!pieces[index] || reservations[index].some(Boolean)) return false
      pieces[index] = piece(pieces[index].length)
      reservations[index] = []
      return true
    })

    var onrequest = function`],
        ['      var reservation = p.reserve()', `      if (destroyed || !pool.reserve(index, p.length)) return false
      var reservation = p.reserve()`],
        ['        if (p !== pieces[index])', `        if (destroyed) return
        if (p !== pieces[index])`],
        ['          p.cancel(reservation)', `          p.cancel(reservation)
          if (p.missing === p.length && !r.some(Boolean)) pool.release(index)`],
        ['        if (!p.set(reservation, block, wire))', `        pool.touch(index)
        if (block.buffer.byteLength > block.length) block = Buffer.from(block)
        if (!p.set(reservation, block, wire))`],
        ['          pieces[index] = piece(p.length)', '          pool.release(index)\n          pieces[index] = piece(p.length)'],
        ['      engine.pendingWriteBytes =', '      pool.writing(index)\n      engine.pendingWriteBytes ='],
        ['        engine.pendingWriteBytes -=', '        pool.release(index)\n        engine.pendingWriteBytes -='],
        ['    destroyed = true', '    destroyed = true\n    if (pool) pool.close()']
    ]
    for (const [anchor, replacement] of changes) {
        if (source.split(anchor).length !== 2) throw new Error('Unsupported torrent-stream source: ' + anchor)
        source = source.replace(anchor, () => replacement)
    }
    return source
}

function getPieceBudgetMB(env) {
    const value = parseInt(env.TORRENT_PIECE_BUDGET_MB, 10)
    return value > 0 ? value : 64
}

export function getTorrentMaxRequests(env = process.env) {
    const raw = env.TORRENT_MAX_REQUESTS
    if (raw === undefined) return DEFAULT_TORRENT_MAX_REQUESTS

    const parsed = parseInt(raw, 10)
    if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_TORRENT_MAX_REQUESTS
    return parsed
}

export function getTorrentMaxPendingWriteBytes(env = process.env) {
    const parsed = parseInt(env.TORRENT_MAX_PENDING_WRITE_MB, 10)
    const mb = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_PENDING_WRITE_MB
    return mb * 1048576
}

export function patchTorrentStreamSource(source, env = process.env) {
    const maxRequests = getTorrentMaxRequests(env)
    let patched = source

    if (!patched.includes('utp: opts.utp') && patched.includes(SWARM_INIT_SOURCE)) {
        patched = patched.replace(SWARM_INIT_SOURCE, SWARM_INIT_PATCHED)
    }

    if (patched.includes(PIECE_PUT_SOURCE) && patched.includes(WIRE_UPDATE_SOURCE)) {
        patched = patched
            .replace(PIECE_PUT_SOURCE, PIECE_PUT_PATCHED)
            .replace(WIRE_UPDATE_SOURCE, WIRE_UPDATE_PATCHED)
            .replace(
                `var MAX_REQUESTS = ${STOCK_TORRENT_MAX_REQUESTS}`,
                `var MAX_REQUESTS = ${STOCK_TORRENT_MAX_REQUESTS}\nvar MAX_PENDING_WRITE_BYTES = ${getTorrentMaxPendingWriteBytes(env)}`
            )
        patched = patchPieceBudget(patched, getPieceBudgetMB(env) * 1048576)
    } else {
        console.warn('[TorrentStream] write backpressure NOT applied: torrent-stream source changed')
    }

    if (maxRequests === STOCK_TORRENT_MAX_REQUESTS) return patched

    return patched.replace(
        `var MAX_REQUESTS = ${STOCK_TORRENT_MAX_REQUESTS}`,
        `var MAX_REQUESTS = ${maxRequests}`
    )
}

function loadPatchedTorrentStream(maxRequests, maxPendingWriteBytes, budgetMB) {
    const cacheKey = `max-requests:${maxRequests}:pending-write:${maxPendingWriteBytes}:pool:${budgetMB}`
    const cached = runtimeCache.get(cacheKey)
    if (cached) return cached

    const entryPath = require.resolve('torrent-stream')
    const originalSource = fs.readFileSync(entryPath, 'utf8')
    const patchedSource = patchTorrentStreamSource(originalSource, {
        TORRENT_PIECE_BUDGET_MB: String(budgetMB),
        TORRENT_MAX_REQUESTS: String(maxRequests),
        TORRENT_MAX_PENDING_WRITE_MB: String(maxPendingWriteBytes / 1048576)
    })

    if (patchedSource === originalSource) {
        const stock = require('torrent-stream')
        runtimeCache.set(cacheKey, stock)
        return stock
    }

    const syntheticPath = path.join(
        path.dirname(entryPath),
        `__patched_torrent_stream_max_${maxRequests}_pw_${maxPendingWriteBytes}.cjs`
    )

    const patchedModule = new Module(syntheticPath)
    patchedModule.filename = syntheticPath
    patchedModule.paths = Module._nodeModulePaths(path.dirname(entryPath))
    patchedModule._compile(patchedSource, syntheticPath)

    runtimeCache.set(cacheKey, patchedModule.exports)
    return patchedModule.exports
}

export function getTorrentStream(env = process.env) {
    return loadPatchedTorrentStream(getTorrentMaxRequests(env), getTorrentMaxPendingWriteBytes(env), getPieceBudgetMB(env))
}
