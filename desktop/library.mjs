import { currentSongFolder } from './revisions.mjs'
import fs from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import yauzl from 'yauzl'
import yazl from 'yazl'
import { readChart, writeChart, ini, readIni } from '../core/chart.mjs'
import { stageMidi } from '../core/stage-midi.mjs'
import { readMidi, writeMidi } from '../core/midi.mjs'
import { shiftChart, shiftMidi } from '../core/lead-in.mjs'
import { exportErrors, validate } from '../core/song.mjs'
import { addTone, highway } from '../core/highway.mjs'
import { clock, difficulties } from '../core/song.mjs'
import { gameArt } from './game-art.mjs'
import { audioGroups } from '../core/game-media.mjs'
import { readNative, writeNative } from '../core/native.mjs'
import { nativeExt } from './catalog.mjs'
export const sound =
  /^(song|backing|guitar|bass|rhythm|drums(?:_\d+)?|vocals(?:_\d+)?|keys|crowd|countin)\.(ogg|opus|mp3|wav|flac)$/i
export const art = /^(album|cover|folder)\.(png|jpe?g)$/i
const score = /^(notes\.(mid|chart|stct)|song\.(stsg|dat)|chart\.bin)$/i
const accept = (n) => score.test(n) || sound.test(n) || art.test(n) || n === 'song.ini'
const limit = 512 * 1024 * 1024
function check(n, max = limit) {
  if (!Number.isSafeInteger(n) || n < 0 || n > max)
    throw Error('Invalid size or import limit exceeded. Charts are limited to 16 MiB and songs to 512 MiB.')
}
function decode(b) {
  if (!b) return ''
  if (b[0] === 255 && b[1] === 254) return new TextDecoder('utf-16le').decode(b)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b)
  } catch {
    return new TextDecoder('windows-1252').decode(b)
  }
}
export function readSng(buf) {
  let pos = 0
  function take(n) {
    check(n, buf.length - pos)
    pos += n
    return buf.subarray(pos - n, pos)
  }
  const u64 = () => Number(take(8).readBigUInt64LE())
  const str = () => take(take(4).readInt32LE()).toString()
  if (take(6).toString() !== 'SNGPKG' || take(4).readUInt32LE() !== 1)
    throw Error('Expected an SNG v1 package.')
  const mask = take(16),
    metaEnd = u64() + pos,
    meta = new Map()
  let count = u64()
  check(count, 10000)
  for (let i = 0; i < count; i++) meta.set(str().toLowerCase(), str())
  if (pos !== metaEnd) throw Error('Bad SNG metadata length.')
  const indexEnd = u64() + pos,
    files = new Map([['song.ini', Buffer.from(ini(Object.fromEntries(meta)))]])
  count = u64()
  check(count, 10000)
  let size = 0
  for (let i = 0; i < count; i++) {
    const name = take(take(1)[0]).toString().toLowerCase(),
      len = u64(),
      start = u64()
    if (!accept(name) || name === 'song.ini') continue
    check((size += len))
    check(start + len, buf.length)
    if (start < indexEnd + 8 || files.has(name)) throw Error('Invalid SNG file index.')
    const bytes = Buffer.from(buf.subarray(start, start + len))
    for (let j = 0; j < len; j++) bytes[j] ^= mask[j % 16] ^ (j & 255)
    files.set(name, bytes)
  }
  if (pos !== indexEnd || u64() + pos !== buf.length) throw Error('Truncated SNG data.')
  return files
}
async function unzip(file) {
  const zip = await yauzl.openPromise(file)
  const files = new Map()
  let size = 0,
    folder
  try {
    check(zip.entryCount, 10000)
    for await (const e of zip.eachEntry()) {
      const name = path.posix.basename(e.fileName).toLowerCase()
      if (e.fileName.endsWith('/') || !accept(name)) continue
      const dir = path.posix.dirname(e.fileName)
      if (files.has(name) || (folder !== undefined && dir !== folder))
        throw Error('Select a ZIP containing one song folder.')
      folder = dir
      check((size += e.uncompressedSize))
      const chunks = []
      for await (const chunk of await zip.openReadStreamPromise(e)) chunks.push(chunk)
      files.set(name, Buffer.concat(chunks))
    }
  } finally {
    zip.close()
  }
  return files
}
async function folderFiles(file) {
  const dir = await currentSongFolder(path.dirname(file)),
    files = new Map()
  let size = 0
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    let name = entry.name.toLowerCase()
    if (entry.name === path.basename(file) && nativeExt.test(name)) name = 'song.dat'
    else if (entry.name === path.basename(file) && /\.(mid|chart)$/i.test(name))
      name = 'notes' + path.extname(name)
    else if (!accept(name) || (score.test(name) && (nativeExt.test(file) || /\.(mid|chart)$/i.test(file))))
      continue
    const p = path.join(dir, entry.name)
    check((size += (await fs.stat(p)).size))
    files.set(name, await fs.readFile(p))
  }
  return files
}
export async function openSong(file, options) {
  const ext = path.extname(file).toLowerCase()
  check((await fs.stat(file)).size)
  if (['.gp5', '.psarc', '.feedpak'].includes(ext)) {
    const { importTab } = await import('./tab-import.mjs')
    return importTab(file, options)
  }
  const files =
    ext === '.sng'
      ? readSng(await fs.readFile(file))
      : ext === '.zip' || ext === '.ffstage'
        ? await unzip(file)
        : await folderFiles(file)
  const metadata = readIni(decode(files.get('song.ini')))
  const midi = files.get('notes.mid'),
    chart = files.get('notes.chart')
  const native =
    files.get('song.dat') ?? files.get('song.stsg') ?? files.get('chart.bin') ?? files.get('notes.stct')
  if (!midi && !chart && !native) throw Error('No supported chart was found.')
  check((native ?? midi ?? chart).length, native ? 64 * 1024 * 1024 : 16 * 1024 * 1024)
  const source = native
    ? readNative(native, metadata)
    : midi
      ? readMidi(midi, metadata)
      : readChart(decode(chart), metadata)
  const assets = new Map([...files].filter(([n]) => sound.test(n) || art.test(n)))
  if (source.cover?.length && ![...assets.keys()].some((n) => art.test(n))) {
    if (source.cover[0] === 137) assets.set('album.png', source.cover)
    else if (source.cover[0] === 255) assets.set('album.jpg', source.cover)
  }
  return { source, assets }
}
export function bundle(song, source, assets, draft = false, padded = {}, nativeMidi = false) {
  validate(song)
  const files = new Map([...assets].filter(([n]) => sound.test(n) || art.test(n)))
  const audio = [...files.keys()].filter((n) => sound.test(n))
  const errors = exportErrors(song, audio)
  if (!draft && errors.length) throw Error(errors.join(' '))
  const delay = draft ? 0 : Number(song.meta.delay)
  const meta = { ...song.meta }
  if (delay) meta.delay = '0'
  if (delay < 0) {
    for (const name of audio) {
      const wav = name.replace(/\.[^.]+$/, '.wav')
      if (!padded[name] || (files.has(wav) && wav !== name))
        throw Error('Cannot pad audio for this negative delay.')
      files.delete(name)
      files.set(wav, Buffer.from(padded[name]))
    }
    for (const field of ['song_length', 'preview_start_time', 'preview_end_time']) {
      if (Number(meta[field]) >= 0) meta[field] = String(Number(meta[field]) - delay)
    }
  }
  files.set('song.ini', Buffer.from(ini(meta)))
  if (nativeMidi || song.format === 'mid') {
    const bytes = nativeMidi ? stageMidi(song, source) : writeMidi(song, source)
    files.set('notes.mid', delay > 0 ? shiftMidi(bytes, song) : bytes)
  } else {
    const chart = writeChart(
      { ...song, meta },
      source?.extra,
      [...files.keys()].find((n) => /^song\.(?!ini)/.test(n)),
    )
    files.set('notes.chart', Buffer.from(delay > 0 ? shiftChart(chart, song) : chart))
  }
  if ([...files.values()].reduce((total, b) => total + b.length, 0) > limit)
    throw Error('Song exceeds 512 MiB. Shorten or compress the audio before saving.')
  return files
}
// A single, directly scannable folder. Keep existing MIDI and .chart projects
// in their authored format. Compiled Stage Tour tracks need a new MIDI.
export function heroBundle(song, source, assets, rendered) {
  const native = Boolean(source?.native)
  const media = new Map(assets)
  for (const name of assets.keys()) {
    if (name.startsWith('countin.') || art.test(name)) media.delete(name)
  }
  const cover = [...assets].find(([name]) => art.test(name))
  if (cover) media.set(cover[0].endsWith('.png') ? 'album.png' : 'album.jpg', cover[1])
  for (const { slot, files } of audioGroups(assets, Number(song.meta.delay), false, true)) {
    const audio = rendered?.streams?.[slot + '.wav']
    if (!audio) throw Error('Decode the ' + slot + ' audio before exporting.')
    for (const [name] of files) media.delete(name)
    media.set(slot + '.wav', Buffer.from(audio))
  }
  for (const [name, bytes] of media) {
    if (!name.startsWith('backing.')) continue
    media.delete(name)
    media.set(name.replace('backing.', 'song.'), bytes)
  }
  const meta = { ...song.meta }
  if (native) {
    if (difficulties.some(d => song.notes[d + 'Drums'].length)) {
      meta.pro_drums = 'True'
      meta.five_lane_drums = 'False'
    }
    // Stage Tour stores a single Groove highway, regardless of the stem name.
    if (
      difficulties.some((d) => song.notes[d + 'DoubleBass'].length) &&
      !difficulties.some((d) => song.notes[d + 'DoubleRhythm'].length) &&
      ![...media.keys()].some((n) => n.startsWith('bass.'))
    ) {
      for (const [name, bytes] of media) {
        if (!name.startsWith('rhythm.')) continue
        media.delete(name)
        media.set(name.replace('rhythm.', 'bass.'), bytes)
      }
    }
  }
  const warnings = []
  if (native && source.native.blocks[7].length && !source.native.voice)
    warnings.push('The vocal part could not be converted. The vocal recording is still included if available.')
  // Rendered streams already include any lead-in and may have been renamed above.
  const padded = Number(meta.delay) < 0 ? Object.fromEntries(media) : undefined
  const files = bundle({ ...song, meta }, source, media, false, padded, native)
  return { files, warnings }
}

