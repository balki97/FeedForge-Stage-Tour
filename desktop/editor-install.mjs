import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { exportFolder, saveZip, title } from './library.mjs'

export async function installEditorSong(parent, name, files, draft, confirm) {
  if (title({ name }) !== name) throw Error('Invalid song folder name.')
  const folder = path.join(parent, name)
  const stage = await fs.mkdtemp(path.join(path.dirname(parent), '.feedforge-editor-'))
  try {
    const prepared = await exportFolder(stage, name, files)
    await saveZip(path.join(prepared, '.feedforge-project.zip'), draft)
    const existing = await fs.lstat(folder).catch((e) => {
      if (e.code !== 'ENOENT') throw e
    })
    if (!existing) {
      await fs.rename(prepared, folder)
      return folder
    }
    const old =
      existing.isDirectory() &&
      (await fs
        .readFile(path.join(folder, 'feedforge.json'), 'utf8')
        .then(JSON.parse)
        .catch(() => null))
    const next = JSON.parse(files.get('feedforge.json'))
    if (!old || old.Format !== 1 || old.Name !== next.Name || old.Artist !== next.Artist)
      throw Error('This folder belongs to another song. Choose a different title.')
    if (!(await confirm(folder))) return
    // FMOD may hold the previous recording open. Publish a complete revision
    // before switching a single small pointer; earlier versions stay playable.
    const revisions = path.join(folder, '.revisions')
    await fs.mkdir(revisions, { recursive: true })
    if (!(await fs.lstat(revisions)).isDirectory()) throw Error('Invalid revision folder.')
    const id = randomUUID()
    await fs.rename(path.join(prepared, 'feedforge.json'), path.join(prepared, 'revision.json'))
    await fs.rename(prepared, path.join(revisions, id))
    const pointer = path.join(stage, 'current')
    await fs.writeFile(pointer, id, { flag: 'wx' })
    await fs.rename(pointer, path.join(folder, '.feedforge-current'))
    // Touch a marker in the monitored root after publication. Manual refresh
    // still works on read-restricted shares where the marker cannot be updated.
    await fs.writeFile(path.join(parent, '.feedforge-refresh'), id).catch(() => {})
    return folder
  } finally {
    await fs.rm(stage, { recursive: true, force: true })
  }
}
