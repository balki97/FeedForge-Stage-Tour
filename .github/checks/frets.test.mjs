import assert from 'node:assert/strict'
import test from 'node:test'
import { readChart } from '../../core/chart.mjs'
import { previewFrets } from '../../core/frets.mjs'
import { midiFrets, readNative, writeNative } from '../../core/native.mjs'
import { editNotes, getTechniques, toggleTechnique, withTechniques } from '../../core/techniques.mjs'
import { exercise } from '../../core/demo.mjs'
import { gameBundle } from '../../desktop/library.mjs'
import { fixture } from './fixtures.mjs'

const note = (tick, lane, len = 0) => ({ tick, lane, len })
function preview(song, key) {
  const groups = previewFrets(song, key)
  return song.notes[key].map((n) => groups.get(n).style)
}

test('Bass strums, natural HOPOs, both flip directions and taps match installed and authored charts', () => {
  const source = readChart(`[ExpertDoubleBass]
    0 = N 0 0
    48 = N 1 0
    96 = N 2 0
    96 = N 5 0
    288 = N 3 0
    288 = N 5 0
    336 = N 4 0
    336 = N 6 0
    384 = N 4 0
    432 = N 1 60
    432 = N 2 0
    480 = N 7 0
    545 = N 1 0
    611 = N 2 0`, { name: 'Bass test', artist: 'FeedForge', delay: '275' })
  const song = { ...source.song, techniques: getTechniques(source.extra) }
  const key = 'ExpertDoubleBass'
  const expected = [0, 1, 0, 1, 2, 0, 0, 0, 1, 1, 0]
  assert.deepEqual(preview(song, key), expected)
  const { files } = gameBundle(song, withTechniques(song, source), exercise().assets)
  for (const file of ['chart.bin', 'chart-authored.bin', 'song.dat']) {
    const reopened = readNative(files.get(file)).song
    assert.deepEqual(reopened.notes[key].map((n) => n.style), expected)
    assert.deepEqual(preview(reopened, key), expected)
  }
})

test('Recalculate the following note after edits and honor the song threshold and first attack', () => {
  const key = 'MediumSingle'
  const { song } = readChart('[MediumSingle]\n0 = N 1 0\n96 = N 2 0\n192 = N 3 0')
  song.techniques = getTechniques()
  assert.deepEqual(preview(song, key), [0, 0, 0])
  song.meta.eighthnote_hopo = '1'
  assert.deepEqual(preview(song, key), [0, 1, 1])
  const flipped = toggleTechnique(song, key, song.notes[key][1], 5)
  assert.deepEqual(preview(flipped, key), [0, 0, 1])
  assert.deepEqual(preview(toggleTechnique(flipped, key, song.notes[key][1], 5), key), [0, 1, 1])
  assert.deepEqual(preview(editNotes(flipped, key, song.notes[key].slice(1)), key), [0, 1])
  assert.deepEqual(preview(editNotes(song, key, [note(0, 1), note(192, 3)]), key), [0, 0])
  song.meta.hopo_frequency = '95'
  assert.deepEqual(preview(song, key), [0, 0, 0])
})

test('MIDI force ranges, tap notes, open switches and difficulty-specific SysEx match the game export', () => {
  const source = fixture()
  const key = 'ExpertSingle'
  source.song.notes[key] = [note(0, 0), note(170, 1), note(340, 2), note(600, 2), note(800, 3),
    note(1000, 0), note(1100, 0), note(1400, 4)]
  const events = source.channels.find((c) => c.name === 'PART GUITAR').events
  events.length = 0
  for (const [tick, noteNumber] of [[340, 102], [600, 101], [800, 104]]) {
    events.push({ type: 'noteOn', tick, noteNumber }, { type: 'noteOff', tick: tick + 1, noteNumber })
  }
  for (const [tick, type, on] of [[1000, 1, 1], [1100, 1, 0], [1400, 4, 1]]) {
    events.push({ type: 'sysEx', tick, data: [80, 83, 0, 0, 3, type, on, 247] })
  }
  const song = { ...source.song, midiFrets: structuredClone(midiFrets(source)) }
  const expected = [0, 1, 0, 1, 2, 0, 1, 2]
  assert.deepEqual(preview(song, key), expected)
  const exported = readNative(writeNative(song, undefined, source).chart).song.notes[key]
  assert.deepEqual(exported.map((n) => n.style), expected)
  assert.equal(exported[5].lane, 7)
})
