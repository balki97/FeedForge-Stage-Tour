import { tracks, sorted, difficulties, parts } from './song.mjs'

export function copyLevel(song, part, from, to) {
  if (!Object.hasOwn(parts, part) || !difficulties.includes(from) || !difficulties.includes(to)) return song
  const a = from + part,
    b = to + part
  if (!song.notes[a].length || song.notes[b].length) return song
  const next = { ...song, notes: { ...song.notes, [b]: structuredClone(song.notes[a]) } }
  if (song.techniques) {
    const existing = song.techniques[b]
    const markers = song.techniques[a].filter((e) => e.value !== 2 || !existing.some((m) => m.value === 2))
    next.techniques = { ...song.techniques, [b]: sorted([...existing, ...structuredClone(markers)]) }
  }
  return next
}

// Only these .chart events are edited here. Leave unrelated events, including
// unrecognized modifiers, on their original track for lossless pass-through.
function marker(key, line) {
  const m = line.match(/^(\d+)\s*=\s*(N|S)\s+(\d+)\s+(\d+)$/)
  if (!m) return
  const [, tick, kind, value, len] = m
  const power = kind === 'S' && value === '2'
  const drums = key.endsWith('Drums')
  if (power || (kind === 'N' && (drums ? [66, 67, 68] : [5, 6]).includes(+value)))
    return { tick: +tick, value: power ? 2 : +value, len: +len }
}
export function trackTechniques(extra, key) {
  return (extra?.get(key) ?? []).map((line) => marker(key, line)).filter(Boolean)
}
export function getTechniques(extra) {
  return Object.fromEntries(tracks.map((key) => [key, trackTechniques(extra, key)]))
}
export function withTechniques(song, source) {
  if (!song.techniques || song.format !== 'chart' || source?.native) return source
  const extra = new Map(source?.extra)
  for (const k of tracks) {
    const lines = (extra.get(k) ?? []).filter((line) => !marker(k, line))
    for (const e of song.techniques[k]) {
      lines.push(e.tick + ' = ' + (e.value === 2 ? 'S' : 'N') + ' ' + e.value + ' ' + e.len)
    }
    if (lines.length) extra.set(k, lines)
    else extra.delete(k)
  }
  return { ...source, extra }
}
export function editNotes(song, key, notes) {
  const next = { ...song, notes: { ...song.notes, [key]: notes } }
  if (!song.techniques) return next
  const occupied = new Set(notes.map((n) => n.tick + '-' + (key.endsWith('Drums') ? 64 + n.lane : 0)))
  next.techniques = {
    ...song.techniques,
    [key]: song.techniques[key].filter(
      (e) => e.value === 2 || occupied.has(e.tick + '-' + (e.value >= 66 ? e.value : 0)),
    ),
  }
  return next
}
export function toggleTechnique(song, key, n, value) {
  if (!song.techniques) return song
  const drums = key.endsWith('Drums')
  if (drums && (n.lane < 2 || n.lane > 4)) return song
  const code = drums ? 64 + n.lane : value
  const old = song.techniques[key]
  const matches = (e) => e.tick === n.tick && e.value !== 2 && (!drums || e.value === code)
  const next = old.filter((e) => !matches(e))
  if (!old.some((e) => matches(e) && e.value === code)) next.push({ tick: n.tick, len: 0, value: code })
  return { ...song, techniques: { ...song.techniques, [key]: sorted(next) } }
}
export function togglePower(song, key, a, b) {
  if (!song.techniques || a < 0 || b <= a) return song
  const old = song.techniques[key]
  const next = old.filter((e) => e.value !== 2 || e.tick >= b || e.tick + e.len <= a)
  if (!old.some((e) => e.value === 2 && e.tick === a && e.len === b - a))
    next.push({ tick: a, value: 2, len: b - a })
  return { ...song, techniques: { ...song.techniques, [key]: sorted(next) } }
}
