import midi from 'midi-file'
import { midiParts } from './midi.mjs'
import { difficulties, sorted } from './song.mjs'
import { chords, resolveFrets } from './frets.mjs'

const text = (value) => Buffer.from(value, 'utf8').toString('latin1')

// MIDI note numbers are shared across difficulties for phrases and tom
// markers. Emit each interval once and close it before a repeated attack.
function track(name) {
  const events = [{ type: 'trackName', tick: 0, text: name }]
  const notes = new Map()
  function note(tick, end, pitch, velocity = 100) {
    if (!notes.has(pitch)) notes.set(pitch, new Map())
    const lanes = notes.get(pitch)
    const prior = lanes.get(tick)
    if (!prior || prior.end < end) lanes.set(tick, { tick, end, velocity })
  }
  function finish() {
    for (const [noteNumber, lane] of notes) {
      const series = sorted([...lane.values()])
      for (const [i, { tick, end, velocity }] of series.entries()) {
        const stop = Math.min(Math.max(tick + 1, end), series[i + 1]?.tick ?? Infinity)
        events.push(
          { type: 'noteOn', tick, channel: 0, noteNumber, velocity },
          { type: 'noteOff', tick: stop, channel: 0, noteNumber, velocity: 0 },
        )
      }
    }
    let previous = 0
    const output = sorted(events).map(({ tick, ...e }) => {
      const deltaTime = tick - previous
      previous = tick
      return { ...e, deltaTime }
    })
    output.push({ type: 'endOfTrack', deltaTime: 0 })
    return output
  }
  return { events, note, finish }
}

function instrument(song, source, part, name) {
  if (!difficulties.some((d) => song.notes[d + part].length)) return
  const { events, note, finish } = track(name)
  const drums = part === 'Drums'
  if (drums) events.push({ type: 'text', tick: 0, text: '[ENABLE_CHART_DYNAMICS]' })
  else if (difficulties.some((d) => song.notes[d + part].some((n) => n.lane === 7)))
    events.push({ type: 'text', tick: 0, text: '[ENHANCED_OPENS]' })

  let solo
  for (const line of source.extra.get('Expert' + part) ?? []) {
    const [start, , kind, value, length] = line.split(' ')
    const tick = Number(start)
    if (kind === 'S' && value === '2') note(tick, tick + Number(length), 116)
    if (kind === 'S' && value === '64') note(tick, tick + Number(length), 120)
    if (kind === 'E' && value === 'solo') solo = tick
    if (kind === 'E' && value === 'soloend' && solo !== undefined) note(solo, tick, 103)
  }
  for (const [level, diff] of difficulties.entries()) {
    const base = 60 + level * 12
    const gems = song.notes[diff + part]
    if (drums) {
      const double = new Set(gems.filter((n) => n.flags & 1).map((n) => n.tick))
      for (const { tick, lane, cymbal, dynamics, flags } of gems) {
        const accent = lane && dynamics & (1 << (lane - 1))
        const ghost = lane && dynamics & (1 << (lane + 3))
        note(
          tick,
          tick + 1,
          lane === 0 && double.has(tick) ? 95 : base + lane,
          accent ? 127 : ghost ? 1 : 100,
        )
        if (lane >= 2 && !cymbal) note(tick, tick + 1, 108 + lane)
        if (flags & 4) note(tick, tick + 1, 109)
      }
      continue
    }
    for (const { tick, style, notes } of resolveFrets(
      song,
      chords(gems, (n) => n.tick),
    )) {
      for (const n of notes) note(tick, tick + n.len, base + (n.lane === 7 ? -1 : n.lane))
      if (style === 2) {
        // Phase Shift taps are scoped to one difficulty, unlike MIDI note 104.
        for (const on of [1, 0])
          events.push({ type: 'sysEx', tick: tick + 1 - on, data: [80, 83, 0, 0, level, 4, on, 247] })
      } else note(tick, tick + 1, base + (style === 1 ? 5 : 6))
    }
  }
  return finish()
}

function vocals({ notes, power, phrases }) {
  const { note, events, finish } = track('PART VOCALS')
  for (const p of phrases) note(p.tick, p.end, 105)
  for (const p of power) note(p.tick, p.end, 116)
  // In stock charts a transition attack holds the old pitch until the
  // empty syllable at the target pitch. In MIDI the gap is the slide.
  for (const [i, { tick, end, pitch, text: syllable }] of notes.entries()) {
    if (syllable === '+' && notes[i + 1]?.text === '') continue
    const pitched = pitch >= 36 && pitch <= 84
    const lyric = syllable === '' && notes[i - 1]?.text === '+' ? '+' : syllable.trim() || ' '
    events.push({ type: 'lyrics', tick, text: text(pitched || /[#^+]$/.test(lyric) ? lyric : lyric + '#') })
    note(tick, end, pitched ? pitch : 60)
  }
  return finish()
}

export function stageMidi(song, source) {
  const sync = track('TEMPO')
  for (const { tick, num, den } of song.signatures)
    sync.events.push({
      type: 'timeSignature',
      tick,
      numerator: num,
      denominator: den,
      metronome: 24,
      thirtyseconds: 8,
    })
  for (const { tick, bpm } of song.tempos) {
    const microsecondsPerBeat = Math.round(60e6 / bpm)
    if (microsecondsPerBeat > 0xffffff) throw Error('Tempo is too slow for MIDI.')
    sync.events.push({ type: 'setTempo', tick, microsecondsPerBeat })
  }
  const tracks = [sync.finish()]
  const events = track('EVENTS')
  for (const { tick, name } of song.sections)
    events.events.push({ type: 'text', tick, text: text('[section ' + name + ']') })
  tracks.push(events.finish())
  for (const [part, name] of Object.entries(midiParts)) {
    const channel = instrument(song, source, part, name)
    if (channel) tracks.push(channel)
  }
  const voice = source.native.voice
  if (voice?.notes.length) tracks.push(vocals(voice))
  return Buffer.from(midi.writeMidi({ header: { format: 1, ticksPerBeat: song.resolution }, tracks }))
}
