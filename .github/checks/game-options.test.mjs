import { mixRequest } from '../../desktop/instrument-mix.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { readGameOptions, saveGameOptions } from '../../desktop/game-options.mjs'
import { gameOptions } from '../../core/game-options.mjs'

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'feedforge-options-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  return root
}

test('a fresh game gets all documented defaults and accepts app and manual file edits', async (t) => {
  const root = await fixture(t)
  const initial = await readGameOptions(root)
  assert.equal(initial.exists, false)
  await saveGameOptions(
    root,
    { MissSounds: false, LyricColor: '#10ABCE', PreviewVolumePercent: 0 },
    initial.values,
  )
  const saved = await readGameOptions(root)
  assert.equal(saved.values.MissSounds, false)
  assert.equal(saved.values.PreviewVolumePercent, 0)
  assert.equal(saved.values.LyricColor, '#10ABCE')
  for (const field of gameOptions) assert.ok(saved.text.includes(field.key + ' = '), field.key)
  await fs.writeFile(saved.file, saved.text.replace('MissSounds = false', 'MissSounds = TRUE'))
  assert.equal((await readGameOptions(root)).values.MissSounds, true)
})

test('saving merges unrelated edits and preserves binding data, comments and repeated sections', async (t) => {
  const root = await fixture(t)
  const initial = await readGameOptions(root)
  await fs.mkdir(path.dirname(initial.file), { recursive: true })
  const original =
    '\uFEFF[Controls]\r\nGameplayBindings = {"a=b":"<Keyboard>/2"}\r\n# keep me\r\n[Play]\r\nMissSounds = true\r\n[Play]\r\nMissSounds  =  TRUE\r\n[Future]\r\nMyOption = 9\r\n'
  await fs.writeFile(initial.file, original)
  const opened = await readGameOptions(root)
  const modified = original.replace('MyOption = 9', 'MyOption = 10')
  await fs.writeFile(initial.file, modified)
  await saveGameOptions(root, { MissSounds: false }, opened.values)
  assert.equal((await readGameOptions(root)).text, modified.replace('  TRUE', '  false'))
  await assert.rejects(saveGameOptions(root, { MissSounds: true }, opened.values), /changed on disk/)
  await assert.rejects(saveGameOptions(root, { LyricColor: 'red' }, opened.values), /Invalid/)
  await assert.rejects(saveGameOptions(root, { GameplayBindings: '' }, opened.values), /Invalid/)
  await assert.rejects(saveGameOptions(root, { PreviewVolumePercent: 101 }, opened.values), /Invalid/)
  assert.equal((await readGameOptions(root)).text, modified.replace('  TRUE', '  false'))
})

test('each desktop setting names a real game option and shares its default', async () => {
  const sources = await Promise.all(['Session', 'SoloSettings'].map(name =>
    fs.readFile(new URL('../../game/' + name + '.cs', import.meta.url), 'utf8')))
  const declarations = new Set(sources.join('\n').matchAll(/(?:\.Bind|\bNumber)\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*("[^"]*"|-?\d+|true|false)\s*,/g)
    .map(([, section, key, value]) => JSON.stringify([section, key, JSON.parse(value)])))
  for (const field of gameOptions) {
    assert.ok(declarations.has(JSON.stringify([field.section, field.key, field.default])), field.key)
  }
})

test('overlapping saves keep both settings after a busy writer is retried', async (t) => {
  const root = await fixture(t)
  const { values } = await readGameOptions(root)
  const edits = [{ Lyrics: false }, { PreviewVolumePercent: 33 }]
  const results = await Promise.allSettled(edits.map((change) => saveGameOptions(root, change, values)))
  for (const [index, result] of results.entries()) {
    if (result.status === 'rejected') {
      assert.match(result.reason.message, /being saved/)
      await saveGameOptions(root, edits[index], values)
    }
  }
  const saved = await readGameOptions(root)
  assert.equal(saved.values.Lyrics, false)
  assert.equal(saved.values.PreviewVolumePercent, 33)
})

test('live mixer packets change only the selected instruments and validate percentages', () => {
  assert.deepEqual([...mixRequest({})], [0, 0, 0, 0, 0])
  assert.deepEqual([...mixRequest({ BassVolumePercent: 0, VocalsVolumePercent: 61 })], [10, 0, 0, 0, 61])
  assert.deepEqual([...mixRequest({ GuitarVolumePercent: 24, DrumsVolumePercent: 100 })], [5, 24, 0, 100, 0])
  for (const value of [-1, 101, 1.5, '50'])
    assert.throws(() => mixRequest({ GuitarVolumePercent: value }), /Invalid/)
  assert.throws(() => mixRequest({ PreviewVolumePercent: 50 }), /Invalid/)
})
