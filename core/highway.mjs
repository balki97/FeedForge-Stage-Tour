// Chart attacks retain the source clock. Difficulty changes the rhythm and fingering.
const levels = [
  { lanes: 5, chord: 1, beats: 1, seconds: 0.5 },
  { lanes: 5, chord: 1, beats: 0.5, seconds: 0.34 },
  { lanes: 5, chord: 2, beats: 0.33, seconds: 0.16 },
  { lanes: 5, chord: 3, beats: 0, seconds: 0 },
]

export function addTone(groups, tick, pitch, end, velocity = 90) {
  if (![tick, pitch, end].every(Number.isSafeInteger) || tick < 0 || pitch < 0 || pitch > 127)
    throw Error('Invalid attack in source arrangement.')
  if (!groups.has(tick)) groups.set(tick, new Map())
  const tones = groups.get(tick),
    old = tones.get(pitch)
  tones.set(pitch, {
    pitch,
    end: Math.max(tick + 1, end, old?.end ?? 0),
    velocity: Math.max(velocity, old?.velocity ?? 0),
  })
}

function selectAttacks(rows, ranked, previous, ppq, level) {
  if (!level.beats) return rows.map((_, i) => i)
  const blocked = new Uint8Array(rows.length),
    selected = []
  function take(i) {
    if (blocked[i]) return
    selected.push(i)
    blocked[i] = 1
    for (const direction of [-1, 1]) {
      for (let j = i + direction; j >= 0 && j < rows.length; j += direction) {
        if (
          Math.abs(rows[i].tick - rows[j].tick) >= level.beats * ppq &&
          Math.abs(rows[i].seconds - rows[j].seconds) >= level.seconds - 1e-9
        )
          break
        blocked[j] = 1
      }
    }
  }
  previous.forEach(take)
  ranked.forEach(take)
  return selected.sort((a, b) => a - b)
}

// Find a fingering for the whole phrase. A repeated pitch stays put and a
// melodic step prefers movement in the same direction, even in a narrow register.
function rootLanes(rows, lanes, chordLimit) {
  const pitches = [...new Set(rows.map((r) => r.tones[0].pitch))].sort((a, b) => a - b)
  const rank = new Map(pitches.map((p, i) => [p, pitches.length === 1 ? 0 : i / (pitches.length - 1)]))
  const span = Math.min(lanes - 1, pitches.length - 1, Math.ceil((pitches.at(-1) - pitches[0]) / 2))
  let costs
  const history = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i],
      pitch = row.tones[0].pitch,
      prev = rows[i - 1]
    const count = lanes - Math.min(chordLimit, row.tones.length) + 1
    const target = rank.get(pitch) * span
    const parents = [],
      next = []
    for (let lane = 0; lane < count; lane++) {
      let best = Infinity,
        parent = 0
      for (let last = 0; last < (costs?.length ?? 1); last++) {
        let change = 0
        if (prev && row.seconds - prev.seconds < 1.8) {
          const step = pitch - prev.tones[0].pitch,
            movement = lane - last
          if (!step) change = 4 * Math.abs(movement)
          else if (!movement) change = 2
          else if (Math.sign(step) !== Math.sign(movement)) change = 4
          change += 0.2 * Math.max(0, Math.abs(movement) - 1)
        }
        const cost = (costs?.[last] ?? 0) + change
        if (cost < best) {
          best = cost
          parent = last
        }
      }
      next.push(best + 0.65 * Math.abs(target - lane))
      parents.push(parent)
    }
    costs = next
    history.push(parents)
  }
  const result = []
  let best = costs.indexOf(Math.min(...costs))
  for (let i = rows.length - 1; i >= 0; i--) {
    result[i] = best
    best = history[i][best]
  }
  return result
}

export function highway(groups, ppq, secondsAt, drums = false) {
  const rows = [...groups]
    .sort(([a], [b]) => a - b)
    .map(([tick, tones]) => ({
      tick,
      seconds: secondsAt(tick),
      tones: [...tones.values()].sort((a, b) => a.pitch - b.pitch),
    }))
  if (!rows.length) return []
  const weights = rows.map((r, i) => {
    const prev = rows[i - 1],
      beat = r.tick / ppq,
      off = Math.abs(beat - Math.round(beat))
    return (
      (!prev || r.seconds - prev.seconds > 0.85 ? 8 : 0) +
      (off < 0.1 ? 3 : Math.abs(off - 0.5) < 0.1 ? 1 : 0) +
      (drums && r.tones.some((t) => t.pitch <= 1) ? 4 : 0) +
      (prev && r.tones[0].pitch !== prev.tones[0].pitch ? 0.9 : 0) +
      Math.min(3, r.tones.length) * 0.3 +
      Math.max(...r.tones.map((t) => t.velocity)) / 160
    )
  })
  const ranked = rows.map((_, i) => i).sort((a, b) => weights[b] - weights[a] || a - b)
  let kept = []
  const events = []
  for (const [d, level] of levels.entries()) {
    kept = selectAttacks(rows, ranked, kept, ppq, level)
    const selected = kept.map((i) => rows[i]),
      roots = drums ? [] : rootLanes(selected, level.lanes, level.chord)
    const tails = new Map()
    for (const [i, r] of selected.entries()) {
      const tones = drums
        ? r.tones
            .slice()
            .sort(
              (a, b) =>
                (a.pitch <= 1 ? 0 : 1) - (b.pitch <= 1 ? 0 : 1) ||
                b.velocity - a.velocity ||
                a.pitch - b.pitch,
            )
        : r.tones
      const limit = drums && !tones.some((t) => t.pitch === 0) ? Math.min(2, level.chord) : level.chord
      const count = Math.min(tones.length, limit)
      let previousLane = -1
      for (let n = 0; n < count; n++) {
        const tone = tones[drums ? n : Math.round((n * (tones.length - 1)) / Math.max(1, count - 1))]
        const lane = drums
          ? tone.pitch
          : roots[i] +
            (n === 0
              ? 0
              : Math.max(
                  previousLane - roots[i] + 1,
                  n,
                  Math.min(level.lanes - roots[i] - count + n, Math.round((tone.pitch - tones[0].pitch) / 5)),
                ))
        previousLane = lane
        const pitch = 60 + d * 12 + lane
        if (tails.has(pitch)) tails.get(pitch).end = Math.min(tails.get(pitch).end, r.tick)
        const note = {
          tick: r.tick,
          end: drums ? r.tick + 1 : d < 2 ? Math.min(tone.end, selected[i + 1]?.tick ?? Infinity) : tone.end,
          pitch,
        }
        events.push(note)
        tails.set(pitch, note)
      }
    }
  }
  return events
}
