// Stage Tour compiled charts. Format references: StageLoader/src/core/compile.cpp
// and stagetour-rb3con/src/midi_compiler.hpp. STSG only contains art, chart and lip sync.
import { blank, clock, difficulties, endTick, normalize, sorted, validate } from './song.mjs'
import { chords, fretBit, noteTime, resolveFrets } from './frets.mjs'
import { trackTechniques } from './techniques.mjs'

const CHART_VERSION = 26110701,
  SONG_VERSION = 26071401
const PARTS = ['Single', 'DoubleBass', 'Drums']
const midiName = {
  Single: 'PART GUITAR',
  DoubleBass: 'PART BASS',
  DoubleRhythm: 'PART RHYTHM',
  Drums: 'PART DRUMS',
  Vocals: 'PART VOCALS',
}
const empty = Buffer.alloc(0)
function check(ok, reason = 'Invalid or truncated Stage Tour chart.') {
  if (!ok) throw Error(reason)
}
class Reader {
  pos = 0
  constructor(data) {
    this.data = data
  }
  take(size) {
    check(Number.isSafeInteger(size) && size >= 0 && size <= this.data.length - this.pos)
    this.pos += size
    return this.data.subarray(this.pos - size, this.pos)
  }
  byte() {
    return this.take(1)[0]
  }
  int() {
    return this.take(4).readUInt32LE()
  }
  long() {
    const n = Number(this.take(8).readBigUInt64LE())
    check(Number.isSafeInteger(n))
    return n
  }
  tag(name) {
    check(this.take(4).toString('latin1') === name, 'Expected Stage Tour ' + name + ' data.')
  }
  variable() {
    let value = 0
    for (let i = 0; i < 5; i++) {
      const b = this.byte()
      value += (b & 127) * 2 ** (i * 7)
      if (b < 128) {
        check(value <= 0x7fffffff)
        return value
      }
    }
    throw Error('Invalid Stage Tour variable integer.')
  }
  string() {
    return this.take(this.variable()).toString('utf8')
  }
  count(max = 250000) {
    const n = this.int()
    check(n <= max && n <= this.data.length - this.pos)
    return n
  }
  // Every list has its own delta clock. Pair lists advance to the end of each interval.
  list(read, max) {
    const count = this.count(max)
    let position = 0
    for (let i = 0; i < count; i++) {
      position += this.variable()
      position += read(position) ?? 0
    }
  }
  done() {
    check(this.pos === this.data.length, 'Unexpected data in Stage Tour track.')
  }
}
class Writer {
  bytes = []
  byte(n) {
    check(Number.isInteger(n) && n >= 0 && n <= 255)
    this.bytes.push(n)
  }
  int(n) {
    check(Number.isSafeInteger(n) && n >= 0 && n <= 0x7fffffff)
    this.bytes.push(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24)
  }
  variable(n) {
    check(Number.isInteger(n) && n >= 0 && n <= 0x7fffffff, 'Event delta exceeds the native chart range.')
    while (n >= 128) {
      this.byte((n & 127) | 128)
      n >>>= 7
    }
    this.byte(n)
  }
  string(text) {
    const bytes = Buffer.from(text)
    this.variable(bytes.length)
    for (const b of bytes) this.byte(b)
  }
  list(events, emit) {
    this.int(events.length)
    let last = 0
    for (const e of events) {
      this.variable(e.time - last)
      emit(e)
      last = e.end ?? e.time
    }
  }
  finish() {
    return Buffer.from(this.bytes)
  }
}
function unpack(bytes) {
  if (bytes.toString('latin1', 0, 4) !== 'STSG') return { chart: bytes }
  const r = new Reader(bytes)
  r.tag('STSG')
  check(r.int() === SONG_VERSION, 'Unsupported STSG version.')
  const sections = [],
    absent = []
  for (let i = 0; i < 3; i++) {
    const rawStart = r.take(8).readBigInt64LE()
    const length = r.long()
    // The stock tutorial and calibration containers use -1 for absent sections.
    if (length === 0 && (rawStart === -1n || rawStart === 0n)) {
      absent[i] = rawStart === -1n ? -1 : 0
      continue
    }
    const start = Number(rawStart)
    check(start >= 0 && Number.isSafeInteger(start))
    if (length) {
      check(start >= 56 && length <= bytes.length - start)
      check(
        !sections.some((s) => s && s.start < start + length && start < s.end),
        'Overlapping STSG sections.',
      )
      sections[i] = { start, end: start + length }
    }
  }
  const [cover, chart, lip] = sections.map((s) => s && bytes.subarray(s.start, s.end))
  check(chart, 'STSG has no compiled chart.')
  return { cover, chart, lip: lip ?? empty, absent }
}
function pack(chart, cover = empty, lip, absent = []) {
  if (!lip) {
    // One silent viseme keeps the song valid for readers expecting a lip-sync frame.
    lip = Buffer.alloc(15)
    lip.write('STlp')
    lip.writeUInt32LE(SONG_VERSION, 4)
    lip.writeUInt32LE(1, 8)
    lip[13] = 255
  }
  const head = Buffer.alloc(56)
  head.write('STSG')
  head.writeUInt32LE(SONG_VERSION, 4)
  let position = head.length
  const parts = [cover ?? empty, chart, lip]
  parts.forEach((part, i) => {
    if (!part.length) {
      if (absent[i] === -1) head.writeBigInt64LE(-1n, 8 + 16 * i)
      return
    }
    head.writeBigUInt64LE(BigInt(position), 8 + 16 * i)
    head.writeBigUInt64LE(BigInt(part.length), 16 + 16 * i)
    position += part.length
  })
  return Buffer.concat([head, ...parts])
}
function readPart(bytes, part, toTick, song, extra) {
  const drums = part === 'Drums',
    r = new Reader(bytes)
  const phrases = []
  for (let i = 0; i < (drums ? 8 : 4); i++) {
    r.list((time) => {
      const duration = r.variable(),
        start = toTick(time),
        length = toTick(time + duration) - start
      if (i === 0) phrases.push(start + ' = S 2 ' + length)
      if (i === 1) phrases.push(start + ' = E solo', start + length + ' = E soloend')
      if (i === 4) phrases.push(start + ' = S 64 ' + length)
      return duration
    })
  }
  // Animation, hand and active instrument cues use time/value lists.
  for (let i = 0; i < (drums ? 3 : 2); i++)
    r.list(() => {
      r.take(drums && i === 0 ? 5 : 1) // The first drum cue includes a little-endian float after its tag.
    })
  const prefix = bytes.subarray(0, r.pos)
  const byTime = new Map()
  for (const difficulty of difficulties) {
    const key = difficulty + part
    const lines = difficulty === 'Expert' ? phrases : []
    const notes = song.notes[key]
    r.list((time) => {
      const tick = toTick(time),
        encoded = r.byte()
      if (drums) {
        const dynamics = r.byte()
        check(encoded !== 0)
        for (let i = 0; i < 8; i++)
          if (encoded & (1 << i)) {
            const lane = i > 4 ? i - 3 : i
            const note = { tick, lane, len: 0, timeUs: time, cymbal: i > 4, dynamics }
            notes.push(note)
            if (i > 4) lines.push(tick + ' = N ' + (64 + lane) + ' 0')
            if (lane > 0) {
              if (dynamics & (1 << (lane - 1))) lines.push(tick + ' = N ' + (33 + lane) + ' 0')
              if (dynamics & (1 << (lane + 3))) lines.push(tick + ' = N ' + (39 + lane) + ' 0')
            }
            if (difficulty === 'Expert') byTime.set(time, note)
          }
      } else {
        const duration = r.variable(),
          style = encoded >> 6
        check(encoded & 63)
        for (let i = 0; i < 6; i++)
          if (encoded & (1 << i))
            notes.push({
              tick,
              lane: i ? i - 1 : 7,
              len: toTick(time + duration) - tick,
              style,
              timeUs: time,
              durationUs: duration,
            })
      }
      check(notes.length <= 250000)
    })
    if (!drums) {
      const groups = chords(notes, (n) => n.timeUs)
      for (const { tick, style, natural } of resolveFrets(song, groups)) {
        if (style === 2) lines.push(tick + ' = N 6 0')
        else if (natural !== (style === 1)) lines.push(tick + ' = N 5 0')
      }
    }
    extra.set(key, lines)
  }
  if (drums)
    r.list((time) => {
      const flags = r.byte(),
        note = byTime.get(time)
      if (note) {
        note.flags = flags
        if (flags & 1) extra.get('ExpertDrums').push(note.tick + ' = N 32 0')
        if (flags & 4) extra.get('ExpertDrums').push(note.tick + ' = N 109 0')
      }
    })
  r.done()
  return prefix
}
export function readNative(bytes, metadata = {}) {
  const { cover, chart, lip, absent } = unpack(Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes))
  const r = new Reader(chart)
  r.tag('STct')
  check(r.int() === CHART_VERSION, 'Unsupported STct version.')
  const song = blank()
  song.meta = { ...song.meta, ...metadata }
  song.resolution = r.int()
  const endUs = r.long()
  if (!song.meta.song_length) song.meta.song_length = String(Math.round(endUs / 1000))
  const blocks = Array.from({ length: 10 }, () => {
    r.tag('STtk')
    return r.take(r.int())
  })
  r.done()
  const sync = new Reader(blocks[0])
  sync.list((tick) => {
    song.tempos.push({ tick, bpm: 60e6 / sync.int() })
  }, 50000)
  sync.list((tick) => {
    song.signatures.push({ tick, num: sync.byte(), den: 2 ** sync.byte() })
  }, 50000)
  sync.done()
  normalize(song)
  const map = clock({ ...song, meta: { delay: 0 } })
  const toTick = (us) => Math.round(map.tick(us / 1e6))
  if (blocks[2].length) {
    const labels = new Reader(blocks[2])
    labels.list((time) => {
      song.sections.push({ tick: toTick(time), name: labels.string(), timeUs: time })
    })
    labels.done()
  }
  const extra = new Map(),
    prefixes = {},
    warnings = []
  PARTS.forEach((part, i) => {
    if (blocks[4 + i].length) prefixes[part] = readPart(blocks[4 + i], part, toTick, song, extra)
  })
  let voice
  if (blocks[7].length) {
    try {
      voice = readVoice(blocks[7], toTick)
      song.vocals = voice.notes.length
    } catch {
      warnings.push('Unrecognized vocal metadata was retained without decoding.')
    }
  }
  if (blocks[7].length || blocks[8].length || blocks[9].length)
    warnings.push('Vocal and arcade tracks are retained in native files but are not editable.')
  return { song: normalize(song), cover, extra, native: { blocks, prefixes, lip, endUs, absent, voice }, warnings }
}
// Vocal splines use bit 7 for an attack. A new pitch without a new
// syllable continues the previous lyric, including slides within a word.
function readVoice(bytes, toTick) {
  const r = new Reader(bytes)
  function intervals(tagged = false) {
    const out = []
    r.list((time) => {
      const length = r.variable()
      if (tagged) r.byte()
      out.push({ tick: toTick(time), end: toTick(time + length) })
      return length
    })
    return out
  }
  const phrases = intervals(true), alternate = intervals(true)
  intervals()
  r.list(() => {})
  intervals()
  const power = intervals()
  check(r.int() === 0, 'Unsupported vocal events.')
  const words = new Map(), points = [], notes = []
  r.list((time) => { words.set(time, r.string()) })
  r.list((time) => { points.push({ time, value: r.byte() }) })
  for (const [i, { time, value }] of points.entries()) {
    if (!(value & 128)) continue
    const tick = toTick(time), pitch = value & 127
    const end = points[i + 1] ? toTick(points[i + 1].time) : tick + 1
    const text = words.get(time) ?? (notes.length ? '+' : '')
    notes.push({ tick, end, pitch, text })
  }
  return { notes, phrases: phrases.length ? phrases : alternate, power }
}
function timing(song) {
  const sync = new Writer()
  sync.list(
    song.tempos.map((t) => ({ ...t, time: t.tick })),
    (t) => sync.int(Math.round(60e6 / t.bpm)),
  )
  sync.list(
    song.signatures.map((s) => ({ ...s, time: s.tick })),
    (s) => {
      sync.byte(s.num)
      sync.byte(Math.log2(s.den))
    },
  )
  return sync.finish()
}
function beats(song, us, lastTick) {
  const entries = [],
    w = new Writer()
  song.signatures.forEach(({ tick, num, den }, i) => {
    const until = Math.min(lastTick + 1, song.signatures[i + 1]?.tick ?? Infinity)
    const step = (4 * song.resolution) / den
    for (let k = 0; tick + step * k < until; k++) {
      check(entries.length < 250000, 'Song exceeds the native beat limit.')
      entries.push({ time: us(tick + k * step), type: k % num ? 1 : 0 })
    }
  })
  w.list(entries, (b) => w.byte(b.type))
  return w.finish()
}
function markers(source, part, warnings) {
  const midi = source?.channels?.find((c) => c.name === midiName[part])
  const active = new Map(),
    ranges = new Map()
  const switches = new Map()
  let unsupported = false
  for (const e of midi?.events ?? []) {
    if (e.type === 'sysEx' && part !== 'Vocals') {
      const [p, s, x, y, level, type, on] = e.data
      if (p !== 80 || s !== 83 || x || y || ![1, 4].includes(type) || on === undefined || part === 'Drums') {
        unsupported = true
        continue
      }
      for (let i = 0; i < 4; i++)
        if (level === i || level === 255) {
          const id = i * 10 + type
          if (!switches.has(id)) switches.set(id, [])
          const changes = switches.get(id)
          if (!on && !changes.at(-1)?.on) unsupported = true
          changes.push({ tick: e.tick, on: Boolean(on) })
        }
    }
    if (e.type === 'noteOn') active.set(e.noteNumber, e)
    if (e.type === 'noteOff' && active.has(e.noteNumber)) {
      const start = active.get(e.noteNumber)
      if (!ranges.has(e.noteNumber)) ranges.set(e.noteNumber, [])
      ranges.get(e.noteNumber).push({ tick: start.tick, len: e.tick - start.tick, velocity: start.velocity })
      active.delete(e.noteNumber)
    }
  }
  if (unsupported)
    warnings.push('Unrecognized or unpaired MIDI SysEx modifiers were skipped on ' + part + '.')
  const flags = new Set(),
    spans = { power: [], solo: [], fill: [] },
    kicks = []
  for (const diff of difficulties) {
    let start
    const lists = { power: [], solo: [], fill: [] }
    for (const line of source?.extra?.get(diff + part) ?? []) {
      const match = line.match(/^(\d+)\s*=\s*([NSE])\s+(\w+)(?:\s+(\d+))?/)
      if (!match) continue
      const [, tick, kind, val, length] = match
      if (kind === 'N') flags.add(diff + '-' + tick + '-' + val)
      if (kind === 'N' && val === '32' && diff === 'Expert') kicks.push(+tick)
      if (kind === 'E' && val === 'solo') start = +tick
      if (kind === 'E' && val === 'soloend' && start !== undefined)
        lists.solo.push({ tick: start, len: +tick - start })
      if (kind === 'S' && (val === '2' || val === '64'))
        lists[val === '2' ? 'power' : 'fill'].push({ tick: +tick, len: +length })
    }
    for (const k of Object.keys(lists)) if (lists[k].length) spans[k] = lists[k]
  }
  if (midi) {
    spans.power = ranges.get(Number(source.song.meta.multiplier_note) || 116) ?? []
    spans.solo = ranges.get(103) ?? []
    spans.fill = ranges.get(120) ?? []
  }
  return {
    spans,
    ranges,
    kicks: [...kicks, ...(ranges.get(95) ?? []).map((n) => n.tick)],
    frets: (level) => ({
      hopo: ranges.get(65 + 12 * level),
      strum: ranges.get(66 + 12 * level),
      tap: ranges.get(104),
      open: switches.get(level * 10 + 1),
      tapSwitch: switches.get(level * 10 + 4),
    }),
    chart: (diff, tick, n) => flags.has(diff + '-' + tick + '-' + n),
    midi: (tick, n) => ranges.get(n)?.find((s) => tick >= s.tick && tick < s.tick + Math.max(s.len, 1)),
    pro: [110, 111, 112].some((n) => ranges.has(n)),
  }
}
function writeVocals(source, us, warnings) {
  const tr = source?.channels?.find((c) => c.name === 'PART VOCALS')
  if (!tr) return empty
  const { ranges } = markers(source, 'Vocals')
  const words = new Map()
  for (const e of tr.events) {
    if (!['lyrics', 'text'].includes(e.type) || !e.text || e.text.startsWith('[')) continue
    const bytes = Buffer.from(e.text, 'latin1')
    const utf = bytes.toString('utf8')
    words.set(e.tick, utf.includes('\ufffd') ? e.text : utf)
  }
  const singles = (n) => (ranges.get(n) ?? []).map((v) => ({ time: us(v.tick) }))
  const intervals = (...numbers) => {
    const out = []
    for (const n of sorted(numbers.flatMap((k) => ranges.get(k) ?? []))) {
      const time = us(n.tick),
        end = us(n.tick + n.len)
      if (out.length && out.at(-1).end > time) out.at(-1).end = Math.max(end, out.at(-1).end)
      else out.push({ time, end })
    }
    return out
  }
  const notes = []
  for (const [pitch, entries] of ranges)
    if (pitch >= 36 && pitch <= 84) for (const note of entries) notes.push({ ...note, pitch })
  if (!notes.length) return empty
  const lyrics = [],
    points = []
  const melody = [...new Map(sorted(notes).map((n) => [n.tick, n])).values()]
  const inferred = []
  for (const [index, { tick, len, pitch }] of melody.entries()) {
    const word = (words.get(tick) ?? '').trim(),
      syllable = word.replace(/[+#^*$]+$/, '').replaceAll('_', ' '),
      value = /[#^*]/.test(word) ? 0 : pitch
    const time = us(tick),
      end = us(Math.min(tick + Math.max(1, len), melody[index + 1]?.tick ?? Infinity))
    if (!inferred.length || time - inferred.at(-1).end > 650000) inferred.push({ time, end })
    else inferred.at(-1).end = end
    if (!syllable && word.includes('+')) {
      if (points.length) points.pop()
    } else lyrics.push({ time, text: syllable || ' ' })
    points.push({ time, value: value | 128 }, { time: end, value })
  }
  const w = new Writer(),
    power = intervals(116),
    phrases = intervals(105, 106)
  if (!phrases.length) phrases.push(...inferred)
  const duration = (e) => w.variable(e.end - e.time)
  for (let i = 0; i < 2; i++)
    w.list(phrases, (p) => {
      duration(p)
      w.byte(power.some((s) => s.time < p.end && s.end > p.time) ? 1 : 0)
    })
  w.list(intervals(0), duration)
  w.list(singles(1), () => {})
  w.int(0)
  w.list(power, duration)
  w.int(0)
  w.list(lyrics, (e) => w.string(e.text))
  w.list(points, (e) => w.byte(e.value))
  for (const key of [96, 97]) w.list(singles(key), () => {})
  w.int(0)
  return w.finish()
}
function prefix(part, m, us, song) {
  const w = new Writer(),
    drums = part === 'Drums'
  const tables = [m.spans.power, m.spans.solo]
  if (drums) tables.push([], [], m.spans.fill, [])
  tables.push([], [])
  for (const spans of tables) {
    const events = []
    for (const s of sorted(spans)) {
      const time = us(s.tick),
        end = us(s.tick + s.len)
      if (end <= time) continue
      if (events.length && events.at(-1).end > time) events.at(-1).end = Math.max(end, events.at(-1).end)
      else events.push({ time, end })
    }
    w.list(events, (e) => w.variable(e.end - e.time))
  }
  if (drums) {
    const notes =
      [...difficulties]
        .reverse()
        .map((d) => song.notes[d + 'Drums'])
        .find((ns) => ns.length) ?? []
    const cues = []
    for (const hit of chords(notes, (n) => us(n.tick))) {
      const last = cues.at(-1),
        lanes = hit.notes.map((n) => n.lane)
      if (last && hit.time - last.time < 160000) continue
      if (last && hit.time - last.time > 1200000) cues.push({ time: last.time + 600000, type: 200 })
      cues.push({
        time: hit.time,
        type: lanes.includes(4) ? 102 : lanes.includes(3) ? 103 : lanes.includes(1) ? 3 : 0,
      })
    }
    if (cues.length) cues.push({ time: cues.at(-1).time + 400000, type: 200 })
    w.list(cues, (e) => {
      w.byte(e.type)
      for (const b of [0, 0, 128, 63]) w.byte(b)
    })
    w.int(0)
    w.int(0)
  } else {
    w.int(0)
    w.int(1)
    w.variable(0)
    w.byte(part === 'Single' ? 1 : part === 'DoubleBass' ? 2 : 3)
  }
  return w.finish()
}
// Send only the fret modifiers to the editor, keeping raw MIDI events in the main process.
export function midiFrets(source) {
  const result = {}
  for (const part of ['Single', 'DoubleBass', 'DoubleRhythm']) {
    const m = markers(source, part, [])
    for (const [level, diff] of difficulties.entries()) result[diff + part] = m.frets(level)
  }
  return result
}
function writePart(song, part, source, us, timeOf, durationOf, originalPrefix, warnings) {
  const w = new Writer(),
    drums = part === 'Drums',
    flags = [],
    m = markers(source, part, warnings)
  const cutoff = Number(
    song.meta.sustain_cutoff_threshold ?? (song.format === 'mid' ? song.resolution / 3 : 0),
  )
  const five =
    drums &&
    (/^(true|1)$/i.test(song.meta.five_lane_drums) ||
      difficulties.some((d) => song.notes[d + part].some((n) => n.lane === 5)))
  if (five) warnings.push('Five-lane drums were mapped to four lanes with cymbals.')
  for (const [level, diff] of difficulties.entries()) {
    let chartNotes = song.notes[diff + part]
    if (drums && level === 3 && !source?.native)
      chartNotes = chartNotes.concat(m.kicks.map((tick) => ({ tick, lane: 0, len: 0, flags: 1 })))
    const groups = chords(chartNotes, timeOf)
    const has = (tick, value) => m.chart(diff, tick, value)
    const base = 60 + 12 * level
    if (drums) {
      w.list(groups, ({ time, tick, notes }) => {
        let mask = 0,
          dynamics = 0,
          flag = 0
        for (const n of notes) {
          let lane = n.lane
          if (five && lane === 5) lane = notes.some((v) => v.lane === 4) ? 3 : 4
          const pro = song.format === 'mid' && (m.pro || /^(true|1)$/i.test(song.meta.pro_drums))
          const cym =
            lane >= 2 &&
            (five
              ? n.lane === 2 || n.lane === 4
              : n.cymbal || has(tick, 64 + lane) || (pro && !m.midi(tick, 108 + lane)))
          mask |= 1 << (cym ? lane + 3 : lane)
          dynamics |= n.dynamics ?? 0
          if (lane) {
            const velocity = m.midi(tick, base + n.lane)?.velocity
            if (velocity === 127 || has(tick, 33 + n.lane)) dynamics |= 1 << (lane - 1)
            if (velocity === 1 || has(tick, 39 + n.lane)) dynamics |= 1 << (lane + 3)
          }
          flag |= n.flags ?? 0
        }
        if (has(tick, 109) || m.midi(tick, 109)) flag |= 4
        if (has(tick, 32) || m.midi(tick, 95)) {
          flag |= 1
          mask |= 1
        }
        if (flag && level === 3) flags.push({ time, flag })
        w.byte(mask)
        w.byte(dynamics)
      })
      continue
    }
    const entries = []
    const techniques = source?.native ? [] : trackTechniques(source?.extra, diff + part)
    for (const { time, tick, notes, style, open } of resolveFrets(song, groups, techniques, m.frets(level))) {
      const lengths = new Map()
      for (const n of notes) {
        const bit = fretBit(n.lane, open)
        const len = n.len > cutoff ? us(tick + n.len) - us(tick) : 0
        const duration = durationOf(n, len)
        lengths.set(duration, (lengths.get(duration) ?? 0) | bit)
      }
      for (const [duration, lanes] of lengths) entries.push({ time, duration, byte: lanes | (style << 6) })
    }
    w.list(entries, (e) => {
      w.byte(e.byte)
      w.variable(e.duration)
    })
  }
  if (drums) w.list(flags, (e) => w.byte(e.flag))
  return Buffer.concat([originalPrefix ?? prefix(part, m, us, song), w.finish()])
}
function padTrack(song, part, lanes, source, us) {
  const w = new Writer(),
    marks = markers(source, part)
  for (const spans of [marks.spans.power, marks.spans.solo]) {
    const ranges = []
    for (const span of sorted(spans)) {
      const time = us(span.tick),
        end = us(span.tick + span.len)
      if (end <= time) continue
      if (ranges.length && time <= ranges.at(-1).end) ranges.at(-1).end = Math.max(end, ranges.at(-1).end)
      else ranges.push({ time, end })
    }
    w.list(ranges, (p) => w.variable(p.end - p.time))
  }
  for (const d of difficulties) {
    const events = chords(song.notes[d + part], (n) => us(n.tick))
    w.list(events, ({ tick, notes }) => {
      let mask = 0,
        duration = Infinity
      for (const n of notes) {
        const lane =
          n.lane === 7 ? 0 : Math.min(lanes - 1, Math.round((Math.min(4, n.lane) * (lanes - 1)) / 4))
        mask |= 1 << lane
        duration = Math.min(duration, us(tick + n.len) - us(tick))
      }
      w.byte(mask)
      w.variable(duration < 50000 ? 0 : duration)
    })
  }
  return w.finish()
}
function vocalMouthShapes(source, us) {
  const voice = source?.channels?.find((c) => c.name === 'PART VOCALS')
  if (!voice) return
  const lyrics = voice.events.filter(
    (e) => (e.type === 'lyrics' || e.type === 'text') && e.text && !/^[+[\]]/.test(e.text),
  )
  if (!lyrics.length) return
  const shapes = []
  for (const [i, e] of lyrics.entries()) {
    const time = us(e.tick),
      next = lyrics[i + 1] ? us(lyrics[i + 1].tick) : Infinity
    const word = e.text.toLowerCase(),
      vowel = word.match(/[aeiouy]/)?.[0] ?? ''
    const mouth = { a: 0, e: 1, i: 5, o: 3, u: 4, y: 5 }[vowel] ?? 13
    if (next <= time) continue
    shapes.push({ time, value: mouth, weight: 245 })
    if (next - time > 240000) shapes.push({ time: time + 220000, value: 255, weight: 0 })
  }
  const w = new Writer()
  w.list(shapes, (e) => {
    w.byte(e.value)
    w.byte(e.weight)
  })
  const header = Buffer.alloc(8)
  header.write('STlp')
  header.writeInt32LE(SONG_VERSION, 4)
  return Buffer.concat([header, w.finish()])
}
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export function writeNative(song, cover, source, game = false) {
  validate(song)
  check(!Number(song.meta.delay), 'Normalize the chart delay before native export.')
  const warnings = []
  const prev = source?.native,
    original = source?.song
  const keepTime = prev && original.resolution === song.resolution && equal(original.tempos, song.tempos)
  const map = clock(song),
    us = (tick) => Math.round(map.seconds(tick) * 1e6)
  const timeOf = noteTime(map, keepTime)
  const durationOf = (n, len) =>
    keepTime &&
    Number.isSafeInteger(n.durationUs) &&
    Math.round(map.tick((n.timeUs + n.durationUs) / 1e6)) === n.tick + n.len
      ? n.durationUs
      : len
  const blocks = prev ? [...prev.blocks] : Array(10).fill(empty)
  const lastTick = Math.max(
    endTick(song),
    source?.channels?.reduce((t, c) => Math.max(t, c.events.at(-1)?.tick ?? 0), 0) ?? 0,
  )
  const length = Number(song.meta.song_length) || 0
  const duration = Math.max(
    us(lastTick),
    prev?.endUs ?? 0,
    Math.round(length * 1000),
    us(song.sections.at(-1)?.tick ?? 0),
  )
  check(Number.isSafeInteger(duration) && duration <= 24 * 3600e6, 'Native chart exceeds 24 hours.')
  if (!keepTime || !equal(original.signatures, song.signatures) || duration !== prev.endUs) {
    blocks[0] = timing(song)
    blocks[1] = beats(song, us, Math.max(lastTick, Math.round(map.tick(duration / 1e6))))
  }
  if (!keepTime || !equal(original.sections, song.sections)) {
    const events = new Writer()
    events.list(
      sorted(song.sections).map((s) => ({ ...s, time: timeOf(s) })),
      (s) => events.string(s.name),
    )
    blocks[2] = song.sections.length ? events.finish() : empty
  }
  const has = (p) => difficulties.some((d) => song.notes[d + p].length)
  if (has('DoubleRhythm') && has('DoubleBass'))
    warnings.push('The native groove track uses bass. The secondary rhythm track was omitted.')
  for (const [i, slot] of PARTS.entries()) {
    const part = slot === 'DoubleBass' && !has(slot) && has('DoubleRhythm') ? 'DoubleRhythm' : slot
    if (
      keepTime &&
      part === slot &&
      difficulties.every((d) => equal(original.notes[d + part], song.notes[d + part]))
    )
      continue
    blocks[i + 4] = has(part)
      ? writePart(
          song,
          part,
          source,
          us,
          timeOf,
          durationOf,
          keepTime ? prev.prefixes[part] : undefined,
          warnings,
        )
      : empty
  }
  if (prev && !keepTime)
    warnings.push(
      'Venue, vocals and arcade events retain absolute time after tempo edits. Review their alignment.',
    )
  if (!prev && song.vocals) {
    blocks[7] = writeVocals(source, us, warnings)
    if (!blocks[7].length) warnings.push('MIDI vocals and lyrics are not included in this native export.')
  }
  if (game) {
    const part = ['Single', 'DoubleBass', 'DoubleRhythm', 'Drums'].find(has)
    if (part)
      for (const [index, lanes] of [
        [8, 4],
        [9, 5],
      ])
        if (!blocks[index]?.length) blocks[index] = padTrack(song, part, lanes, source, us)
  }
  const header = Buffer.alloc(20)
  header.write('STct')
  header.writeInt32LE(CHART_VERSION, 4)
  header.writeInt32LE(song.resolution, 8)
  header.writeBigInt64LE(BigInt(duration), 12)
  const fields = [header]
  for (const block of blocks) {
    const tag = Buffer.alloc(8)
    tag.write('STtk')
    tag.writeInt32LE(block.length, 4)
    fields.push(tag, block)
  }
  const chart = Buffer.concat(fields)
  return {
    chart,
    dat: pack(
      chart,
      cover === undefined ? source?.cover : cover,
      prev?.lip ?? (game ? vocalMouthShapes(source, us) : undefined),
      prev?.absent,
    ),
    warnings,
  }
}
