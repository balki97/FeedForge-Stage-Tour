export const difficulties = ['Easy', 'Medium', 'Hard', 'Expert']
export const parts = { Single: 'Lead guitar', DoubleBass: 'Bass', DoubleRhythm: 'Rhythm', Drums: 'Drums' }
export const tracks = difficulties.flatMap((d) => Object.keys(parts).map((p) => d + p))
export const sorted = (list) => list.slice().sort((a, b) => a.tick - b.tick)
export const at = (list, tick) => list.findLast((x) => x.tick <= tick) ?? list[0]
export function blank(name = 'Untitled song') {
  return {
    format: 'chart',
    resolution: 192,
    meta: { name, artist: '', charter: '', delay: '0' },
    tempos: [{ tick: 0, bpm: 120 }],
    signatures: [{ tick: 0, num: 4, den: 4 }],
    sections: [],
    notes: Object.fromEntries(tracks.map((t) => [t, []])),
    vocals: 0,
  }
}
export function normalize(song) {
  const distinct = (list) => sorted([...new Map(list.map((x) => [x.tick, x])).values()])
  song.tempos = distinct([...blank().tempos, ...song.tempos])
  song.signatures = distinct([...blank().signatures, ...song.signatures])
  song.sections = sorted(song.sections)
  for (const key of tracks) song.notes[key] = sorted(song.notes[key])
  validate(song)
  return song
}
export function validate(s) {
  const integer = (n, min = 0, max = 0xfffffff) => Number.isInteger(n) && n >= min && n <= max
  if (!integer(s.resolution, 1, 32767)) throw Error('Unsupported ticks per quarter note.')
  if (!integer(Number(s.meta.delay), -86400000, 86400000)) throw Error('Delay must be in whole milliseconds.')
  for (const list of [s.tempos, s.signatures]) {
    if (list[0]?.tick !== 0 || list.some((e, i) => !integer(e.tick) || (i && e.tick <= list[i - 1].tick)))
      throw Error('Invalid timing map.')
  }
  for (const t of s.tempos)
    if (!Number.isFinite(t.bpm) || t.bpm < 1 || t.bpm > 6000) throw Error('Invalid tempo.')
  for (const t of s.signatures)
    if (!integer(t.num, 1, 255) || ![1, 2, 4, 8, 16, 32, 64].includes(t.den)) throw Error('Invalid meter.')
  for (const e of s.sections)
    if (!integer(e.tick) || !e.name.trim() || /[\r\n"]/u.test(e.name)) throw Error('Invalid section marker.')
  for (const key of tracks)
    for (const n of s.notes[key]) {
      if (
        !integer(n.tick) ||
        !integer(n.len) ||
        !integer(n.tick + n.len) ||
        !(integer(n.lane, 0, 4) || n.lane === (key.endsWith('Drums') ? 5 : 7))
      )
        throw Error('Invalid note on ' + key)
    }
}
// The chart clock converts each tempo to integer microseconds per quarter, including .chart BPM.
export function clock(song) {
  const offset = Number(song.meta.delay) / 1000
  const segments = []
  for (const t of song.tempos) {
    const prev = segments.at(-1)
    const seconds = prev ? prev.seconds + (t.tick - prev.tick) * prev.step : offset
    segments.push({ ...t, seconds, step: Math.round(60e6 / t.bpm) / 1e6 / song.resolution })
  }
  return {
    seconds(tick) {
      const p = at(segments, tick)
      return p.seconds + (tick - p.tick) * p.step
    },
    tick(seconds) {
      const p = segments.findLast((x) => x.seconds <= seconds) ?? segments[0]
      return p.tick + (seconds - p.seconds) / p.step
    },
  }
}
export function bars(song, from, to) {
  const result = []
  let index = 1
  song.signatures.forEach(({ tick, num, den }, i) => {
    const stop = song.signatures[i + 1]?.tick ?? Infinity,
      beat = (song.resolution * 4) / den,
      span = beat * num
    for (let j = Math.max(0, Math.floor((from - tick) / span)); tick + j * span < Math.min(stop, to); j++) {
      const start = tick + j * span
      result.push({ start, end: Math.min(stop, start + span), beat, index: index + j })
    }
    index += Math.ceil((stop - tick) / span)
  })
  return result
}
export function snap(song, tick, div) {
  const t = Math.max(0, tick)
  if (!div) return Math.round(t)
  const origin = at(song.signatures, t).tick,
    step = (4 * song.resolution) / div
  return Math.round(origin + Math.round((t - origin) / step) * step)
}
export function changeNote(notes, n, remove = false) {
  // An open strum cannot share a chord with a fretted gem.
  const next = notes.filter(
    (x) => x.tick !== n.tick || (x.lane !== n.lane && (remove || (x.lane !== 7 && n.lane !== 7))),
  )
  if (!remove) {
    for (let i = 0; i < next.length; i++) {
      const x = next[i]
      if (x.lane !== n.lane) continue
      if (x.tick < n.tick && x.tick + x.len > n.tick) next[i] = { ...x, len: n.tick - x.tick }
      if (x.tick > n.tick && n.tick + n.len > x.tick) n = { ...n, len: x.tick - n.tick }
    }
    next.push(n)
  }
  return sorted(next)
}
export const endTick = (s) =>
  Object.values(s.notes)
    .flat()
    .reduce((end, n) => Math.max(end, n.tick + n.len), 0)
export function exportErrors(song, audio) {
  const errors = []
  if (!song.meta.name.trim() || !song.meta.artist.trim()) errors.push('Enter the song title and artist.')
  if (!audio.length) errors.push('Add a mix or instrument stems.')
  if (!song.vocals && !Object.values(song.notes).some((notes) => notes.length))
    errors.push('Place at least one playable note.')
  return errors
}
