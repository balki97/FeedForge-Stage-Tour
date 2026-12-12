import fs from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { importTab } from '../desktop/tab-import.mjs'
import { bundle, exportFolder } from '../desktop/library.mjs'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { lead: { type: 'string' }, 'drum-tab': { type: 'string' } },
})
if (positionals.length !== 2)
  throw Error(
    'Usage: node tools/convert-tab.mjs SOURCE OUTPUT-FOLDER [--lead arrangement] [--drum-tab hits.json]',
  )
const [sourceFile, destination] = positionals.map((p) => path.resolve(p))
const drumTab = values['drum-tab'] && JSON.parse(await fs.readFile(values['drum-tab'], 'utf8'))
const { source, assets } = await importTab(sourceFile, { lead: values.lead, drumTab })
await fs.mkdir(path.dirname(destination), { recursive: true })
await exportFolder(
  path.dirname(destination),
  path.basename(destination),
  bundle(source.song, source, assets, true),
)
