import { blank, tracks, normalize } from './song.mjs'
export function readIni(text = '') {
  let active = true
  const pairs = []
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) {
      active = /^\s*\[song\]/i.test(line)
      continue
    }
    const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)$/)
    if (active && m) pairs.push([m[1].toLowerCase(), m[2].trim().replace(/^"(.*)"$/, '$1')])
  }
  return Object.fromEntries(pairs)
}
export const clean = (value) =>
  String(value)
    .replace(/[\r\n\0]/g, ' ')
    .trim()
export function ini(meta) {
  return (
    '[song]\r\n' +
    Object.entries(meta)
      .filter(([k, v]) => /^[\w.-]+$/.test(k) && clean(v))
      .map(([k, v]) => k + ' = ' + clean(v) + '\r\n')
      .join('')
  )
}
const tags = ['Name', 'Artist', 'Album', 'Genre', 'Charter', 'Year']
const canonical = ['Song', 'SyncTrack', 'Events', ...tracks]
export function readChart(text, metadata = {}) {
  const song = blank(),
    extra = new Map()
  let key
  const header = {}
  for (let line of text.split(/\r?\n/)) {
    line = line.trim()
    if (!line || line === '{' || line === '}') continue
    const label = line.match(/^\[([^\]]+)\]$/)
    if (label) {
      key = canonical.find((k) => k.toLowerCase() === label[1].toLowerCase()) ?? label[1]
      if (!extra.has(key)) extra.set(key, [])
      continue
    }
    if (!key) continue
    const field = line.match(/^(\w+)\s*=\s*(.*)$/)
    if (key === 'Song' && field) {
      const k = field[1].toLowerCase()
      header[k] = field[2].trim().replace(/^"(.*)"$/, '$1')
      if (['resolution', 'offset', 'musicstream', ...tags.map((t) => t.toLowerCase())].includes(k)) continue
    }
    const event = line.match(/^(\d+)\s*=\s*(\S+)\s+(.*)$/)
    if (event) {
      const tick = Number(event[1]),
        kind = event[2],
        value = event[3],
        [a, b] = value.split(/\s+/).map(Number)
      if (key === 'SyncTrack') {
        if (kind === 'B') {
          song.tempos.push({ tick, bpm: a / 1000 })
          continue
        }
        if (kind === 'TS') {
          song.signatures.push({ tick, num: a, den: 2 ** (b ?? 2) })
          continue
        }
      }
      if (key === 'Events' && kind === 'E') {
        const marker = value.match(/^"?section\s+([^"]+)"?$/i)
        if (marker) {
          song.sections.push({ tick, name: marker[1] })
          continue
        }
      }
      if (tracks.includes(key) && kind === 'N') {
        if (!Number.isInteger(a) || !Number.isInteger(b)) throw Error('Malformed note at tick ' + tick)
        if (a <= 4 || a === (key.endsWith('Drums') ? 5 : 7)) {
          song.notes[key].push({ tick, lane: a, len: b })
          continue
        }
      }
    }
    extra.get(key).push(line)
  }
  if (!extra.has('SyncTrack') && !tracks.some((t) => extra.has(t))) throw Error('No chart sections found.')
  song.resolution = Number(header.resolution ?? 192)
  for (const tag of tags) {
    const k = tag.toLowerCase()
    if (header[k]) song.meta[k] = header[k].replace(/^,\s*/, '')
  }
  song.meta.delay = String(Math.round(Number(header.offset ?? 0) * 1000))
  song.meta = { ...song.meta, ...metadata }
  return { song: normalize(song), extra, stream: header.musicstream }
}
export function writeChart(song, extra = new Map(), mix) {
  const output = new Map(
    ['Song', 'SyncTrack', 'Events', ...extra.keys()].map((k) => [k, [...(extra.get(k) ?? [])]]),
  )
  const header = output.get('Song')
  for (const field of tags) {
    const value = song.meta[field.toLowerCase()]
    if (value) header.push(field + ' = "' + clean(value).replaceAll('"', "'") + '"')
  }
  header.push('Resolution = ' + song.resolution, 'Offset = ' + Number(song.meta.delay) / 1000)
  if (mix) header.push('MusicStream = "' + mix + '"')
  const sync = output.get('SyncTrack')
  for (const s of song.signatures)
    sync.push(s.tick + ' = TS ' + s.num + (s.den === 4 ? '' : ' ' + Math.log2(s.den)))
  for (const t of song.tempos) sync.push(t.tick + ' = B ' + Math.round(t.bpm * 1000))
  for (const s of song.sections) output.get('Events').push(s.tick + ' = E "section ' + s.name + '"')
  for (const key of tracks) {
    const lines = output.get(key) ?? []
    for (const n of song.notes[key]) lines.push(n.tick + ' = N ' + n.lane + ' ' + n.len)
    if (lines.length) output.set(key, lines)
  }
  let result = ''
  for (const [name, lines] of output) {
    if (name !== 'Song') lines.sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0))
    result += '[' + name + ']\r\n{\r\n' + lines.map((x) => '  ' + x + '\r\n').join('') + '}\r\n'
  }
  return result
}
