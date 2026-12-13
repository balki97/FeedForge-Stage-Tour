import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { SongLinks, linkedSong, preview } from '../../desktop/recordings.mjs'
import { loaderAt } from '../../desktop/game-paths.mjs'
import { exercise } from '../../core/demo.mjs'
import { bundle, saveZip } from '../../desktop/library.mjs'
async function scratch(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-links-'))
  t.after(() => fs.rm(dir, { force: true, recursive: true }))
  return dir
}
test('Preview lookup requires a known artist and title, skips covers and returns only Apple IDs', async () => {
  const cover = {
    artistName: 'Tribute',
    trackName: 'Lux Aeterna',
    trackId: 10,
    collectionId: 11,
    previewUrl: 'fixture',
  }
  const original = { ...cover, artistName: 'Metallica', trackId: 12 }
  const request = async () => Response.json({ results: [cover, original] })
  assert.deepEqual(await preview('metallica_luxaeterna', request), { album: 11, track: 12 })
  await assert.rejects(preview('no_song', request))
  await assert.rejects(preview('metallica_luxaeterna', async () => Response.json({ results: [cover] })))
})
test('Local recording starts an empty grid. A linked chart keeps its notes, and a saved copy reopens with audio independently', async (t) => {
  const dir = await scratch(t)
  const demo = exercise()
  const entry = { name: 'Practice', artist: 'Test', id: 'sample' }
  const links = new SongLinks(dir)
  const recording = path.join(dir, 'test.WAV')
  const wav = demo.assets.get('drums.wav')
  await fs.writeFile(recording, wav)
  assert.deepEqual(await links.set(entry.id, { recording }), { recording: 'test.WAV' })
  const load = async (project = false) =>
    linkedSong(entry, (await new SongLinks(dir).read()).get(entry.id), project)
  const first = await load()
  assert.equal(first.source.song.meta.name, 'Practice')
  assert.equal(first.source.song.notes.ExpertSingle.length, 0)
  assert.deepEqual(first.assets.get('song.wav'), wav)
  const chart = await saveZip(path.join(dir, 'input.zip'), bundle(demo.song, null, demo.assets, true))
  await links.set(entry.id, { chart })
  const edited = await load()
  assert.deepEqual([...edited.assets.keys()], ['song.wav'])
  assert.equal(edited.source.song.notes.ExpertSingle.length, 156)
  edited.source.song.notes.ExpertSingle.pop()
  const project = await saveZip(
    path.join(dir, 'revision.zip'),
    bundle(edited.source.song, edited.source, edited.assets, true),
  )
  await links.set(entry.id, { project, recording: null, chart: null })
  const restored = await load(true)
  assert.equal(restored.source.song.notes.ExpertSingle.length, 155)
  assert.deepEqual(restored.assets.get('song.wav'), wav)
})
test('PC and Xbox installation folders resolve to FeedForge songs and report playback setup', async (t) => {
  const dir = await scratch(t)
  assert.equal(await loaderAt(dir), null)
  const root = path.join(dir, 'Content')
  await fs.mkdir(root)
  await fs.writeFile(path.join(root, 'ProjectRebirth.exe'), '')
  const expected = {
    name: 'Stage Tour songs',
    root,
    folder: path.join(root, 'FeedForge', 'Songs'),
    installed: false,
    executable: 'ProjectRebirth.exe', mode: 'windows', steam: false, launchOption: '',
  }
  assert.deepEqual(await loaderAt(dir, 'win32'), expected)
  const plugins = path.join(root, 'BepInEx', 'plugins')
  await fs.mkdir(plugins, { recursive: true })
  await fs.writeFile(path.join(plugins, 'FeedForge.StageTour.dll'), '')
  assert.deepEqual(await loaderAt(root, 'win32'), { ...expected, installed: true })
  await fs.writeFile(path.join(dir, 'StageTour.exe'), '')
  assert.equal((await loaderAt(dir)).root, dir)
})
