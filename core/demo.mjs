import { blank, normalize } from './song.mjs'
// Original synth exercise. Audio and gems share the same eighth-note sequence.
export function exercise() {
  const song = blank('Midnight Circuit')
  song.meta = {
    ...song.meta,
    artist: 'FeedForge',
    charter: 'FeedForge',
    genre: 'Synthwave',
    year: '2026',
    song_length: '48000',
  }
  const r = song.resolution
  song.sections = ['Intro', 'Verse', 'Chorus', 'Bridge', 'Chorus', 'Outro'].map((name, i) => ({
    name,
    tick: i * 16 * r,
  }))
  const rate = 22050,
    frames = 48 * rate
  const assets = new Map()
  for (const [index, name] of ['guitar', 'bass', 'drums'].entries()) {
    const bytes = Buffer.alloc(frames * 2 + 44)
    bytes.write('RIFF')
    bytes.writeUInt32LE(bytes.length - 8, 4)
    bytes.write('WAVEfmt ', 8)
    bytes.writeUInt32LE(16, 16)
    bytes.writeUInt16LE(1, 20)
    bytes.writeUInt16LE(1, 22)
    bytes.writeUInt32LE(rate, 24)
    bytes.writeUInt32LE(rate * 2, 28)
    bytes.writeUInt16LE(2, 32)
    bytes.writeUInt16LE(16, 34)
    bytes.write('data', 36)
    bytes.writeUInt32LE(frames * 2, 40)
    assets.set(name + '.wav', bytes)
    const key = ['Single', 'DoubleBass', 'Drums'][index],
      notes = song.notes['Expert' + key]
    let seed = 137
    for (let step = 0; step < 192; step++) {
      const root = [0, -3, 5, 2][Math.floor(step / 8) % 4],
        tick = (step * r) / 2
      const pattern = [0, 2, 3, -1, 4, 2, 1, 0, 2, -1, 3, 4, 2, 1, -1, 3]
      let lane = pattern[(step + Math.floor(step / 32) * 2) % 16]
      if (index === 1) lane = step % 2 ? -1 : [0, 2, 4, 1][Math.floor(step / 8) % 4]
      if (index === 2) lane = step % 2 ? 2 : step % 4 ? 1 : 0
      if (lane < 0) continue
      const hold = !index && pattern[(step + 1 + Math.floor(step / 32) * 2) % 16] === -1
      notes.push({ tick, lane, len: hold ? r * 0.875 : 0 })
      const freq = 110 * 2 ** ((root + (index === 1 ? -12 : 12 + [0, 3, 5, 7, 10][lane])) / 12)
      for (let i = 0; i < rate * (hold ? 0.49 : 0.248); i++) {
        const t = i / rate,
          a = 2 * Math.PI * freq * t
        seed = (seed * 16807) % 2147483647
        const noise = seed / 1073741824 - 1
        const wave =
          index === 2
            ? lane === 0
              ? Math.sin(2 * Math.PI * (55 * t + 2 * (1 - Math.exp(-46 * t)))) * Math.exp(-14 * t)
              : noise * Math.exp(-(lane === 1 ? 24 : 72) * t) * (lane === 1 ? 0.62 : 0.29)
            : (0.65 * Math.sin(a) + 0.23 * Math.sin(2 * a) + 0.12 * Math.sin(3 * a)) *
              Math.exp(-(hold ? 3 : 8) * t) *
              Math.min(1, t * 300)
        const frame = Math.floor((step * rate) / 4) + i
        if (frame < frames)
          bytes.writeInt16LE(Math.round(wave * (index === 0 ? 8500 : 12500)), 44 + frame * 2)
      }
    }
    for (const [d, stride] of [
      ['Hard', 2],
      ['Medium', 4],
      ['Easy', 8],
    ])
      song.notes[d + key] = notes.filter((n, i) => i % stride === 0)
  }
  return { song: normalize(song), assets }
}
