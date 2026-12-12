import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { openSong } from './library.mjs'
const run = promisify(execFile)

export async function openStock(entry, root, executable) {
  if (process.platform !== 'win32' || !root || !entry?.sections || entry.file)
    throw Error('Open songs.pac from its original Windows installation to read this song.')
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'feedforge-stage-tour-'))
  try {
    const { stderr } = await run(executable, [path.join(root, 'StageTour_Data'), entry.id, dir], {
      windowsHide: true,
      timeout: 240000,
      maxBuffer: 16384,
    }).catch((error) => {
      throw Error(error.stderr?.trim() || 'The local game reader could not finish.')
    })
    const result = await openSong(path.join(dir, 'song.dat'))
    Object.assign(result.source.song.meta, { name: entry.name, artist: entry.artist })
    if (stderr.trim()) result.source.warnings.push(stderr.trim())
    return result
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
