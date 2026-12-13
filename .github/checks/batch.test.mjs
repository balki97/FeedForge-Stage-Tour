import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { PNG } from 'pngjs'
import { gameArt } from '../../desktop/game-art.mjs'
import { exercise } from '../../core/demo.mjs'
import { audioGroups } from '../../core/game-media.mjs'
import { discover, prepareFile, installPrepared } from '../../desktop/batch.mjs'
import { bundle, gameBundle, openSong, saveZip } from '../../desktop/library.mjs'
import { readNative } from '../../core/native.mjs'

test('folder batch groups loose chart siblings, excludes its destination, preserves existing songs and retries', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'feedforge-batch-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const demo = exercise(),
    loose = path.join(dir, 'one'),
    dest = path.join(dir, 'exports')
  await fs.mkdir(loose)
  await fs.mkdir(dest)
  const files = bundle(demo.song, null, demo.assets)
  for (const [name, b] of files) await fs.writeFile(path.join(loose, name), b)
  await fs.writeFile(path.join(dest, 'ignored.gp5'), '')
  const zip = await saveZip(path.join(dir, 'two.zip'), files)
  const plan = await discover([dir, zip, path.join(loose, 'song.ini')], dest)
  assert.equal(plan.files.length, 2)
  assert.deepEqual(plan.warnings, [])
  const a = await prepareFile(zip, dest, openSong)
  const both = await Promise.all([installPrepared(a, dest), installPrepared(a, dest)])
  assert.deepEqual(both.map((x) => x.status).sort(), ['converted', 'skipped'])
  assert.equal((await prepareFile(plan.files[0], dest, openSong)).status, 'skipped')
  const report = JSON.parse(await fs.readFile(path.join(a.output, 'feedforge.json')))
  assert.ok(report.Lead)
  assert.equal(report.Format, 1)
  const native = readNative(await fs.readFile(path.join(a.output, 'song.dat')))
  assert.ok(native.native.blocks[8].length && native.native.blocks[9].length)
  assert.equal((await fs.readdir(dest)).filter((n) => n.startsWith('.feedforge-')).length, 0)
})
test('game output generates missing levels while retaining original metadata and authored notes', () => {
  const demo = exercise(),
    s = structuredClone(demo.song)
  for (const [k] of Object.entries(s.notes)) if (!k.startsWith('Expert')) s.notes[k] = []
  const { files } = gameBundle(s, null, demo.assets)
  const meta = JSON.parse(files.get('feedforge.json')),
    compiled = readNative(files.get('song.dat')).song
  const original = readNative(files.get('chart-authored.bin')).song
  assert.equal(original.notes.EasySingle.length, 0)
  assert.equal(original.notes.ExpertSingle.length, s.notes.ExpertSingle.length)
  assert.equal(meta.Authored.Lead, 8)
  assert.equal(meta.Lead, 15)
  assert.ok(
    compiled.notes.EasySingle.length &&
      compiled.notes.ExpertSingle.length >= compiled.notes.EasySingle.length,
  )
  assert.equal(s.notes.EasySingle.length, 0)
})
test('Ogg Opus, disguised Opus and split recordings are routed through decoding', () => {
  const fake = Buffer.from('OggS' + '.'.repeat(24) + 'OpusHead')
  const a = new Map([
    ['guitar.ogg', fake],
    ['bass.mp3', fake],
    ['drums_1.mp3', Buffer.alloc(1)],
    ['drums_2.flac', Buffer.alloc(1)],
    ['song.ogg', Buffer.from('vorbis')],
  ])
  assert.deepEqual(
    audioGroups(a).map((x) => [x.slot, x.files.length]),
    [
      ['guitar', 1],
      ['bass', 1],
      ['drums', 2],
    ],
  )
  assert.equal(audioGroups(a, -300).length, 4)
})

test('game album pixels are bottom-up and invalid image dimensions are bounded', () => {
  const png = new PNG({ width: 1, height: 2 })
  png.data.set([255, 0, 0, 255, 0, 0, 255, 255])
  const input = PNG.sync.write(png)
  const output = gameArt(input)
  assert.deepEqual([...output.subarray(8)], [0, 0, 255, 255, 255, 0, 0, 255])
  assert.equal(output.readUInt32LE(4), 2)
  input.writeUInt32BE(20000000, 16)
  assert.throws(() => gameArt(input), /megapixels/)
})
test('missing audio length measures untouched streams without transcoding', () => {
  const assets = new Map([['song.ogg', Buffer.from('vorbis')]])
  assert.equal(audioGroups(assets, 0).length, 0)
  assert.equal(audioGroups(assets, 0, true)[0].measureOnly, true)
})
