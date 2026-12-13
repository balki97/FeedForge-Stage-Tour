import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { bundle, exportFolder, openSong, readSng, saveZip, title } from '../../desktop/library.mjs'
import { blank } from '../../core/song.mjs'
import { exercise } from '../../core/demo.mjs'
async function temp(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-stage-test-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  return dir
}
test('Stage Tour song ZIP and Stage Tour song both preserve the chart and recordings', async (t) => {
  const dir = await temp(t),
    { song, assets } = exercise()
  const files = bundle(song, null, assets)
  for (const name of ['Song.zip', 'Song.ffstage']) {
    const file = await saveZip(path.join(dir, name), files)
    const read = await openSong(file)
    assert.deepEqual(read.source.song, song)
    assert.deepEqual(read.assets, assets)
    await assert.rejects(saveZip(file, files), /EEXIST/)
  }
})
test('Draft ZIP can be saved before adding audio', async (t) => {
  const dir = await temp(t),
    song = blank()
  const file = await saveZip(path.join(dir, 'Draft.zip'), bundle(song, null, new Map(), true))
  assert.deepEqual((await openSong(file)).source.song, song)
})
test('Song folder writes only recognized names, protects existing songs', async (t) => {
  const dir = await temp(t),
    { song, assets } = exercise()
  assets.set('../bad', Buffer.alloc(0))
  const files = bundle(song, null, assets),
    name = title(song.meta)
  const folder = await exportFolder(dir, name, files)
  assert.deepEqual((await openSong(path.join(folder, 'song.ini'))).source.song, song)
  await assert.rejects(exportFolder(dir, name, files), /already exists/)
  await assert.rejects(exportFolder(dir, '../bad', files))
  assert.deepEqual(await fs.readdir(dir), [name])
})
function sng(name = 'notes.chart') {
  const u64 = (n) => {
    const b = Buffer.alloc(8)
    b.writeBigUInt64LE(BigInt(n))
    return b
  }
  const bytes = Buffer.from('sample bytes')
  const header = Buffer.concat([Buffer.from('SNGPKG'), Buffer.from([1, 0, 0, 0]), Buffer.alloc(16, 42)])
  const metadata = Buffer.concat([
    u64(1),
    Buffer.from([4, 0, 0, 0]),
    Buffer.from('name'),
    Buffer.from([1, 0, 0, 0]),
    Buffer.from('X'),
  ])
  const indexSize = 8 + 1 + name.length + 16
  const start = header.length + metadata.length + indexSize + 24
  const index = Buffer.concat([
    u64(1),
    Buffer.from([name.length]),
    Buffer.from(name),
    u64(bytes.length),
    u64(start),
  ])
  return Buffer.concat([
    header,
    u64(metadata.length),
    metadata,
    u64(indexSize),
    index,
    u64(bytes.length),
    bytes.map((v, i) => v ^ 42 ^ i),
  ])
}
test('SNG v1 reads masked bytes, ignores paths and rejects truncated data', () => {
  const files = readSng(sng())
  assert.equal(files.get('notes.chart').toString(), 'sample bytes')
  assert.match(files.get('song.ini').toString(), /name = X/)
  assert.equal(readSng(sng('../notes.chart')).size, 1)
  assert.throws(() => readSng(sng().subarray(0, -2)))
})
