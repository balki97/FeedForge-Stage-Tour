import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { inspectLinuxGame, stageLibraries } from '../../desktop/stock-linux.mjs'
import { openStock } from '../../desktop/stock.mjs'

function elf(...symbols) {
  const header = Buffer.alloc(64)
  header.write('\x7fELF\x02\x01', 'latin1')
  header.writeUInt16LE(3, 16)
  header.writeUInt16LE(62, 18)
  return Buffer.concat([header, Buffer.from(symbols.join('\0') + '\0')])
}

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'Native Æterna '))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const plugins = path.join(root, 'StageTour_Data', 'Plugins', 'x86_64')
  await fs.mkdir(plugins, { recursive: true })
  const reader = path.join(plugins, 'libAssetLoading.so')
  const audio = path.join(plugins, 'libfmodstudio.so')
  await fs.writeFile(path.join(root, 'StageTour_Data', 'resources.assets'), '')
  await fs.writeFile(
    reader,
    elf(
      'OpenPackageFile',
      'ClosePackageFile',
      'DecryptFresh',
      'FreeAsset',
      'InitReencryptionStream',
      'ReadReencryption',
      'CloseReencryption',
    ),
  )
  await fs.writeFile(
    audio,
    elf('FMOD_System_Create', 'FMOD_System_CreateSound', 'FMOD_Sound_Lock', 'FMOD_Sound_Unlock'),
  )
  return { root, reader, audio }
}

test('Linux discovery requires the native executable and matching x64 libraries', async (t) => {
  const { root, reader, audio } = await fixture(t)
  assert.equal(await inspectLinuxGame(root), undefined)
  await fs.writeFile(path.join(root, 'StageTour'), elf())
  assert.deepEqual((await inspectLinuxGame(root)).libraries, [reader, audio])
  await fs.writeFile(audio, 'MZ')
  assert.match((await inspectLinuxGame(root)).issue, /FMOD/)
  await fs.rename(reader, path.join(root, 'StageTour_Data', 'Plugins', 'AssetLoading.so'))
  const alt = path.join(root, 'StageTour_Data', 'Plugins', 'libfmod.so.14')
  await fs.writeFile(alt, elf())
  assert.equal((await inspectLinuxGame(root)).libraries[1], alt)
})

test('Only private copies are staged and replacing a library invalidates session trust', async (t) => {
  const { root, reader, audio } = await fixture(t)
  const stage = async () => stageLibraries([reader, audio], await fs.mkdtemp(path.join(root, 'work-')))
  const first = await stage()
  assert.equal(await stage(), first)
  await fs.appendFile(audio, 'changed')
  assert.notEqual(await stage(), first)
  await fs.writeFile(reader, elf('OpenPackageFile'))
  await assert.rejects(stage(), /ClosePackageFile/)
})

test(
  'Declining a native install never invokes either reader',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const { root, reader, audio } = await fixture(t)
    let prompted = 0
    const result = await openStock({ sections: [], id: 'example' }, root, '/missing/executable', {
      native: [reader, audio],
      approve: async (files, digest) => {
        prompted++
        assert.deepEqual(files, [reader, audio])
        assert.match(digest, /^[0-9a-f]{64}$/)
        return false
      },
    })
    assert.equal(result, undefined)
    assert.equal(prompted, 1)
  },
)
