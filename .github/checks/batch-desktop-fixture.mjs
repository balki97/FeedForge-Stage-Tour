// Fixtures for the opt-in packaged desktop batch check.
import fs from 'node:fs/promises'
import path from 'node:path'
import { exercise } from '../../core/demo.mjs'
import { bundle, saveZip } from '../../desktop/library.mjs'
export async function batchFixture(root, opus) {
  const source = path.join(root, 'source'),
    target = path.join(root, 'converted')
  for (const f of [source, target]) await fs.mkdir(f, { recursive: true })
  const { song, assets } = exercise()
  song.meta.name = 'Batch audio fixture'
  const files = bundle(song, null, assets)
  for (const k of [...files.keys()]) if (k.endsWith('.wav')) files.delete(k)
  files.set('drums_1.opus', opus)
  files.set('drums_2.ogg', opus)
  await saveZip(path.join(source, 'Local song.zip'), files)
  await fs.writeFile(path.join(source, 'Needs review.zip'), 'incomplete')
  return { source, target }
}
