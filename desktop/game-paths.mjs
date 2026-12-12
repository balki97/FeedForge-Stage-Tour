import path from 'node:path'
import fs from 'node:fs/promises'
import { loaderAt } from './recordings.mjs'

export async function detectGames() {
  if (process.platform !== 'win32') return []
  const drives = Array.from({ length: 24 }, (_, i) => String.fromCharCode(67 + i) + ':\\')
  const steam = new Set(),
    games = new Set()
  if (process.env['ProgramFiles(x86)']) steam.add(path.join(process.env['ProgramFiles(x86)'], 'Steam'))
  await Promise.all(
    drives.map(async (drive) => {
      for (const f of ['Steam', 'SteamLibrary']) steam.add(path.join(drive, f))
      games.add(path.join(drive, 'XboxGames', 'Stage Tour', 'Content'))
      const marker = await fs.readFile(path.join(drive, '.GamingRoot')).catch(() => null)
      if (marker && marker.length > 8 && marker.length < 4096) {
        const name = marker.toString('utf16le', 8).replace(/\0+$/, '')
        if (name && !name.split(/[\\/]/).includes('..'))
          games.add(path.join(drive, name, 'Stage Tour', 'Content'))
      }
    }),
  )
  for (const root of [...steam]) {
    const data = await fs
      .readFile(path.join(root, 'steamapps', 'libraryfolders.vdf'), 'utf8')
      .catch(() => null)
    if (data) for (const m of data.matchAll(/"path"\s*"([^"]+)"/gi)) steam.add(m[1].replaceAll('\\\\', '\\'))
  }
  for (const root of steam) games.add(path.join(root, 'steamapps', 'common', 'STAGE TOUR'))
  const detected = await Promise.all([...games].map((p) => loaderAt(p)))
  return [...new Map(detected.filter(Boolean).map((g) => [g.root.toLowerCase(), g])).values()]
}
