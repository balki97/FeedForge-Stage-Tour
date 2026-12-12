import { currentSongFolder } from './revisions.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
import labels from './titles.json' with { type: 'json' }
import { readIni } from '../core/chart.mjs'

const packageVersion = 26101901
const maxEntries = 4096
const check = (condition, message = 'Invalid Stage Tour package index.') => {
  if (!condition) throw Error(message)
}

export async function readPac(file) {
  const handle = await fs.open(file, 'r')
  try {
    const size = (await handle.stat()).size
    async function read(offset, bytes) {
      check(offset >= 0 && offset + bytes <= size)
      const buf = Buffer.alloc(bytes)
      check((await handle.read(buf, 0, bytes, offset)).bytesRead === bytes)
      return buf
    }
    const header = await read(0, 44)
    check(header.toString('latin1', 0, 4) === 'STpc', 'This is not a Stage Tour STpc package.')
    const version = header.readUInt32LE(4)
    check(version === packageVersion, 'Unsupported Stage Tour package version ' + version + '.')
    const offset = 44 + header.readUInt32LE(40)
    const count = (await read(offset, 4)).readUInt32LE()
    check(count > 0 && count <= maxEntries)
    // Only the directory is public. Skip opaque fields and check each range against file size.
    const index = await read(offset + 4, Math.min(size - offset - 4, count * (1 + 127 + 72)))
    const entries = [],
      ids = new Set()
    let p = 0,
      previous = 0,
      first
    for (let i = 0; i < count; i++) {
      const recordOffset = offset + 4 + p
      const length = index[p++]
      check(length > 0 && length <= 127 && p + length + 72 <= index.length)
      const id = index.toString('utf8', p, p + length)
      check(/^[a-zA-Z0-9_&+.-]+$/.test(id) && !ids.has(id) && id !== '.' && id !== '..')
      ids.add(id)
      p += length
      let entryBytes = 0
      const sections = []
      for (const field of [32, 60]) {
        const start = Number(index.readBigUInt64LE(p + field)),
          bytes = index.readUInt32LE(p + field + 8)
        check(start >= previous && start + bytes <= size && bytes > 0)
        first ??= start
        entryBytes += bytes
        previous = start + bytes
        sections.push({
          role: field === 32 ? 'chart' : 'audio',
          offset: start,
          bytes,
          endExclusive: previous,
        })
      }
      p += 72
      const category =
        id === 'calibration_track' ? 'Calibration' : id.startsWith('tut_') ? 'Tutorial' : 'Song'
      const [artist, name] = Object.hasOwn(labels, id)
        ? labels[id]
        : category === 'Song'
          ? id.split(/_(.*)/).slice(0, 2)
          : ['Stage Tour', id.replace(/^tut_/, '').replaceAll('_', ' ')]
      entries.push({
        id,
        artist,
        name: name || id,
        category,
        entryBytes,
        recordOffset,
        recordBytes: length + 73,
        sections,
      })
    }
    check(first >= offset + 4 + p)
    return {
      magic: 'STpc',
      version,
      entries,
      size,
      directoryOffset: offset,
      directoryEnd: offset + 4 + p,
      firstPayload: first,
    }
  } finally {
    await handle.close()
  }
}

export const nativeExt = /\.(stct|stsg|dat|bin)$/i
const charts = ['song.dat', 'chart.bin', 'notes.stct', 'song.stsg', 'notes.mid', 'notes.chart']
export async function scanCustom(dir) {
  const results = []
  let inspected = 0
  async function visit(folder, level) {
    if (level > 8 || ++inspected > 10000)
      throw Error('Choose a smaller library with fewer than 10,000 folders.')
    const logicalFolder = folder
    folder = await currentSongFolder(folder)
    const entries = await fs.readdir(folder, { withFileTypes: true })
    const files = new Map(
      entries.filter((e) => e.isFile()).map((e) => [e.name.toLowerCase(), path.join(folder, e.name)]),
    )
    const chart = charts.find((k) => files.has(k))
    if (chart) {
      const ini = files.get('song.ini')
      const meta =
        ini && (await fs.stat(ini)).size <= 1024 * 1024 ? readIni(await fs.readFile(ini, 'utf8')) : {}
      results.push({
        file: files.get(chart),
        hasProject: files.has('.feedforge-project.zip'),
        artist: meta.artist || 'Local song',
        name: meta.name || path.basename(folder),
        category: 'Custom',
        id: path.basename(logicalFolder),
        type: chart,
      })
      return
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith('.'))
        await visit(path.join(folder, entry.name), level + 1)
      if (entry.isFile() && /\.(sng|zip|ffstage|stct|stsg)$/i.test(entry.name)) {
        results.push({
          file: path.join(folder, entry.name),
          artist: 'Local file',
          name: path.parse(entry.name).name,
          category: 'Custom',
          id: entry.name,
          type: path.extname(entry.name).slice(1),
        })
      }
    }
  }
  await visit(dir, 0)
  return results
}

