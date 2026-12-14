import midi from 'midi-file'
import { blank, difficulties, normalize, tracks, sorted } from './song.mjs'
export const midiParts = {
  Single: 'PART GUITAR',
  DoubleBass: 'PART BASS',
  DoubleRhythm: 'PART RHYTHM',
  Drums: 'PART DRUMS',
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const section = /^\[?(?:section |prc_)(.+?)\]?$/i
export function readMidi(bytes, metadata = {}) {
  let data
  try {
    data = midi.parseMidi(bytes)
  } catch {
    throw Error('Invalid MIDI file.')
  }
  const song = blank()
  song.format = 'mid'
  song.resolution = data.header.ticksPerBeat
  if (!song.resolution || data.header.format === 2) throw Error('Use a synchronous, beat-based MIDI file.')
  song.meta = { ...song.meta, ...metadata }
  const channels = data.tracks.map((events) => {
    const name = events
      .find((e) => e.type === 'trackName')
      ?.text.trim()
      .toUpperCase()
    const part = Object.keys(midiParts).find((k) => midiParts[k] === name)
    const opens = events.some((e) => e.type === 'text' && /^\[?ENHANCED_OPENS\]?$/i.test(e.text))
    let tick = 0
    const pending = new Map()
    for (const e of events) {
      tick += e.deltaTime
      e.tick = tick
      if (e.type === 'setTempo') song.tempos.push({ tick, bpm: 60e6 / e.microsecondsPerBeat })
      if (e.type === 'timeSignature') song.signatures.push({ tick, num: e.numerator, den: e.denominator })
      const label = name === 'EVENTS' && e.type === 'text' && e.text.match(section)
      if (label) {
        e.marker = true
        song.sections.push({ tick, name: Buffer.from(label[1], 'latin1').toString('utf8') })
      }
      if (e.type === 'noteOn' && name === 'PART VOCALS' && e.noteNumber >= 36 && e.noteNumber <= 84)
        song.vocals++
      if (!part || !['noteOn', 'noteOff'].includes(e.type)) continue
      const id = e.channel * 128 + e.noteNumber
      if (e.type === 'noteOn') {
        pending.set(id, e)
        continue
      }
      const on = pending.get(id)
      if (!on) continue
      pending.delete(id)
      for (let i = 0; i < 4; i++) {
        const lane = e.noteNumber - 60 - i * 12
        if (lane === -1 ? opens && part !== 'Drums' : lane >= 0 && lane <= (part === 'Drums' ? 5 : 4)) {
          const key = difficulties[i] + part
          const note = { tick: on.tick, lane: lane === -1 ? 7 : lane, len: tick - on.tick }
          on.gem = e.gem = { key, note }
          song.notes[key].push(note)
        }
      }
    }
    return { name, events, part, opens }
  })
  return { song: normalize(song), channels, bytes, header: data.header }
}
// Retain untouched MIDI events, including lyric bytes, velocities, marker tracks and SysEx.
// An unchanged score goes out byte for byte, even when song.ini changed.
export function writeMidi(song, source) {
  const original = source.song
  const changes = ['tempos', 'signatures', 'sections'].filter((k) => !same(song[k], original[k]))
  const edited = tracks.filter((key) => !same(song.notes[key], original.notes[key]))
  if (!changes.length && !edited.length) return source.bytes
  const channels = source.channels.map((c) => ({
    ...c,
    events: c.events.filter((e) => {
      if (
        (e.type === 'setTempo' && changes.includes('tempos')) ||
        (e.type === 'timeSignature' && changes.includes('signatures')) ||
        (e.marker && changes.includes('sections'))
      )
        return false
      return true
    }),
  }))
  function channel(name) {
    let c = channels.find((x) => x.name === name)
    if (!c) {
      c = { name, events: [{ type: 'trackName', tick: 0, text: name }] }
      channels.push(c)
    }
    return c
  }
  const conductor = channels[0].events
  if (changes.includes('tempos'))
    for (const { tick, bpm } of song.tempos) {
      const microsecondsPerBeat = Math.round(60e6 / bpm)
      if (microsecondsPerBeat > 0xffffff) throw Error('MIDI tempo is below its encodable range.')
      conductor.push({ tick, type: 'setTempo', microsecondsPerBeat })
    }
  if (changes.includes('signatures'))
    for (const { tick, num, den } of song.signatures)
      conductor.push({
        tick,
        type: 'timeSignature',
        numerator: num,
        denominator: den,
        metronome: 24,
        thirtyseconds: 8,
      })
  if (changes.includes('sections'))
    for (const { tick, name } of song.sections)
      channel('EVENTS').events.push({
        tick,
        type: 'text',
        text: Buffer.from('[section ' + name + ']').toString('latin1'),
      })
  for (const key of edited) {
    const difficulty = difficulties.findIndex((d) => key.startsWith(d)),
      part = key.slice(difficulties[difficulty].length)
    const c = channel(midiParts[part])
    const identity = (n) => [n.tick, n.lane, n.len].join('/')
    const existing = new Set(original.notes[key].map(identity))
    const keep = new Set(song.notes[key].map(identity))
    for (const tr of channels)
      if (tr.name === c.name)
        tr.events = tr.events.filter((e) => e.gem?.key !== key || keep.has(identity(e.gem.note)))
    for (const n of song.notes[key]) {
      if (existing.has(identity(n))) continue
      if (n.lane === 7 && !c.opens) {
        c.events.unshift({ tick: 0, type: 'text', text: '[ENHANCED_OPENS]' })
        c.opens = true
      }
      const noteNumber = 60 + 12 * difficulty + (n.lane === 7 ? -1 : n.lane)
      c.events.push(
        { tick: n.tick, type: 'noteOn', noteNumber, channel: 0, velocity: 100 },
        { tick: n.tick + Math.max(1, n.len), type: 'noteOff', noteNumber, channel: 0, velocity: 0 },
      )
    }
  }
  const result = channels.map(({ events }) => {
    const ordered = sorted(events.filter((e) => e.type !== 'endOfTrack'))
    let tick = 0
    const stream = ordered.map((e) => {
      const deltaTime = e.tick - tick
      tick = e.tick
      return { ...e, deltaTime }
    })
    stream.push({
      type: 'endOfTrack',
      deltaTime: Math.max(0, (events.find((e) => e.type === 'endOfTrack')?.tick ?? 0) - tick),
    })
    return stream
  })
  return Buffer.from(
    midi.writeMidi(
      { header: { ...source.header, format: result.length > 1 ? 1 : source.header.format }, tracks: result },
      { running: false },
    ),
  )
}
