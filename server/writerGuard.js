import { safeJoinDownloadPath } from './utils/filePath.js'
import { extractBtihFromMagnet } from './utils/magnetHash.js'

/**
 * Only the native verifier can safely read a possibly sparse partial file.
 * Archive conflicting sidecar rows before either restoration loop runs.
 * The caller commits both lists in one LowDB write, never touching media.
 */
export function reconcileDownloads(data) {
    const native = new Set((data.torrents || []).map(t => extractBtihFromMagnet(t?.magnet)).filter(Boolean))
    const conflicts = [], active = []
    for (const row of data.tsDownloads || []) {
        const hash = row.infoHash?.toLowerCase()
        if (native.has(hash)) conflicts.push(row)
        else active.push(row)
    }
    if (!conflicts.length) return data
    return { ...data, tsDownloads: active, writerConflicts: [...(data.writerConflicts || []), ...conflicts] }
}

export function hasSequentialOwner(data, hash) {
    return data.tsDownloads?.some(row => row.infoHash?.toLowerCase() === hash.toLowerCase()) || false
}

// One Node process owns the download directory. Reserve all paths together,
// with no await between checking and committing the complete set.
const owners = new Map()
export function claimPaths(owner, files, root = process.env.DOWNLOAD_PATH || './downloads') {
    const paths = files.map(file => safeJoinDownloadPath(root, file.path))
    for (const key of paths) {
        if (owners.has(key) && owners.get(key) !== owner) {
            throw new Error('Download path already owned by another writer')
        }
    }
    for (const key of paths) owners.set(key, owner)
}

export function releasePaths(owner) {
    for (const [key, current] of owners) if (current === owner) owners.delete(key)
}
