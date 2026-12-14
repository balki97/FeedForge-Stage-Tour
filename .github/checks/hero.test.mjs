import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture } from './fixtures.mjs'
import { readChart } from '../../core/chart.mjs'
import { readMidi } from '../../core/midi.mjs'
import { midiFrets, readNative, writeNative } from '../../core/native.mjs'
import { previewFrets } from '../../core/frets.mjs'
import { audioGroups } from '../../core/game-media.mjs'
import { heroBundle } from '../../desktop/library.mjs'

const mix = Buffer.from('test mix')
const assets = new Map([
  ['backing.ogg', mix],
  ['countin.wav', mix],
  ['cover.jpeg', mix],
])
function compiled(src) {
  return readNative(writeNative(src.song, undefined, src).dat, { name: 'Test song', artist: 'FeedForge' })
}
function ons(midi, part) {
  return midi.channels.find((c) => c.name === part).events.filter((e) => e.type === 'noteOn')
}

test('Compiled Stage Tour charts export frets, vocal phrases and power with one lead-in', () => {
  const src = compiled(fixture())
  src.song.meta.delay = '250'
  const { files, warnings } = heroBundle(src.song, src, assets)
  assert.deepEqual(warnings, [])
  assert.deepEqual([...files.keys()].sort(), ['album.jpg', 'notes.mid', 'song.ini', 'song.ogg'])
  assert.match(files.get('song.ini').toString(), /delay = 0/)
  const midi = readMidi(files.get('notes.mid'))
  assert.equal(midi.song.notes.ExpertSingle[0].tick, 360)
  assert.ok(ons(midi, 'PART GUITAR').some((n) => n.tick === 520 && n.noteNumber === 116))
  assert.deepEqual(
    ons(midi, 'PART VOCALS').map((n) => [n.tick, n.noteNumber]),
    [
      [720, 105],
      [720, 60],
    ],
  )
  assert.equal(
    midi.channels.find((c) => c.name === 'PART VOCALS').events.find((e) => e.type === 'lyrics').text,
    'Hello',
  )
  assert.equal(src.song.meta.delay, '250')
})

test('Difficulty-specific techniques, chords, open notes, sections and drum markers survive conversion', () => {
  const src = compiled(
    readChart(`[Song]
Resolution = 480
[SyncTrack]
0 = B 120000
480 = B 100000
480 = TS 3 3
[Events]
720 = E "section 紹介"
[EasySingle]
125 = N 3 0
[MediumDoubleBass]
0 = N 2 0
80 = N 3 0
[HardSingle]
0 = N 2 0
125 = N 1 0
125 = N 5 0
[ExpertSingle]
0 = N 7 0
125 = N 1 480
125 = N 4 0
125 = N 6 0
[ExpertDrums]
720 = N 2 0
720 = N 66 0
720 = N 35 0
840 = N 3 0
960 = N 0 0
960 = N 32 0`),
  )
  const { files } = heroBundle(src.song, src, assets)
  const midi = readMidi(files.get('notes.mid'))
  const song = { ...midi.song, midiFrets: midiFrets(midi) }
  assert.deepEqual(song.signatures.at(-1), { tick: 480, num: 3, den: 8 })
  assert.equal(song.sections[0].name, '紹介')
  assert.equal(song.tempos.at(-1).bpm, 100)
  assert.deepEqual(song.notes.ExpertSingle.map((n) => n.lane).sort(), [1, 4, 7])
  assert.equal(song.notes.ExpertSingle.find((n) => n.lane === 1).len, 480)
  for (const key of ['EasySingle', 'MediumDoubleBass', 'HardSingle', 'ExpertSingle']) {
    const groups = previewFrets(song, key)
    assert.deepEqual(
      song.notes[key].map((n) => groups.get(n).style),
      src.song.notes[key].map((n) => n.style),
    )
  }
  const drums = ons(midi, 'PART DRUMS')
  assert.ok(drums.some((n) => n.noteNumber === 98 && n.velocity === 127))
  assert.ok(drums.some((n) => n.noteNumber === 111))
  assert.ok(!drums.some((n) => n.noteNumber === 110))
  assert.ok(drums.some((n) => n.noteNumber === 95))
})

test('Authored MIDI and chart projects keep their format and compatible split stems', () => {
  const src = fixture()
  const stems = new Map([
    ['drums_1.ogg', mix],
    ['drums_2.ogg', mix],
    ['vocals_1.mp3', mix],
  ])
  assert.deepEqual(audioGroups(stems, 0, false, true), [])
  const { files } = heroBundle(src.song, src, stems)
  assert.deepEqual(files.get('notes.mid'), src.bytes)
  for (const name of stems.keys()) assert.deepEqual(files.get(name), mix)
  const chart = readChart('[ExpertSingle]\n0 = N 0 0', src.song.meta)
  assert.ok(heroBundle(chart.song, chart, assets).files.has('notes.chart'))
})

test('Unsupported codecs require rendering and negative delays pad only once', () => {
  const src = fixture()
  src.song.meta.delay = '-125'
  src.song.meta.song_length = '2000'
  const streams = { 'song.wav': Buffer.from('padded audio') }
  const stems = new Map([
    ['backing.flac', mix],
    ['guitar.opus', mix],
  ])
  assert.deepEqual(
    audioGroups(stems, 0, false, true).map((g) => g.slot),
    ['song', 'guitar'],
  )
  assert.throws(() => heroBundle(src.song, src, assets), /Decode/)
  const { files } = heroBundle(src.song, src, assets, { streams })
  assert.deepEqual(files.get('song.wav'), streams['song.wav'])
  assert.match(files.get('song.ini').toString(), /song_length = 2125/)
  assert.ok(!files.has('countin.wav'))
})

test('A Stage Tour slide becomes a MIDI pitch transition without a phantom syllable', () => {
  const src = compiled(fixture())
  src.native.voice.notes = [
    { tick: 480, end: 500, pitch: 60, text: 'Hello' },
    { tick: 500, end: 540, pitch: 60, text: '+' },
    { tick: 540, end: 580, pitch: 64, text: '' },
  ]
  const midi = readMidi(heroBundle(src.song, src, assets).files.get('notes.mid'))
  const events = midi.channels.find((c) => c.name === 'PART VOCALS').events
  assert.deepEqual(
    events.filter((e) => e.type === 'lyrics').map((e) => [e.tick, e.text]),
    [
      [480, 'Hello'],
      [540, '+'],
    ],
  )
  assert.deepEqual(
    ons(midi, 'PART VOCALS')
      .filter((n) => n.noteNumber < 85)
      .map((n) => n.noteNumber),
    [60, 64],
  )
  assert.ok(events.some((e) => e.type === 'noteOff' && e.noteNumber === 60 && e.tick === 500))
})
