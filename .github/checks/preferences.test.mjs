import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { migratePreferences } from '../../desktop/preferences.mjs'

test('rename preserves library and linked project paths without replacing newer preferences', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'stage-tour-prefs-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const oldDir = path.join(root, 'FeedForge for Stage Tour')
  const newDir = path.join(root, 'FeedForge Stage Tour')
  await migratePreferences(root)
  await fs.mkdir(oldDir)
  const links = JSON.stringify({ sample: { chart: path.join(oldDir, 'chart.zip') } })
  await fs.writeFile(path.join(oldDir, 'song-links.json'), links)
  await fs.writeFile(path.join(oldDir, 'library.json'), '{"path":"first"}')
  await migratePreferences(root)
  assert.equal(await fs.readFile(path.join(newDir, 'song-links.json'), 'utf8'), links)
  assert.equal(await fs.readFile(path.join(newDir, 'library.json'), 'utf8'), '{"path":"first"}')
  await fs.writeFile(path.join(newDir, 'library.json'), '{"path":"second"}')
  await migratePreferences(root)
  assert.equal(await fs.readFile(path.join(newDir, 'library.json'), 'utf8'), '{"path":"second"}')
  assert.equal(await fs.readFile(path.join(oldDir, 'library.json'), 'utf8'), '{"path":"first"}')
})
