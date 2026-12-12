import { constants } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'

export async function migratePreferences(appData) {
  const previous = path.join(appData, 'FeedForge for Stage Tour')
  const current = path.join(appData, 'FeedForge Stage Tour')
  await fs.mkdir(current, { recursive: true })
  for (const filename of ['library.json', 'song-links.json']) {
    try {
      await fs.copyFile(path.join(previous, filename), path.join(current, filename), constants.COPYFILE_EXCL)
    } catch (error) {
      if (!['ENOENT', 'EEXIST'].includes(error.code)) throw error
    }
  }
}
