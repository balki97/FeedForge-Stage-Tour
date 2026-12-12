import path from 'node:path'
import fs from 'node:fs/promises'
import labels from './titles.json' with { type: 'json' }
import { blank } from '../core/song.mjs'
import { openSong, sound } from './library.mjs'

const normalize = (text) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replaceAll('æ', 'ae')
    .replace(/[^a-z0-9]/g, '')
export async function preview(id, request = fetch) {
  if (!Object.hasOwn(labels, id)) throw Error('No recording listed for this song.')
  const [artist, name] = labels[id]
  const url = new URL('https://itunes.apple.com/search')
  url.search = new URLSearchParams({
    entity: 'song',
    media: 'music',
    limit: 12,
    country: 'US',
    term: artist + ' ' + name,
  })
  const res = await request(url, { signal: AbortSignal.timeout(12000), redirect: 'error' })
  if (!res.ok) throw Error('Apple Music is unavailable. Try again later.')
  const { results } = await res.json()
  const match = results.find(
    (row) =>
      row.artistName &&
      row.trackName &&
      normalize(row.artistName) === normalize(artist) &&
      normalize(row.trackName) === normalize(name) &&
      Number.isSafeInteger(row.trackId) &&
      Number.isSafeInteger(row.collectionId) &&
      row.previewUrl,
  )
  if (!match) throw Error('No matching Apple Music preview found. Link a local recording instead.')
  return { album: match.collectionId, track: match.trackId }
}

export class SongLinks {
  constructor(dir) {
    this.file = path.join(dir, 'song-links.json')
  }
  async read() {
    try {
      return new Map(Object.entries(JSON.parse(await fs.readFile(this.file, 'utf8'))))
    } catch (e) {
      if (e.code === 'ENOENT') return new Map()
      throw e
    }
  }
  async set(id, fields) {
    const entries = await this.read()
    const next = { ...entries.get(id), ...fields }
    entries.set(id, next)
    const tmp = this.file + '.tmp'
    await fs.writeFile(tmp, JSON.stringify(Object.fromEntries(entries)))
    await fs.rename(tmp, this.file)
    return describeLinks(next)
  }
}
export function describeLinks(links = {}) {
  const names = {}
  for (const k of ['recording', 'chart', 'project']) if (links[k]) names[k] = path.basename(links[k])
  return names
}
export async function localRecording(file) {
  if (!file || !sound.test('song' + path.extname(file))) throw Error('Choose a supported local audio file.')
  const info = await fs.stat(file)
  if (!info.isFile() || !info.size || info.size > 512 * 1024 * 1024)
    throw Error('Choose a recording up to 512 MiB.')
  return fs.readFile(file)
}
export async function linkedSong(entry, links = {}, project = false, open = openSong) {
  if (project) {
    if (!links.project) throw Error('No saved project linked.')
    return open(links.project)
  }
  const { source, assets } = links.chart
    ? await open(links.chart)
    : { source: { song: blank(entry.name) }, assets: new Map() }
  if (!links.chart || source.song.meta.name === 'Untitled song') source.song.meta.name = entry.name
  if (!source.song.meta.artist) source.song.meta.artist = entry.artist
  if (links.recording) {
    const bytes = await localRecording(links.recording)
    for (const name of assets.keys()) if (sound.test(name)) assets.delete(name)
    assets.set('song' + path.extname(links.recording).toLowerCase(), bytes)
  }
  return { source, assets }
}
export async function loaderAt(root) {
  if (!root) return null
  async function game(dir) {
    for (const exe of ['StageTour.exe', 'ProjectRebirth.exe'])
      if ((await fs.stat(path.join(dir, exe)).catch(() => null))?.isFile()) return true
    return false
  }
  if (!(await game(root))) {
    root = path.join(root, 'Content')
    if (!(await game(root))) return null
  }
  const folder = path.join(root, 'FeedForge', 'Songs')
  const installed =
    (
      await fs.stat(path.join(root, 'BepInEx', 'plugins', 'FeedForge.StageTour.dll')).catch(() => null)
    )?.isFile() ?? false
  return { name: 'Stage Tour songs', root, folder, installed }
}
