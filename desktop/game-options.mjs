import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { gameOptions } from '../core/game-options.mjs'

export const configName = 'org.feedforge.stagetour.songs.cfg'
const fields = new Map(gameOptions.map((f) => [f.key, f]))
const bySection = new Map(gameOptions.map((f) => [f.section + '/' + f.key, f]))

function valid(field, value) {
  if (typeof field.default === 'boolean') return typeof value === 'boolean'
  if (typeof field.default === 'number')
    return Number.isInteger(value) && value >= field.min && value <= field.max
  return typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value)
}

function readValue(field, text) {
  let value = text
  if (typeof field.default === 'number') value = /^[+-]?\d+$/.test(text) ? Number(text) : NaN
  if (typeof field.default === 'boolean')
    value = /^(true|false)$/i.test(text) ? text.toLowerCase() === 'true' : null
  return valid(field, value) ? value : field.default
}

function scan(lines) {
  const values = Object.fromEntries(gameOptions.map((f) => [f.key, f.default]))
  const entries = new Map(),
    sections = new Map()
  let section = ''
  for (const [index, line] of lines.entries()) {
    const text = line.trim()
    if (text.startsWith('[') && text.endsWith(']')) {
      section = text.slice(1, -1).trim()
      sections.set(section, index)
      continue
    }
    const equal = text.indexOf('=')
    if (equal < 1 || text.startsWith('#') || text.startsWith(';')) continue
    const field = bySection.get(section + '/' + text.slice(0, equal).trim())
    if (!field) continue
    entries.set(field.key, index)
    values[field.key] = readValue(field, text.slice(equal + 1).trim())
  }
  return { values, entries, sections }
}

export function editOptions(text, changes, expected) {
  const newline = text.includes('\r\n') || !text ? '\r\n' : '\n'
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const lines = text.slice(bom.length).split(/\r?\n/)
  for (const [key, value] of Object.entries(changes)) {
    const field = fields.get(key)
    if (!field || !valid(field, value)) throw Error('Invalid setting: ' + key)
    const { values, entries, sections } = scan(lines)
    if (values[key] !== expected[key] && values[key] !== value)
      throw Error(field.label + ' changed on disk. Reload the settings before saving.')
    const index = entries.get(key)
    if (index != null) {
      const prefix = lines[index].match(/^.*?=\s*/)[0]
      lines[index] = prefix + value
    } else if (sections.has(field.section)) {
      lines.splice(sections.get(field.section) + 1, 0, key + ' = ' + value)
    } else {
      if (lines.at(-1) !== '') lines.push('')
      lines.push('[' + field.section + ']', key + ' = ' + value, '')
    }
  }
  return bom + lines.join(newline)
}

export async function readGameOptions(root) {
  const file = path.join(root, 'BepInEx', 'config', configName)
  let text = ''
  try {
    text = await fs.readFile(file, 'utf8')
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    return { file, text, exists: false, values: scan([]).values }
  }
  return { file, text, exists: true, values: scan(text.split(/\r?\n/)).values }
}

// A local pipe provides one writer across editor instances and Windows releases it on exit.
async function acquireWriter(root) {
  const location = await fs.realpath(root)
  const id = createHash('sha256')
    .update(process.platform === 'win32' ? location.toLowerCase() : location)
    .digest('hex')
    .slice(0, 24)
  const name = 'feedforge-game-options-' + id
  const endpoint =
    process.platform === 'win32' ? path.win32.join('//./pipe/', name) : path.join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'ff-' + id + '.sock')
  const server = createServer((socket) => socket.destroy())
  await new Promise((resolve, reject) => {
    server.once('error', (err) =>
      reject(err.code === 'EADDRINUSE' ? Error('Settings are being saved. Try again.') : err),
    )
    server.listen(endpoint, resolve)
  })
  return server
}

export async function saveGameOptions(root, changes, expected) {
  const writer = await acquireWriter(root)
  try {
    const original = await readGameOptions(root)
    const defaults = Object.fromEntries(gameOptions.map((f) => [f.key, f.default]))
    const text = original.exists ? original.text : editOptions('', defaults, defaults)
    const updated = editOptions(text, changes, expected)
    if (updated === original.text && original.exists) return
    await fs.mkdir(path.dirname(original.file), { recursive: true })
    const tmp = original.file + '.' + randomUUID() + '.tmp'
    try {
      await fs.writeFile(tmp, updated, { flag: 'wx' })
      const latest = await readGameOptions(root)
      if (latest.exists !== original.exists || latest.text !== original.text)
        throw Error('Settings changed during the save. Reload the settings and try again.')
      await fs.rename(tmp, original.file)
    } finally {
      await fs.rm(tmp, { force: true })
    }
  } finally {
    await new Promise((resolve) => writer.close(resolve))
  }
}
