import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import fs from 'node:fs/promises'
import path from 'node:path'
import { blank } from '../../core/song.mjs'
import { readIni, readChart } from '../../core/chart.mjs'
import {
  getTechniques,
  togglePower,
  editNotes,
  toggleTechnique,
  withTechniques,
} from '../../core/techniques.mjs'
import { nativeBundle, openSong, exportFolder, saveZip } from '../../desktop/library.mjs'
import { catalogAt, readPac, diagramInfo } from '../../desktop/catalog.mjs'
import { readNative } from '../../core/native.mjs'
import { fixture } from './fixtures.mjs'
async function scratch(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-library-'))
  t.after(() => fs.rm(dir, { force: true, recursive: true }))
  return dir
}
test('STpc reads the bounded local index and rejects invalid offsets, versions and counts', async (t) => {
  const dir = await scratch(t),
    f = path.join(dir, 'songs.pac')
  const pkg = Buffer.alloc(500)
  pkg.write('STpc')
  pkg.writeUInt32LE(26101901, 4)
  pkg.writeUInt32LE(8, 40)
  pkg.writeUInt32LE(1, 52)
  const id = 'metallica_luxaeterna'
  pkg[56] = id.length
  pkg.write(id, 57)
  const start = 57 + id.length
  pkg.writeBigUInt64LE(220n, start + 32)
  pkg.writeUInt32LE(50, start + 40)
  pkg.writeBigUInt64LE(270n, start + 60)
  pkg.writeUInt32LE(230, start + 68)
  await fs.writeFile(f, pkg)
  const { entries, packageInfo } = await catalogAt(f)
  assert.deepEqual(packageInfo, {
    magic: 'STpc',
    version: 26101901,
    size: 500,
    directoryOffset: 52,
    directoryEnd: start + 72,
    firstPayload: 220,
    count: 1,
  })
  assert.equal(entries[0].recordOffset, 56)
  assert.equal(entries[0].recordBytes, 93)
  assert.deepEqual(entries[0].sections, [
    { role: 'chart', offset: 220, bytes: 50, endExclusive: 270 },
    { role: 'audio', offset: 270, bytes: 230, endExclusive: 500 },
  ])
  assert.equal(entries.length, 1)
  assert.equal(entries[0].artist, 'Metallica')
  for (const offset of [4, 40, 52, start + 32, start + 68]) {
    const bad = Buffer.from(pkg)
    bad.writeUInt32LE(0xffffffff, offset)
    await fs.writeFile(f, bad)
    await assert.rejects(readPac(f))
  }
})
test('Only diagram paths matching the exact song, instrument and difficulty are accepted', () => {
  const row = { id: 'a', parts: { guitar: { diffs: { expert: { img: 'https://elsewhere/', acts: [] } } } } }
  assert.throws(() => diagramInfo(row))
  row.parts.guitar.diffs.expert.img = 'paths/a/guitar_expert.webp'
  assert.ok(diagramInfo(row).parts.guitar.expert)
})
test('Author tap, HOPO flip, cymbal, power and delay, compile, scan and reopen loose native files', async (t) => {
  const root = await scratch(t)
  let s = blank('Original')
  s.meta.artist = 'Test'
  s.meta.delay = '250'
  s.techniques = getTechniques()
  const first = { lane: 0, tick: 0, len: 0 },
    second = { lane: 2, tick: 192, len: 96 }
  s = editNotes(s, 'ExpertSingle', [first, second])
  s = editNotes(s, 'ExpertDrums', [{ ...second, len: 0 }])
  s = toggleTechnique(s, 'ExpertSingle', first, 6)
  s = toggleTechnique(s, 'ExpertSingle', second, 5)
  s = toggleTechnique(s, 'ExpertDrums', second, 66)
  s = togglePower(s, 'ExpertSingle', 0, 384)
  const input = withTechniques(s, null)
  const { files } = nativeBundle(s, input, new Map([['song.wav', Buffer.from('fixture')]]), false)
  const folder = await exportFolder(root, 'Test', files)
  const scan = await catalogAt(root)
  assert.equal(scan.entries.length, 1)
  assert.equal(scan.entries[0].type, 'song.dat')
  for (const key of ['song.dat', 'chart.bin']) {
    const opened = await openSong(path.join(folder, key))
    const { song, extra } = opened.source
    assert.equal(song.meta.name, 'Original')
    assert.equal(song.notes.ExpertSingle[0].timeUs, 250000)
    assert.equal(song.notes.ExpertSingle[0].style, 2)
    assert.equal(song.notes.ExpertSingle[1].style, 1)
    assert.equal(song.notes.ExpertDrums[0].cymbal, true)
    assert.ok(extra.get('ExpertSingle').includes('96 = S 2 384'))
    assert.ok(opened.assets.has('song.wav'))
  }
  assert.equal(readIni(files.get('song.ini').toString()).delay, '0')
  const src = readChart(files.get('notes.chart').toString())
  assert.equal(getTechniques(src.extra).ExpertSingle.length, 3)
  assert.equal(editNotes(s, 'ExpertSingle', [first]).techniques.ExpertSingle.length, 2)
})
test('Convert imported MIDI to song.dat and preserve vocals when saving and reopening a project', async (t) => {
  const dir = await scratch(t),
    source = fixture()
  const assets = new Map([['guitar.ogg', Buffer.from('fixture')]])
  const { files } = nativeBundle(source.song, source, assets, false)
  const native = readNative(files.get('song.dat'), source.song.meta)
  assert.equal(native.song.vocals, 1)
  const draft = nativeBundle(native.song, native, assets, true)
  const file = await saveZip(path.join(dir, 'draft.zip'), draft.files)
  const restored = await openSong(file)
  assert.equal(restored.source.song.vocals, 1)
  assert.ok(restored.source.native.blocks[7].equals(native.native.blocks[7]))
})
