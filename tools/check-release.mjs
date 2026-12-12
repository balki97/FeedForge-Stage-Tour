import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import path from 'node:path'
import { checkRelease, downloadRelease } from '../desktop/updates.mjs'
import pkg from '../package.json' with { type: 'json' }
import { releaseTarget } from '../desktop/release-target.mjs'
const target = releaseTarget(...(process.argv[2] || 'win32-x64').split('-'))
const dir = process.argv[3] || 'release'
const metadata = await fs.readFile(path.join(dir, target.manifest))
const local = async () => new Response(metadata)
const info = await checkRelease('0.0.0', local, target)
assert.equal(info.version, pkg.version)
assert.equal(await checkRelease(pkg.version, local, target), null)
assert.equal(info.notes, (await fs.readFile('RELEASE-NOTES.md', 'utf8')).trim())
let progress
const result = await downloadRelease(
  info,
  '.qa',
  new AbortController().signal,
  (p) => (progress = p),
  async (url) => {
    const filename = target.filename(pkg.version)
    assert.ok(url.endsWith('/v' + pkg.version + '/' + filename))
    return new Response(Readable.toWeb(createReadStream(path.join(dir, filename))))
  }, target,
)
assert.equal((await fs.stat(result)).size, info.size)
assert.equal(progress, 100)
await fs.unlink(result)
await fs.rmdir(path.dirname(result))
console.log(
  'Verified signed metadata, version gate, release notes and installer',
  info.version,
  info.size,
  info.sha256,
)
