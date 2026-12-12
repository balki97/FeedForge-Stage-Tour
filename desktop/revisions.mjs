import fs from 'node:fs/promises'
import path from 'node:path'

export async function currentSongFolder(folder) {
  const pointer = path.join(folder, '.feedforge-current')
  const stat = await fs.lstat(pointer).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  if (!stat) return folder
  if (!stat.isFile() || stat.size !== 36) throw Error('Invalid FeedForge revision pointer.')
  const id = await fs.readFile(pointer, 'utf8')
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) throw Error('Invalid FeedForge revision ID.')
  const revisions = path.join(folder, '.revisions')
  const content = path.join(revisions, id)
  for (const dir of [revisions, content]) {
    if (!(await fs.lstat(dir)).isDirectory()) throw Error('Invalid FeedForge revision folder.')
  }
  return content
}