// STSG carries the chart, artwork and lip sync. Audio stays beside it.
export function nativeBundle(song, source, assets, draft, padded, game = false) {
  const files = bundle(song, source, assets, draft, padded)
  const meta = readIni(files.get('song.ini').toString())
  let input = { ...song, meta: { ...meta, delay: '0' } },
    original = source
  if (!draft && Number(song.meta.delay) > 0) {
    if (source?.native)
      throw Error('Use zero delay for native-to-native edits or save a project to retain original events.')
    original =
      song.format === 'mid'
        ? readMidi(files.get('notes.mid'), meta)
        : readChart(files.get('notes.chart').toString(), meta)
    input = original.song
  }
  const cover = files.get([...files.keys()].find((n) => art.test(n)))
  const { chart, dat, warnings } = writeNative(input, cover, original, game)
  if (!draft) files.set('chart.bin', chart)
  files.set('song.dat', dat)
  return { files, warnings }
}
export function gameBundle(song, source, assets, rendered) {
  const media = new Map(assets)
  for (const { slot, files } of audioGroups(assets, Number(song.meta.delay))) {
    const bytes = rendered?.streams?.[slot + '.wav']
    if (!bytes) throw Error('Decode the ' + slot + ' recording before installing.')
    for (const [name] of files) media.delete(name)
    media.set(slot + '.wav', Buffer.from(bytes))
  }
  if (rendered?.duration && !Number(song.meta.song_length))
    song = { ...song, meta: { ...song.meta, song_length: String(Math.round(rendered.duration * 1000)) } }
  const mask = (part) =>
    difficulties.reduce((bits, d, i) => bits | (song.notes[d + part].length ? 1 << i : 0), 0)
  const authored = {
    Lead: mask('Single'),
    Groove: mask('DoubleBass') || mask('DoubleRhythm'),
    Drums: mask('Drums'),
  }
  const originalNotes = song.notes,
    notes = { ...originalNotes },
    seconds = clock(song).seconds
  for (const part of ['Single', 'DoubleBass', 'DoubleRhythm', 'Drums']) {
    const available = difficulties
      .map((d, i) => (originalNotes[d + part].length ? i : -1))
      .filter((i) => i >= 0)
    for (const [i, d] of difficulties.entries()) {
      if (!available.length || notes[d + part].length) continue
      const nearest = available.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a))
      const performance = originalNotes[difficulties[nearest] + part]
      if (nearest < i) {
        notes[d + part] = performance.map((n) => ({ ...n }))
        continue
      }
      const groups = new Map()
      for (const n of performance)
        addTone(
          groups,
          n.tick,
          part === 'Drums' ? Math.min(n.lane, 4) : 40 + (n.lane === 7 ? 0 : n.lane) * 2,
          n.tick + n.len,
        )
      const base = 60 + 12 * i
      notes[d + part] = highway(groups, song.resolution, seconds, part === 'Drums')
        .filter((n) => n.pitch >= base && n.pitch < base + 5)
        .map((n) => ({ tick: n.tick, len: n.end - n.tick, lane: n.pitch - base }))
    }
  }
  song = { ...song, notes }
  const result = nativeBundle(song, source, media, false, rendered?.streams, true)
  if (Object.values(authored).some((levels) => levels && levels !== 15)) {
    const authoredChart = nativeBundle(
      { ...song, notes: originalNotes },
      source,
      media,
      false,
      rendered?.streams,
      true,
    )
    result.files.set('chart-authored.bin', authoredChart.files.get('chart.bin'))
  }
  const chart = result.files.get('chart.bin')
  const normalizedMeta = readIni(result.files.get('song.ini').toString())
  const info = {
    Format: 1,
    Name: song.meta.name,
    Artist: song.meta.artist,
    Album: song.meta.album ?? '',
    Genre: song.meta.genre?.trim() || 'Other',
    Year: parseInt(song.meta.year) || 0,
    LengthMs: Math.max(
      1,
      Number(normalizedMeta.song_length) || Math.round(Number(chart.readBigInt64LE(12)) / 1000),
    ),
    Bpm: song.tempos.slice().sort((a, b) => a.bpm - b.bpm)[Math.floor(song.tempos.length / 2)].bpm,
    Lead: mask('Single'),
    Groove: mask('DoubleBass') || mask('DoubleRhythm'),
    Drums: mask('Drums'),
    Vocals: !!song.vocals,
    Authored: authored,
    PreviewMs: Math.max(0, Number(normalizedMeta.preview_start_time) || 0),
  }
  const cover = [...media].find(([name]) => art.test(name))
  if (cover) {
    try {
      result.files.set('cover.rgba', gameArt(cover[1]))
    } catch (e) {
      result.warnings.push('Cover could not be prepared for the game: ' + e.message)
    }
  }
  result.files.set('feedforge.json', Buffer.from(JSON.stringify(info)))
  return result
}
export function title(meta) {
  const name = [meta.artist, meta.name]
    .filter(Boolean)
    .join(' - ')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .slice(0, 105)
    .trim()
    .replace(/[. ]+$/, '')
  return !name || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? 'FeedForge song' : name
}
export async function exportFolder(parent, name, files) {
  if (name !== title({ name })) throw Error('Invalid song folder name.')
  const folder = path.join(parent, name)
  const staging = await fs.mkdtemp(path.join(parent, '.feedforge-'))
  try {
    for (const [key, bytes] of files) {
      if (accept(key) || ['feedforge.json', 'chart-authored.bin', 'cover.rgba'].includes(key))
        await fs.writeFile(path.join(staging, key), bytes, { flag: 'wx' })
    }
    if (
      await fs.lstat(folder).catch((e) => {
        if (e.code !== 'ENOENT') throw e
      })
    )
      throw Object.assign(Error('That song folder already exists. Change the title or destination.'), {
        code: 'EEXIST',
      })
    try {
      await fs.rename(staging, folder)
    } catch (e) {
      if (await fs.lstat(folder).catch(() => null))
        throw Object.assign(Error('That song folder already exists. Change the title or destination.'), {
          code: 'EEXIST',
        })
      throw e
    }
  } finally {
    await fs.rm(staging, { recursive: true, force: true })
  }
  return folder
}
export async function saveZip(file, files) {
  const zip = new yazl.ZipFile()
  const done = pipeline(zip.outputStream, createWriteStream(file, { flags: 'wx' }))
  for (const [name, data] of files) zip.addBuffer(data, name, { compress: !sound.test(name) })
  zip.end()
  await done
  return file
}
