import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, difficulties, tracks } from '../../core/song.mjs'
import { getTechniques, copyLevel, toggleTechnique, withTechniques } from '../../core/techniques.mjs'
import { readChart, writeChart } from '../../core/chart.mjs'
import { readMidi, writeMidi } from '../../core/midi.mjs'
import { readNative, writeNative } from '../../core/native.mjs'
import { fixture } from './fixtures.mjs'
test('Copying into an empty difficulty keeps techniques independent and protects populated tracks', () => {
  let s = blank()
  s.techniques = getTechniques()
  s.notes.ExpertSingle = [{ tick: 192, lane: 3, len: 48 }]
  s = toggleTechnique(s, 'ExpertSingle', s.notes.ExpertSingle[0], 6)
  const easy = copyLevel(s, 'Single', 'Expert', 'Easy')
  assert.equal(copyLevel(easy, 'Single', 'Expert', 'Easy'), easy)
  easy.notes.EasySingle[0].lane = 0
  assert.equal(s.notes.ExpertSingle[0].lane, 3)
  const src = withTechniques(easy, null)
  const saved = readChart(writeChart(easy, src.extra))
  assert.deepEqual(saved.song.notes, easy.notes)
  assert.deepEqual(getTechniques(saved.extra).EasySingle, s.techniques.ExpertSingle)
  assert.equal(readNative(writeNative(easy, null, src).chart).song.notes.EasySingle[0].style, 2)
})
test('Each of the 16 standard chart and MIDI parts keeps its own timing. Native groove uses bass.', () => {
  const src = fixture()
  const s = structuredClone(src.song)
  for (const [i, k] of tracks.entries()) s.notes[k] = [{ tick: 192 * (i + 1), lane: i % 4, len: 0 }]
  const chart = readChart(writeChart({ ...s, format: 'chart' })).song
  assert.deepEqual(chart.notes, s.notes)
  const midi = readMidi(writeMidi(s, src)).song
  for (const k of tracks)
    assert.deepEqual(
      midi.notes[k].map((n) => [n.tick, n.lane]),
      s.notes[k].map((n) => [n.tick, n.lane]),
      k,
    )
  const native = readNative(writeNative(chart).dat).song
  for (const part of ['Single', 'DoubleBass', 'Drums'])
    for (const diff of difficulties) {
      const key = diff + part
      assert.deepEqual(
        native.notes[key].map((n) => [n.tick, n.lane]),
        s.notes[key].map((n) => [n.tick, n.lane]),
      )
    }
})
