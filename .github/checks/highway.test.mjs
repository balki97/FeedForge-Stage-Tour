import test from 'node:test'
import assert from 'node:assert/strict'
import { openSong } from '../../desktop/library.mjs'
import { fileURLToPath } from 'node:url'
import { addTone, highway } from '../../core/highway.mjs'

test('Easy keeps riff direction, repeated pitches and syncopation across real rests', () => {
  const groups = new Map()
  const ticks = [17, 497, 977, 1457, 1937, 2417, 12017, 12497]
  const pitches = [48, 50, 52, 52, 50, 48, 48, 50]
  for (const [i, t] of ticks.entries()) addTone(groups, t, pitches[i], t + 700)
  const notes = highway(groups, 480, (t) => t / 960)
  const easy = notes.filter((n) => n.pitch < 72)
  assert.deepEqual(
    easy.map((n) => n.tick),
    ticks,
  )
  assert.deepEqual(
    easy.slice(0, 6).map((n) => n.pitch),
    [60, 61, 62, 62, 61, 60],
  )
  assert.ok(easy.slice(0, -1).every((n, i) => n.end <= easy[i + 1].tick))
})
test('a dense, chorded performance keeps nested source attacks with playable grips', () => {
  const groups = new Map()
  for (let i = 0; i < 96; i++)
    for (const p of [40, 46, 49, 56, 64]) addTone(groups, i * 120, p + (i % 6), i * 120 + 180)
  const notes = highway(groups, 480, (t) => t / 960)
  let previous = new Set()
  for (const [d, cap] of [1, 1, 2, 3].entries()) {
    const base = 60 + 12 * d,
      part = notes.filter((n) => n.pitch >= base && n.pitch < base + 12)
    const ticks = new Set(part.map((n) => n.tick))
    const ordered = [...ticks]
    const minGap = [0.5, 0.34, 0.16, 0][d]
    assert.ok(ordered.slice(1).every((t, i) => (t - ordered[i]) / 960 >= minGap))
    for (const t of previous) assert.ok(ticks.has(t))
    for (const t of ticks) {
      const chord = part.filter((n) => n.tick === t)
      assert.equal(chord.length, cap)
      assert.equal(new Set(chord.map((n) => n.pitch)).size, cap)
      assert.ok(chord.every((n) => n.pitch - base < 5 && n.end > n.tick))
    }
    previous = ticks
  }
  assert.deepEqual([...previous], [...groups.keys()])
})
test('drums keep pad assignments, kick and simultaneous hits without three-hand grips', () => {
  const groups = new Map()
  for (const [i, lanes] of [
    [0, [0, 1, 2]],
    [1, [2]],
    [2, [1, 2, 3]],
    [3, [3]],
    [4, [4]],
  ])
    for (const lane of lanes) addTone(groups, 480 * i, lane, 480 * i + 1)
  const notes = highway(groups, 480, (t) => t / 960, true)
  assert.deepEqual(
    notes.filter((n) => n.tick === 0 && n.pitch >= 96).map((n) => n.pitch),
    [96, 97, 98],
  )
  for (const n of notes) {
    assert.ok(groups.get(n.tick).has((n.pitch - 60) % 12))
    assert.equal(n.end, n.tick + 1)
  }
  assert.equal(notes.filter((n) => n.tick === 960 && n.pitch >= 96).length, 2)
})

test('opening a GP5 unfolds written repeats, keeps the rest, vocal melody and mapped kit', async () => {
  const { source, assets } = await openSong(
    fileURLToPath(new URL('./repeating-quartet.gp5', import.meta.url)),
  )
  const { song } = source
  assert.equal(song.meta.name, 'Repeating quartet')
  assert.equal(assets.size, 0)
  assert.deepEqual(
    song.sections.map((s) => s.tick),
    [0, 3840],
  )
  assert.deepEqual(
    song.notes.EasySingle.map((n) => n.tick),
    [0, 960, 2880, 3840, 4800, 6720],
  )
  assert.deepEqual(
    song.notes.ExpertDrums.map((n) => n.lane),
    [0, 2, 1, 2, 0, 2, 1, 2],
  )
  assert.equal(song.meta.pro_drums, 'true')
  assert.equal(
    source.channels
      .find((c) => c.name === 'PART DRUMS')
      .events.filter((e) => e.noteNumber === 110 && e.type === 'noteOn').length,
    2,
  )
  assert.equal(song.notes.ExpertDoubleBass.length, 8)
  assert.equal(song.vocals, 8)
})

test('an ascending five-note phrase reaches each fret on Easy and Medium', () => {
  const groups = new Map()
  for (let i = 0; i < 5; i++) addTone(groups, i * 960, 40 + i * 3, i * 960 + 240)
  const notes = highway(groups, 480, (tick) => tick / 960)
  for (const base of [60, 72])
    assert.deepEqual(
      notes.filter((n) => n.pitch >= base && n.pitch < base + 12).map((n) => n.pitch - base),
      [0, 1, 2, 3, 4],
    )
})