export async function catalogAt(selected) {
  let archive, root
  if (path.extname(selected).toLowerCase() === '.pac') {
    archive = selected
    const assets = path.dirname(archive)
    if (
      path.basename(archive).toLowerCase() === 'songs.pac' &&
      path.basename(assets).toLowerCase() === 'streamingassets' &&
      /^(stagetour|projectrebirth)_data$/i.test(path.basename(path.dirname(assets)))
    )
      root = path.resolve(assets, '../..')
  } else {
    const base = (
      await fs.stat(path.join(selected, 'Content', 'ProjectRebirth.exe')).catch(() => null)
    )?.isFile()
      ? path.join(selected, 'Content')
      : selected
    const data = (await fs.stat(path.join(base, 'StageTour_Data')).catch(() => null))?.isDirectory()
      ? 'StageTour_Data'
      : 'ProjectRebirth_Data'
    if ((await fs.stat(path.join(base, 'FeedForge', 'Songs')).catch(() => null))?.isDirectory()) root = base
    const pac = path.join(base, data, 'StreamingAssets', 'songs.pac')
    if ((await fs.stat(pac).catch(() => null))?.isFile()) {
      archive = pac
      root = base
    }
  }
  const pac = archive ? await readPac(archive) : null
  const dirs = root ? [path.join(root, 'FeedForge', 'Songs')] : archive ? [] : [selected]
  const customs = []
  for (const dir of dirs)
    if ((await fs.stat(dir).catch(() => null))?.isDirectory()) customs.push(...(await scanCustom(dir)))
  if (!pac && !customs.length)
    throw Error('Choose a Stage Tour installation or a folder containing charted songs.')
  return {
    label: path.basename(archive || selected),
    packageInfo: pac
      ? {
          magic: pac.magic,
          version: pac.version,
          size: pac.size,
          directoryOffset: pac.directoryOffset,
          directoryEnd: pac.directoryEnd,
          firstPayload: pac.firstPayload,
          count: pac.entries.length,
        }
      : undefined,
    root,
    version: pac?.version,
    entries: [...(pac?.entries ?? []), ...customs],
  }
}

// Optional, public diagrams. The fixed URL fetches the same directory for every user.
// Only validated labels and timings cross into the renderer, never arbitrary URLs.
export function diagramInfo(row) {
  const parts = {}
  for (const [part, p] of Object.entries(row.parts ?? {})) {
    if (!['guitar', 'bass', '4lpad', '5lpad'].includes(part)) continue
    const diffs = {}
    for (const [d, v] of Object.entries(p.diffs ?? {})) {
      if (!['easy', 'medium', 'hard', 'expert'].includes(d)) continue
      const img = 'paths/' + row.id + '/' + part + '_' + d
      if (v.img !== img + '.webp' && v.img !== img + '.png') continue
      diffs[d] = {
        img: v.img,
        acts: (v.acts ?? [])
          .slice(0, 200)
          .filter((a) => Number.isInteger(a.ms) && a.ms >= 0)
          .map((a) => ({ ms: a.ms, endMs: a.endMs, cue: String(a.cue).slice(0, 90) })),
      }
    }
    if (Object.keys(diffs).length) parts[part] = diffs
  }
  check(Object.keys(parts).length, 'No public diagrams found for this song.')
  return { parts, length: Number(row.length) || 0, charter: String(row.charter ?? '').slice(0, 160) }
}
let references
export async function reference(id) {
  check(Object.hasOwn(labels, id), 'No chart diagrams available.')
  if (!references) {
    const res = await fetch('https://st.rhythmmoth.lol/data/songs.json', {
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    })
    if (!res.ok) throw Error('The chart reference service is unavailable.')
    const text = await res.text()
    check(text.length < 4_000_000)
    const data = JSON.parse(text)
    check(Array.isArray(data))
    references = new Map(data.map((row) => [row.id, row]))
  }
  check(references.has(id), 'No public diagram available for this song.')
  return diagramInfo(references.get(id))
}
