import fs from 'node:fs/promises'
import path from 'node:path'
import { gameBundle, title, sound, exportFolder } from './library.mjs'

const standard = ['notes.mid', 'notes.chart', 'song.dat', 'chart.bin', 'song.stsg', 'notes.stct']
const standalone = /\.(zip|ffstage|sng|feedpak|psarc|gp5|chart|mid|stsg|stct)$/i
const folderScore = (name) => standard.includes(name.toLowerCase()) || name.toLowerCase() === 'song.ini'
export const inputExtensions = [
  'zip',
  'ffstage',
  'sng',
  'feedpak',
  'psarc',
  'gp5',
  'chart',
  'mid',
  'stsg',
  'stct',
  'ini',
  'dat',
  'bin',
]

export function within(folder, file) {
  const rel = path.relative(folder, file)
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))
}

// One entry per chart folder, even when its INI, MIDI and compiled chart are all selected.
export async function discover(inputs, excluded) {
  const found = new Map(),
    visited = new Set(),
    warnings = []
  async function visit(file, explicit = false) {
    if (excluded && within(excluded, file)) return
    try {
      const st = await fs.lstat(file)
      if (st.isSymbolicLink()) return
      if (st.isDirectory()) {
        const real = await fs.realpath(file)
        if (visited.has(real)) return
        visited.add(real)
        const entries = (await fs.readdir(file, { withFileTypes: true })).sort((a, b) =>
          a.name.localeCompare(b.name),
        )
        const names = new Map(entries.filter((e) => e.isFile()).map((e) => [e.name.toLowerCase(), e.name]))
        const key = standard.find((k) => names.has(k))
        if (key) await visit(path.join(file, names.get(key)))
        for (const e of entries) {
          if (e.name.startsWith('.') || e.isSymbolicLink()) continue
          if (e.isDirectory() || (e.isFile() && !folderScore(e.name) && standalone.test(e.name)))
            await visit(path.join(file, e.name))
        }
        return
      }
      if (!st.isFile()) return
      const name = path.basename(file),
        dir = path.dirname(file)
      if (folderScore(name)) {
        const siblings = await fs.readdir(dir)
        const best = standard.map((n) => siblings.find((s) => s.toLowerCase() === n)).find(Boolean)
        if (best) file = path.join(dir, best)
        else if (!explicit) return
      } else if (!standalone.test(name) && !(explicit && /\.(dat|bin)$/i.test(name))) return
      found.set(await fs.realpath(file), file)
    } catch (e) {
      warnings.push(file + ' — ' + e.message)
    }
  }
  for (const file of inputs) await visit(file, true)
  return { files: [...found.values()], warnings }
}

export async function prepareFile(file, destination, open) {
  if (within(destination, file)) return { status: 'skipped', detail: 'Already in the destination.' }
  const { source, assets } = await open(file),
    song = source.song
  const name = title(song.meta),
    output = path.join(destination, name)
  if (await exists(output)) return { status: 'skipped', detail: 'Already exists', output }
  if (![...assets.keys()].some((n) => sound.test(n)) && /\.gp5$/i.test(file)) {
    const dir = path.dirname(file),
      stem = path.parse(file).name.toLowerCase()
    const entries = await fs.readdir(dir, { withFileTypes: true })
    const recordings = entries.filter(
      (e) =>
        e.isFile() &&
        path.parse(e.name).name.toLowerCase() === stem &&
        sound.test('song' + path.extname(e.name)),
    )
    if (recordings.length === 1) {
      const f = path.join(dir, recordings[0].name)
      if ((await fs.stat(f)).size > 512 * 1024 ** 2) throw Error('Recording exceeds the 512 MiB song limit.')
      assets.set('song' + path.extname(f).toLowerCase(), await fs.readFile(f))
    } else
      return {
        status: 'needs attention',
        detail:
          'Place one aligned recording with the same filename beside the GP5, or add audio in the editor.',
      }
  }
  return { source, assets, name, output }
}
async function exists(file) {
  try {
    await fs.lstat(file)
    return true
  } catch (e) {
    if (e.code === 'ENOENT') return false
    throw e
  }
}
export async function installPrepared(item, destination, padded) {
  const { files, warnings } = gameBundle(item.source.song, item.source, item.assets, padded)
  await fs.mkdir(destination, { recursive: true })
  if (await exists(item.output)) return { status: 'skipped', detail: 'Already exists', output: item.output }
  try {
    await exportFolder(destination, item.name, files)
  } catch (e) {
    if (e.code === 'EEXIST') return { status: 'skipped', detail: 'Already exists', output: item.output }
    throw e
  }
  return { status: 'converted', output: item.output, detail: warnings.join(' ') }
}
