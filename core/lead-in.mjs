// Shift the exported timeline once. Never change editable projects.
import midi from 'midi-file'
import { readChart, writeChart } from './chart.mjs'

export function leadIn(song) {
  const delay = Number(song.meta.delay)
  const resolution = song.resolution
  const ticks = Math.max(1, Math.round((delay * resolution * song.tempos[0].bpm) / 60000))
  const micros = Math.round((delay * 1000 * resolution) / ticks)
  if (micros < 10000 || micros > 0xffffff)
    throw Error('This delay cannot be represented at this chart resolution.')
  return { ticks, micros }
}
export function shiftChart(text, song) {
  const { ticks, micros } = leadIn(song)
  // Include passthrough sections, solo markers, special notes and phrases.
  const shifted = text.replace(/^(\s*)(\d+)(\s*=)/gm, (_, space, n, eq) => space + (Number(n) + ticks) + eq)
  const { song: out, extra, stream } = readChart(shifted)
  out.tempos[0].bpm = Math.round(60e9 / micros) / 1000
  out.signatures[0] = { ...song.signatures[0], tick: 0 }
  out.meta.delay = '0'
  return writeChart(out, extra, stream)
}
export function shiftMidi(bytes, song) {
  const { ticks, micros } = leadIn(song)
  const data = midi.parseMidi(bytes)
  for (const [i, events] of data.tracks.entries()) {
    let pos = 0
    while (
      pos < events.length &&
      events[pos].deltaTime === 0 &&
      ['trackName', 'copyrightNotice', 'sequenceNumber', 'instrumentName'].includes(events[pos].type)
    )
      pos++
    if (pos < events.length) events[pos].deltaTime += ticks
    if (i === 0) {
      const { num, den } = song.signatures[0]
      // Restore the original first tempo even when the input uses an implicit 120 BPM.
      const intro = [
        {
          type: 'timeSignature',
          deltaTime: 0,
          numerator: num,
          denominator: den,
          metronome: 24,
          thirtyseconds: 8,
        },
        { type: 'setTempo', deltaTime: 0, microsecondsPerBeat: micros },
        { type: 'setTempo', deltaTime: ticks, microsecondsPerBeat: Math.round(60e6 / song.tempos[0].bpm) },
      ]
      if (pos < events.length) events[pos].deltaTime -= ticks
      while (events[pos]?.type === 'setTempo' && events[pos].deltaTime === 0) events.splice(pos, 1)
      events.splice(pos, 0, ...intro)
    }
  }
  return Buffer.from(midi.writeMidi(data, { running: false }))
}
