import { currentSongFolder } from '../../desktop/revisions.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { addToStereo, peakGain } from '../../core/stereo.mjs'
import { paddedWav } from '../../ui/wav.js'
import { installEditorSong } from '../../desktop/editor-install.mjs'
import { openSong, gameBundle, bundle, title } from '../../desktop/library.mjs'
import { exercise } from '../../core/demo.mjs'

const buffer = (channels) => ({
  length: channels[0].length,
  numberOfChannels: channels.length,
  sampleRate: 44100,
  getChannelData: (i) => channels[i],
})
test('summing loud stems retains waveform ratios, stereo balance, silence and timing in PCM', () => {
  const stereo = [new Float32Array(3), new Float32Array(3)]
  const b = buffer([
    [0.875, 0.5, -0.875],
    [0.4375, 0.25, -0.4375],
  ])
  addToStereo(stereo, b)
  addToStereo(stereo, b)
  const wav = paddedWav(buffer(stereo), 1000 / 44100, peakGain(stereo))
  const ints = new DataView(wav.buffer)
  assert.deepEqual(
    Array.from({ length: 8 }, (_, i) => ints.getInt16(44 + 2 * i, true)),
    [0, 0, 32767, 16384, 18725, 9362, -32768, -16384],
  )
  assert.equal(
    peakGain([
      [0, 0.1],
      [-0.6, 0],
    ]),
    1,
  )
  assert.throws(() => peakGain([[NaN]]), /invalid audio/)
})
test('quad surround sides and 5.1 center survive game conversion', () => {
  const mix = () => [new Float32Array(1), new Float32Array(1)]
  const quad = mix()
  addToStereo(quad, buffer([[0], [0], [1], [0.5]]))
  assert.deepEqual(
    quad.map((c) => c[0]),
    [0.5, 0.25],
  )
  const surround = mix()
  addToStereo(surround, buffer([[0], [0], [1], [1], [0], [1]]))
  assert.ok(Math.abs(surround[0][0] - Math.SQRT1_2) < 0.00001)
  assert.ok(Math.abs(surround[1][0] - 2 * Math.SQRT1_2) < 0.00001)
  assert.throws(() => addToStereo(mix(), buffer([[1], [0], [0]])), /3-channel/)
})
test('cancel, foreign folder, and approved editor updates preserve the previous install', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'feedforge-install-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const songs = path.join(dir, 'Songs')
  await fs.mkdir(songs)
  const { song, assets } = exercise(),
    name = title(song.meta)
  const write = async (confirm) =>
    installEditorSong(
      songs,
      name,
      gameBundle(song, null, assets).files,
      bundle(song, null, assets, true),
      confirm,
    )
  const output = await write(() => assert.fail('new song needs no replacement'))
  const manifest = path.join(output, 'feedforge.json'),
    previous = await fs.readFile(manifest)
  await fs.writeFile(path.join(output, 'my-notes.txt'), 'keep')
  song.meta.album = 'Revised'
  assert.equal(await write(() => false), undefined)
  assert.deepEqual(await fs.readFile(manifest), previous)
  await fs.writeFile(manifest, '{}')
  await assert.rejects(
    write(() => assert.fail()),
    /another song/,
  )
  await fs.writeFile(manifest, previous)
  await write(() => true)
  assert.equal(await fs.readFile(path.join(output, 'my-notes.txt'), 'utf8'), 'keep')
  const current = await currentSongFolder(output)
  const reopened = await openSong(path.join(current, '.feedforge-project.zip'))
  assert.equal(reopened.source.song.meta.album, 'Revised')
  assert.equal((await openSong(path.join(output, 'song.dat'))).source.song.meta.album, 'Revised')
  assert.deepEqual(
    (await fs.readdir(songs)).filter((s) => !s.startsWith('.')),
    [name],
  )
})
