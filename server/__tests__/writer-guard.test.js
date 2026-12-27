import assert from 'node:assert/strict'
import { test } from './test-runner.js'
import { claimPaths, releasePaths, reconcileDownloads, hasSequentialOwner } from '../writerGuard.js'

const hash = 'a'.repeat(40)
const magnet = 'magnet:?xt=urn:btih:' + hash
test('restart gives ambiguous bytes to native verification and preserves rollback metadata', () => {
    const native = { magnet: magnet.toUpperCase(), completed: false }
    const ts = { infoHash: hash, magnet: magnet + '&dn=fixture', fresh: false }
    const other = { infoHash: 'b'.repeat(40) }
    const saved = { torrents: [native], tsDownloads: [ts, other] }
    const rollback = JSON.stringify(saved)
    const result = reconcileDownloads(saved)
    assert.equal(JSON.stringify(saved), rollback)
    assert.deepEqual(result.tsDownloads, [other])
    assert.deepEqual(result.torrents, [native])
    assert.deepEqual(result.writerConflicts, [ts])
    assert.deepEqual(reconcileDownloads(JSON.parse(JSON.stringify(result))), result)
    assert.equal(hasSequentialOwner(result, hash), false)
    assert.equal(hasSequentialOwner(result, other.infoHash.toUpperCase()), true)
    assert.deepEqual(reconcileDownloads(JSON.parse(rollback)), result)
})

test('two hashes cannot claim the same normalized file, including during a failed batch', () => {
    const a = {}, b = {}, c = {}
    const files = (...paths) => paths.map(path => ({ path }))
    try {
        claimPaths(a, files('dir/a.mkv'))
        assert.throws(() => claimPaths(b, files('free.mkv', 'dir/./a.mkv')), /already owned/)
        claimPaths(c, files('free.mkv'))
        releasePaths(b)
        assert.throws(() => claimPaths(b, files('dir/a.mkv')), /already owned/)
        releasePaths(a)
        claimPaths(b, files('dir/a.mkv'))
        assert.throws(() => claimPaths(a, files('../escape.mkv')), /traversal/)
    } finally { for (const owner of [a,b,c]) releasePaths(owner) }
})

test('LowDB restart twice and metadata rollback preserve sparse bytes and one restore owner', async () => {
    const fs = await import('node:fs/promises')
    const os = await import('node:os')
    const path = await import('node:path')
    const { execFileSync } = await import('node:child_process')
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'writer-restart-'))
    const file = path.join(root, 'fixture.mkv')
    const db = path.join(root, 'db.json')
    const saved = JSON.stringify({ torrents: [{ magnet, completed: false }], tsDownloads: [
        { infoHash: hash, magnet, fresh: false }
    ] })
    try {
        await fs.writeFile(file, 'prefix')
        await fs.truncate(file, 8192)
        const original = await fs.readFile(file)
        const restart = async () => {
            execFileSync(process.execPath, ['--input-type=module', '-e',
                'await import(' + JSON.stringify(new URL('../db.js', import.meta.url).href) + ')'],
                { env: { ...process.env, DB_PATH: db, DOWNLOAD_PATH: root }, stdio: 'pipe' })
            const data = JSON.parse(await fs.readFile(db, 'utf8'))
            assert.equal(data.torrents.length, 1)
            assert.equal(data.tsDownloads.length, 0)
            assert.equal(data.writerConflicts.length, 1)
            assert.deepEqual(await fs.readFile(file), original)
        }
        await fs.writeFile(db, saved)
        await restart()
        await restart()
        await fs.writeFile(db, saved)
        assert.equal(await fs.readFile(db, 'utf8'), saved)
        await restart()
    } finally { await fs.rm(root, { recursive: true, force: true }) }
})
