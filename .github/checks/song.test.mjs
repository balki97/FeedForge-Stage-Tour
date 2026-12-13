import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, clock, bars, snap, changeNote, exportErrors } from '../../core/song.mjs'
import { readChart, writeChart, ini, readIni } from '../../core/chart.mjs'
import { readMidi, writeMidi } from '../../core/midi.mjs'
import { fixture } from './fixtures.mjs'
const chart =
  '[Song]\n{\nName = "Song A"\nResolution = 480\nOffset = 0.123\n}\n[SyncTrack]\n{\n0 = TS 3 3\n0 = B 120000\n480 = B 60000\n}\n[ExpertSingle]\n{\n0 = N 3 126\n0 = N 6 0\n0 = S 2 240\n480 = N 7 0\n}\n[ExpertDrums]\n{\n0 = N 1 0\n0 = N 34 0\n}\n[Unknown]\n{\n11 = ABC 14\n}'
test('Tempo map, negative delay, meter and inverse conversion across changes', () => {
  const { song: s } = readChart(chart, { delay: '-125' })
  const map = clock(s)
  assert.equal(map.seconds(960), 1.375)
  for (const n of [0, 1, 480, 901, 1920]) assert.ok(Math.abs(map.tick(map.seconds(n)) - n) < 1e-7)
  assert.deepEqual(
    bars(s, 0, 960).map((x) => x.start),
    [0, 720],
  )
  assert.equal(snap(s, 317, 12), 320)
})
test('Chart edit retains modifiers, phrases and unknown tracks', () => {
  const { song, extra } = readChart(chart)
  assert.equal(song.meta.delay, '123')
  assert.equal(song.notes.ExpertSingle.length, 2)
  song.notes.EasyDoubleRhythm.push({ tick: 0, len: 0, lane: 1 })
  const result = writeChart(song, extra, 'song.wav')
  for (const line of ['N 6 0', 'S 2 240', 'N 34 0', '11 = ABC 14', 'MusicStream = "song.wav"'])
    assert.ok(result.includes(line))
  assert.deepEqual(readChart(result).song, song)
})
test('Malformed chart data fails before editing', () => {
  for (const text of [
    'bad data',
    chart.replace('480', '0'),
    chart.replace('120000', '0'),
    chart.replace('TS 3 3', 'TS 3 17'),
    chart.replace('3 126', '3 -7'),
  ])
    assert.throws(() => readChart(text))
})
test('Chords respect open notes and same-lane sustains', () => {
  const n = { lane: 0, tick: 0, len: 200 }
  let notes = changeNote([n], { lane: 1, tick: 0, len: 0 })
  assert.equal(notes.length, 2)
  notes = changeNote(notes, { lane: 0, tick: 100, len: 0 })
  assert.equal(notes[0].len, 100)
  notes = changeNote(notes, { lane: 7, tick: 0, len: 0 })
  assert.equal(notes.length, 2)
  assert.equal(notes[0].lane, 7)
})
test('INI preserves non-ASCII and equals and ignores other sections', () => {
  const meta = readIni('[Song]\nArtist = أطلس\nname = x=y\n[other]\nname = bad')
  assert.deepEqual(meta, { artist: 'أطلس', name: 'x=y' })
  assert.deepEqual(readIni(ini(meta)), meta)
  assert.equal(readIni(ini({ name: 'x\ndelay = 12' })).delay, undefined)
})
test('MIDI survives unchanged, edits preserve vocal, SysEx, star power and velocity', () => {
  const src = fixture()
  assert.deepEqual(writeMidi(src.song, src), src.bytes)
  const song = structuredClone(src.song)
  song.tempos[0].bpm = 100
  song.sections.push({ tick: 480, name: 'Chorus' })
  song.notes.ExpertSingle.push({ tick: 480, lane: 7, len: 240 })
  song.notes.MediumDrums.push({ tick: 240, lane: 0, len: 1 })
  const after = readMidi(writeMidi(song, src))
  for (const k of ['notes', 'tempos', 'sections', 'vocals']) assert.deepEqual(after.song[k], song[k])
  const events = after.channels.flatMap((c) => c.events)
  assert.ok(events.some((e) => e.type === 'sysEx'))
  assert.ok(events.some((e) => e.noteNumber === 116 && e.velocity === 120))
  assert.ok(events.some((e) => e.type === 'lyrics' && e.text === 'Hello'))
})
test('Export validates playable charts and accepts split recordings for conversion', () => {
  const song = blank()
  assert.equal(exportErrors(song, []).length, 3)
  song.meta.artist = 'Example'
  song.notes.ExpertDrums.push({ tick: 0, lane: 0, len: 0 })
  assert.deepEqual(exportErrors(song, ['drums_1.flac', 'drums_2.flac']), [])
  assert.deepEqual(exportErrors(song, ['song.wav']), [])
})

import { bundle } from '../../desktop/library.mjs'
import { paddedWav } from '../../ui/wav.js'
test('Positive delay becomes a single accurate lead-in for Stage Tour only', () => {
  for (const src of [fixture(), readChart(chart)]) {
    const s = src.song
    for (const ms of [37, 125, 512, 1890]) {
      s.meta.delay = String(ms)
      s.meta.artist = 'Example'
      const assets = new Map([['song.wav', Buffer.from('test')]])
      for (const draft of [false, true]) {
        const files = bundle(s, src, assets, draft)
        const ini = readIni(files.get('song.ini').toString())
        const out = (
          s.format === 'mid'
            ? readMidi(files.get('notes.mid'), ini)
            : readChart(files.get('notes.chart').toString(), ini)
        ).song
        assert.equal(ini.delay, draft ? String(ms) : '0')
        for (const [i, note] of s.notes.ExpertSingle.entries()) {
          const diff = clock(out).seconds(out.notes.ExpertSingle[i].tick) - clock(s).seconds(note.tick)
          assert.ok(Math.abs(diff) < 0.0001)
        }
      }
    }
  }
})
test('Negative delay prepends silence without moving notes or changing project audio', () => {
  const s = readChart(chart, { artist: 'Test', delay: '-10', song_length: '1000' }).song
  const audio = paddedWav({ sampleRate: 1000, numberOfChannels: 1, length: 1, getChannelData: () => [1] }, 10)
  assert.equal(audio.length, 66)
  assert.equal(audio[63], 0)
  assert.equal(audio[65], 127)
  const files = bundle(s, null, new Map([['song.mp3', Buffer.from('x')]]), false, { 'song.mp3': audio })
  assert.equal(files.get('song.wav').length, 66)
  assert.equal(readIni(files.get('song.ini').toString()).song_length, '1010')
  assert.equal(readChart(files.get('notes.chart').toString()).song.meta.delay, '0')
})
