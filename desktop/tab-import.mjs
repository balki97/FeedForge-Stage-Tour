import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import midi from 'midi-file'
import yauzl from 'yauzl'
import { parse as parseYaml } from 'yaml'
import { highway, addTone } from '../core/highway.mjs'
import { clock } from '../core/song.mjs'
import { readMidi } from '../core/midi.mjs'

const ppq = 960
const trackNames = { lead: 'PART GUITAR', rhythm: 'PART RHYTHM', bass: 'PART BASS', drums: 'PART DRUMS' }
const drumLanes = {
  kick: 0,
  snare: 1,
  snare_rim: 1,
  snare_side: 1,
  snare_xstick: 1,
  hh_closed: 2,
  hh_open: 2,
  hh_pedal: 2,
  tom_hi: 2,
  tom_floor: 4,
  crash_l: 4,
  crash_r: 4,
  tambourine: 2,
  clap: 1,
  hihat_closed: 2,
  hihat_open: 2,
  hihat_pedal: 2,
  tom_high: 2,
  tom_mid: 3,
  tom_low: 4,
  ride: 3,
  ride_bell: 3,
  crash: 4,
  crash_2: 4,
  china: 4,
  splash: 4,
  stack: 4,
  cowbell: 3,
  bell: 3,
  bongo_hi: 2,
  bongo_low: 3,
  conga_mute: 2,
  conga_open: 3,
  conga_low: 4,
  timbale_hi: 2,
  woodblock_hi: 2,
  castanets: 1,
}
const gmLanes = new Map(
  [
    [0, [35, 36]],
    [1, [37, 38, 39, 40, 85]],
    [2, [42, 44, 46, 48, 50, 54, 60, 62, 65, 76]],
    [3, [45, 47, 51, 53, 56, 59, 61, 63, 80]],
    [4, [41, 43, 49, 52, 55, 57, 64]],
  ].flatMap(([lane, keys]) => keys.map((k) => [k, lane])),
)
const tomKeys = new Set([41, 43, 45, 47, 48, 50, 60, 61, 62, 63, 64, 65, 76])
function addDrum(groups, tick, lane, velocity, tom) {
  if (lane === undefined) return
  addTone(groups, tick, lane, tick + 1, velocity)
  if (tom) groups.get(tick).get(lane).tom = true
}
const event = (tick, type, fields = {}) => ({ tick, type, ...fields })
function emitNotes(notes) {
  return notes.flatMap((n) => [
    event(n.tick, 'noteOn', { channel: 0, noteNumber: n.pitch, velocity: 100 }),
    event(Math.max(n.tick + 1, n.end), 'noteOff', { channel: 0, noteNumber: n.pitch, velocity: 0 }),
  ])
}
function finish(tracks, meta, assets, resolution) {
  if (!tracks.some(([name, events]) => name.startsWith('PART ') && events.some((e) => e.type === 'noteOn')))
    throw Error('The source has no playable instrument parts.')
  const chunks = tracks.map(([name, events]) => {
    const ordered = events.sort(
      (a, b) => a.tick - b.tick || Number(b.type === 'noteOff') - Number(a.type === 'noteOff'),
    )
    let last = 0
    return [
      { type: 'trackName', text: name, deltaTime: 0 },
      ...ordered.map((e) => {
        const deltaTime = e.tick - last
        last = e.tick
        return { ...e, deltaTime }
      }),
      { type: 'endOfTrack', deltaTime: 0 },
    ]
  })
  if (tracks.some(([name]) => name === 'PART DRUMS')) meta.pro_drums = 'true'
  const bytes = Buffer.from(
    midi.writeMidi({ header: { format: 1, ticksPerBeat: resolution }, tracks: chunks }),
  )
  return { source: readMidi(bytes, meta), assets }
}
function addInstrument(tracks, role, groups, resolution, secondsAt) {
  if (!groups.size) return
  const notes = highway(groups, resolution, secondsAt, role === 'drums')
  if (role === 'drums')
    for (const [tick, tones] of groups)
      for (const tone of tones.values()) {
        if (tone.tom && tone.pitch >= 2) notes.push({ tick, end: tick + 1, pitch: 108 + tone.pitch })
      }
  tracks.push([trackNames[role], emitNotes(notes)])
}
async function members(file) {
  const zip = await yauzl.openPromise(file),
    result = new Map()
  let total = 0
  try {
    if (zip.entryCount > 10000) throw Error('FeedPak has too many members.')
    for await (const e of zip.eachEntry()) {
      if (!/\.(yaml|json|ogg|mp3|wav|flac|opus|png|jpe?g)$/i.test(e.fileName)) continue
      total += e.uncompressedSize
      if (total > 512 * 1024 ** 2 || result.has(e.fileName))
        throw Error('FeedPak exceeds the import limit or has duplicate members.')
      const chunks = []
      for await (const chunk of await zip.openReadStreamPromise(e)) chunks.push(chunk)
      result.set(e.fileName, Buffer.concat(chunks))
    }
  } finally {
    zip.close()
  }
  return result
}
function feedPitches(a, role, tick) {
  const groups = new Map(),
    tuning = a.tuning ?? [0, 0, 0, 0, 0, 0]
  const opens =
    role === 'bass'
      ? [28, 33, 38, 43, 48, 53]
      : tuning.length === 7
        ? [35, 40, 45, 50, 55, 59, 64]
        : [40, 45, 50, 55, 59, 64]
  function add(t, n) {
    if (n.ig || n.f < 0 || !Number.isInteger(n.s) || opens[n.s] === undefined) return
    addTone(groups, tick(t), opens[n.s] + (tuning[n.s] ?? 0) + n.f, tick(t + Math.max(0, n.sus ?? 0)))
  }
  for (const n of a.notes ?? []) add(n.t, n)
  for (const c of a.chords ?? []) {
    const notes = c.notes?.length
      ? c.notes
      : (a.templates?.[c.id]?.frets ?? []).map((f, s) => ({ s, f, sus: c.sus }))
    for (const n of notes) add(c.t, n)
  }
  return groups
}
function lowerIndex(values, x) {
  let lo = 0,
    hi = values.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (values[mid] <= x) lo = mid + 1
    else hi = mid
  }
  return Math.max(0, Math.min(values.length - 2, lo - 1))
}
async function feedpak(file, { lead, drumTab } = {}) {
  const files = await members(file)
  const get = (name) => {
    if (!files.has(name)) throw Error('Missing FeedPak member: ' + name)
    return files.get(name)
  }
  const json = (name) => JSON.parse(get(name))
  const m = parseYaml(get('manifest.yaml').toString()),
    timeline = json(m.song_timeline)
  const beats = timeline.beats,
    times = beats.map((b) => b.time)
  if (times.length < 2 || times.some((x, i) => !Number.isFinite(x) || x < 0 || (i && x <= times[i - 1])))
    throw Error('Invalid FeedPak beat map.')
  const firstTick = Math.round((times[0] * ppq) / (times[1] - times[0]))
  const tick = (s) => {
    const i = lowerIndex(times, s)
    return Math.max(0, firstTick + Math.round((i + (s - times[i]) / (times[i + 1] - times[i])) * ppq))
  }
  const seconds = (t) => {
    const beat = (t - firstTick) / ppq,
      i = Math.max(0, Math.min(times.length - 2, Math.floor(beat)))
    return times[i] + (beat - i) * (times[i + 1] - times[i])
  }
  const tempo = [],
    pulse = [],
    measures = new Map()
  beats.forEach((b) => measures.set(b.measure, (measures.get(b.measure) ?? 0) + 1))
  let micros, meter
  for (const [i, b] of beats.entries()) {
    const t = firstTick + i * ppq,
      down = i === 0 || b.measure !== beats[i - 1].measure
    if (b.time <= m.duration) pulse.push({ tick: t, end: t + 1, pitch: down ? 12 : 13 })
    const num = measures.get(b.measure)
    if (down && b.measure !== beats.at(-1).measure && num !== meter && num >= 1 && num <= 32) {
      tempo.push(
        event(t, 'timeSignature', { numerator: num, denominator: 4, metronome: 24, thirtyseconds: 8 }),
      )
      meter = num
    }
    const next = Math.round((times[i + 1] - b.time) * 1e6)
    if (i + 1 < beats.length && next !== micros) {
      if (next <= 0 || next > 0xffffff) throw Error('Unencodable source tempo.')
      tempo.push(event(i === 0 ? 0 : t, 'setTempo', { microsecondsPerBeat: next }))
      micros = next
    }
  }
  const tracks = [
    ['TEMPO', tempo],
    ['BEAT', emitNotes(pulse)],
    [
      'EVENTS',
      (timeline.sections ?? []).map((s) =>
        event(tick(s.time), 'text', {
          text: Buffer.from('[section ' + s.name + ' ' + (s.number ?? 1) + ']').toString('latin1'),
        }),
      ),
    ],
  ]
  const entries = m.arrangements ?? []
  const guitar = entries.filter((e) => e.type === 'guitar' || /^(lead|rhythm)/i.test(e.id))
  const solo = lead
    ? guitar.find((e) => e.id === lead)
    : (guitar.find((e) => /^lead/i.test(e.id)) ?? guitar[0])
  if (lead && !solo) throw Error('Unknown lead arrangement: ' + lead)
  const rhythm = guitar.find((e) => e !== solo && /^rhythm/i.test(e.id)) ?? guitar.find((e) => e !== solo)
  for (const [role, e] of [
    ['lead', solo],
    ['bass', entries.find((e) => e.type === 'bass' || e.id === 'bass')],
    ['rhythm', rhythm],
  ]) {
    if (e) addInstrument(tracks, role, feedPitches(json(e.file), role, tick), ppq, seconds)
  }
  const drumsFile = m.drum_tab ?? entries.find((e) => e.drum_tab)?.drum_tab
  const drums = drumsFile ? json(drumsFile) : drumTab
  if (drums) {
    const groups = new Map()
    for (const hit of drums.hits) {
      const lane = Object.hasOwn(drumLanes, hit.p)
        ? drumLanes[hit.p]
        : /^songsterr_\d+$/.test(hit.p)
          ? gmLanes.get(Number(hit.p.split('_')[1]))
          : undefined
      addDrum(
        groups,
        tick(hit.t),
        lane,
        hit.v ?? 90,
        /^tom_|^bongo_|^conga_|^timbale_|^woodblock_/.test(hit.p) || tomKeys.has(Number(hit.p.split('_')[1])),
      )
    }
    addInstrument(tracks, 'drums', groups, ppq, seconds)
  }
  if (m.lyrics) {
    const events = [],
      words = json(m.lyrics)
        .slice()
        .sort((a, b) => a.t - b.t)
    for (const [i, w] of words.entries()) {
      const start = tick(w.t),
        end = tick(Math.min(w.t + (w.d ?? 0), words[i + 1]?.t ?? Infinity))
      events.push(
        event(start, 'lyrics', {
          text: Buffer.from((w.w.trim().replace(/[+#^*$]+$/, '') || (w.w.includes('+') ? '+' : '')) + '#').toString('latin1'),
        }),
        ...emitNotes([{ tick: start, end, pitch: 60 }]),
      )
    }
    if (events.length) tracks.push(['PART VOCALS', events])
  }
  const assets = new Map()
  // Full mixes already contain every instrument. Combining one with solo stems doubles the audio.
  const stems = m.stems ?? [],
    full = stems.find((s) => s.id === 'full')
  for (const s of full ? [full] : stems) {
    const id = full ? 'song' : s.id,
      ext = path.extname(s.file).toLowerCase()
    if (
      /^(song|backing|guitar|bass|rhythm|drums(?:_\d+)?|vocals(?:_\d+)?|keys|crowd)$/.test(id) &&
      /^\.(ogg|mp3|wav|flac|opus)$/.test(ext)
    )
      assets.set(id + ext, get(s.file))
  }
  if (m.cover) {
    const art = get(m.cover)
    if (art[0] === 137 || art[0] === 255) assets.set(art[0] === 137 ? 'album.png' : 'album.jpg', art)
  }
  return finish(
    tracks,
    {
      name: m.title,
      artist: m.artist ?? '',
      album: m.album ?? '',
      year: String(m.year ?? ''),
      charter: 'FeedForge',
      song_length: String(Math.round(m.duration * 1000)),
      delay: '0',
    },
    assets,
    ppq,
  )
}
async function guitarPro(file) {
  const alpha = await import('@coderline/alphatab')
  const settings = new alpha.Settings(),
    score = alpha.importer.ScoreLoader.loadScoreFromBytes(await fs.readFile(file), settings)
  const playback = new alpha.midi.MidiFile()
  playback.format = 1
  const generator = new alpha.midi.MidiFileGenerator(
    score,
    settings,
    new alpha.midi.AlphaSynthMidiFileHandler(playback, true),
  )
  generator.generate()
  const data = midi.parseMidi(playback.toBinary()),
    resolution = data.header.ticksPerBeat
  const conductor = [],
    roles = [],
    tracks = [['TEMPO', conductor]]
  const grouped = data.tracks.map((stream, i) => {
    const part = score.tracks[i],
      groups = new Map(),
      pending = new Map()
    let t = 0
    for (const e of stream) {
      t += e.deltaTime
      if (e.type === 'setTempo' || e.type === 'timeSignature') conductor.push({ ...e, tick: t })
      const key = e.channel * 128 + e.noteNumber
      if (e.type === 'noteOn' && e.velocity) {
        if (!pending.has(key)) pending.set(key, [])
        pending.get(key).push([t, e.velocity])
      } else if (e.type === 'noteOff' || e.type === 'noteOn') {
        const first = pending.get(key)?.shift()
        if (first) addTone(groups, first[0], e.noteNumber, t, first[1])
      }
    }
    if (!part || !groups.size) return groups
    const program = part.playbackInfo.program,
      name = part.name.trim()
    roles[i] = part.staves.some((s) => s.isPercussion)
      ? 'drums'
      : /vocal|voice|singer/i.test(name)
        ? 'vocals'
        : /bass/i.test(name) || (program >= 32 && program <= 39)
          ? 'bass'
          : /rhythm/i.test(name)
            ? 'rhythm'
            : /lead|guitar/i.test(name) || (program >= 24 && program <= 31)
              ? 'lead'
              : 'other'
    return groups
  })
  const pulse = [],
    sections = [],
    syllables = new Map()
  const voice = roles.indexOf('vocals')
  for (const bar of generator.tickLookup.masterBars) {
    const measure = bar.masterBar,
      beat = (resolution * 4) / measure.timeSignatureDenominator
    for (let t = bar.start; t < bar.end; t += beat)
      pulse.push({ tick: Math.round(t), end: Math.round(t) + 1, pitch: t === bar.start ? 12 : 13 })
    const label = measure.section?.text || measure.section?.marker
    if (label)
      sections.push(
        event(bar.start, 'text', {
          text: Buffer.from('[section ' + label.replace(/[\r\n"]/g, ' ') + ']').toString('latin1'),
        }),
      )
    if (voice < 0) continue
    for (let slice = bar.firstBeat; slice; slice = slice.nextBeat)
      for (const item of slice.highlightedBeats) {
        if (item.beat.voice.bar.staff.track.index !== voice) continue
        const word = item.beat.lyrics?.find((v) => typeof v === 'string' && v.trim())
        if (word) syllables.set(bar.start + item.playbackStart, word)
      }
  }
  tracks.push(['BEAT', emitNotes(pulse)], ['EVENTS', sections])
  if (voice >= 0) {
    const events = [],
      attacks = [...grouped[voice]].sort(([a], [b]) => a - b)
    for (const [i, [tick, tones]] of attacks.entries()) {
      const tone = [...tones.values()].sort((a, b) => b.pitch - a.pitch)[0]
      let pitch = tone.pitch
      while (pitch < 36) pitch += 12
      while (pitch > 84) pitch -= 12
      if (syllables.has(tick))
        events.push(event(tick, 'lyrics', { text: Buffer.from(syllables.get(tick)).toString('latin1') }))
      events.push(...emitNotes([{ tick, pitch, end: Math.min(tone.end, attacks[i + 1]?.[0] ?? Infinity) }]))
    }
    tracks.push(['PART VOCALS', events])
  }
  const changes = new Map([[0, { tick: 0, bpm: 120 }]])
  for (const e of conductor)
    if (e.type === 'setTempo') changes.set(e.tick, { tick: e.tick, bpm: 60e6 / e.microsecondsPerBeat })
  const seconds = clock({
    meta: { delay: 0 },
    tempos: [...changes.values()].sort((a, b) => a.tick - b.tick),
    resolution,
  }).seconds
  const first = (r, exclude = -1) => roles.findIndex((v, i) => v === r && i !== exclude)
  let lead = first('lead')
  if (lead < 0) lead = first('rhythm')
  if (lead < 0) lead = first('other')
  let rhythm = first('rhythm', lead)
  if (rhythm < 0) rhythm = first('lead', lead)
  if (rhythm < 0) rhythm = first('other', lead)
  for (const [role, i] of [
    ['lead', lead],
    ['rhythm', rhythm],
    ['bass', first('bass')],
  ])
    if (i >= 0) addInstrument(tracks, role, grouped[i], resolution, seconds)
  const drums = new Map()
  for (const [i, r] of roles.entries())
    if (r === 'drums')
      for (const [tick, tones] of grouped[i])
        for (const t of tones.values()) {
          const lane = gmLanes.get(t.pitch)
          addDrum(drums, tick, lane, t.velocity, tomKeys.has(t.pitch))
        }
  addInstrument(tracks, 'drums', drums, resolution, seconds)
  return finish(
    tracks,
    {
      name: score.title || path.parse(file).name,
      artist: (score.artist ?? '').trim(),
      album: score.album ?? '',
      charter: 'FeedForge',
      delay: '0',
    },
    new Map(),
    resolution,
  )
}
async function fromPsarc(file, options) {
  if (process.platform !== "win32") throw Error("Import a converted FeedPak here or open the PSARC in FeedForge on Windows.")
  const sibling = fileURLToPath(new URL('../../FeedForge', import.meta.url))
  const candidates = [
    options?.converterPath,
    process.env.FEEDFORGE_PSARC_CONVERTER,
    process.env.LOCALAPPDATA &&
      path.join(process.env.LOCALAPPDATA, 'Programs/FeedForge/resources/bin/psarc2feedpak/psarc2feedpak.exe'),
    path.join(sibling, 'release/win-unpacked/resources/bin/psarc2feedpak/psarc2feedpak.exe'),
    path.join(sibling, 'dist/psarc2feedpak/psarc2feedpak.exe'),
  ].filter(Boolean)
  let exe
  for (const p of candidates)
    if (path.isAbsolute(p) && (await fs.stat(p).catch(() => null))?.isFile()) {
      exe = p
      break
    }
  if (!exe)
    throw Object.assign(new Error('Locate FeedForge’s psarc2feedpak.exe or open an exported .feedpak.'), {
      code: 'FEEDFORGE_CONVERTER_MISSING',
    })
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'feedforge-rocksmith-'))
  try {
    const output = path.join(temp, 'source.feedpak')
    await promisify(execFile)(exe, [file, '-o', output], {
      windowsHide: true,
      timeout: 600000,
      maxBuffer: 4 * 1024 ** 2,
    })
    return await feedpak(output, options)
  } finally {
    await fs.rm(temp, { recursive: true, force: true })
  }
}
export function importTab(file, options) {
  const ext = path.extname(file).toLowerCase()
  if (ext === '.psarc') return fromPsarc(file, options)
  if (ext === '.feedpak') return feedpak(file, options)
  if (ext === '.gp5') return guitarPro(file)
  throw Error('Unknown tab format.')
}
