import { clock, sorted } from './song.mjs'

export const fretNames = ['Strum', 'HOPO', 'Tap']

export function noteTime(map, keepTime) {
  return (n) =>
    keepTime && Number.isSafeInteger(n.timeUs) && Math.round(map.tick(n.timeUs / 1e6)) === n.tick
      ? n.timeUs
      : Math.round(map.seconds(n.tick) * 1e6)
}

export function chords(notes, timeOf) {
  const groups = []
  for (const n of sorted(notes)) {
    const time = timeOf(n)
    if (groups.at(-1)?.time !== time) groups.push({ time, tick: n.tick, notes: [] })
    groups.at(-1).notes.push(n)
  }
  return groups.sort((a, b) => a.time - b.time)
}

export function fretBit(lane, open) {
  return lane === 7 || (lane === 0 && open) ? 1 : 2 << lane
}

const active = (ranges, tick) => ranges?.some((s) => tick >= s.tick && tick < s.tick + Math.max(s.len, 1))
const enabled = (switches, tick) => switches?.findLast((e) => e.tick <= tick)?.on

// Resolve once per attack, including every lane and sustain length in a chord.
// A .chart N 5 marker inverts the timing rule. MIDI overrides are absolute.
export function resolveFrets(song, groups, techniques = [], midi = {}) {
  const threshold =
    Number(song.meta.hopo_frequency) ||
    (song.meta.eighthnote_hopo === '1'
      ? song.resolution / 2
      : song.resolution * (song.format === 'mid' ? 170 / 480 : 65 / 192))
  const flips = new Set()
  const taps = new Set()
  for (const { tick, value } of techniques) {
    if (value === 5) flips.add(tick)
    if (value === 6) taps.add(tick)
  }
  let previous
  return groups.map((group) => {
    const { tick, notes } = group
    const open = enabled(midi.open, tick)
    const mask = notes.reduce((bits, n) => bits | fretBit(n.lane, open), 0)
    const natural =
      !!previous && !(mask & (mask - 1)) && !(previous.mask & mask) && tick - previous.tick <= threshold
    let hopo = natural !== flips.has(tick)
    if (active(midi.hopo, tick)) hopo = true
    if (active(midi.strum, tick)) hopo = false
    const tap = taps.has(tick) || active(midi.tap, tick) || enabled(midi.tapSwitch, tick)
    const style = notes[0].style ?? (tap ? 2 : previous && hopo ? 1 : 0)
    previous = { tick, mask }
    return { ...group, style, open, natural }
  })
}

// Resolve the entire track before clipping the viewport. The preceding attack
// can be offscreen and removing it can change the next note's technique.
export function previewFrets(song, key) {
  const map = clock({ ...song, meta: { delay: 0 } })
  const keepTime = song.nativeTempos && JSON.stringify(song.tempos) === JSON.stringify(song.nativeTempos)
  const groups = chords(song.notes[key], noteTime(map, keepTime))
  const styles = new Map()
  for (const group of resolveFrets(song, groups, song.techniques?.[key], song.midiFrets?.[key])) {
    for (const n of group.notes) styles.set(n, group)
  }
  return styles
}
