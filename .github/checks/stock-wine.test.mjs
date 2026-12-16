import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  findWine,
  prepareWine,
  windowsData,
  wineEnv,
  wineExecutable,
  wineLabel,
} from '../../desktop/stock-wine.mjs'

async function fixture(t) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'reader-test-'))
  t.after(() => fs.rm(home, { recursive: true, force: true }))
  const create = async (file, mode = 0o755) => {
    const name = path.join(home, file)
    await fs.mkdir(path.dirname(name), { recursive: true })
    await fs.writeFile(name, file, { mode })
    return name
  }
  return { home, create }
}

test('Wine uses a separate prefix even when launched from an existing Wine environment', () => {
  const env = wineEnv('/ff/prefix', {
    WINEPREFIX: '/game',
    WINEARCH: 'win32',
    WINESERVER: 'old',
    WINELOADER: 'old',
    WINEDLLPATH: 'old',
    WINEDLLOVERRIDES: 'winhttp=n,b',
    DISPLAY: ':1',
  })
  assert.equal(env.WINEPREFIX, '/ff/prefix')
  assert.equal(env.DISPLAY, ':1')
  for (const name of ['WINEARCH', 'WINESERVER', 'WINELOADER', 'WINEDLLPATH']) assert.ok(!(name in env))
  assert.doesNotMatch(env.WINEDLLOVERRIDES, /winhttp/)
})

test(
  'Find Faugus runners by version, prefer system Wine and ignore relative search paths',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const { home, create } = await fixture(t)
    const tools = '.local/share/Steam/compatibilitytools.d/'
    const env = { PATH: '.:bin:' }
    await create('game/wine')
    await create(tools + 'GE-Proton11-20/files/bin/wine', 0o644)
    assert.equal(await findWine(home, env), undefined)
    await create(tools + 'GE-Proton11-9/files/bin/wine64')
    const ge = await create(tools + 'GE-Proton11-19-x86_64/files/bin/wine')
    assert.equal(await findWine(home, env), ge)
    assert.equal(wineLabel(ge), 'GE-Proton11-19-x86_64')
    const wine = await create('bin/wine')
    assert.equal(await findWine(home, { PATH: path.dirname(wine) }), wine)
    assert.equal(await wineExecutable(await create('bin/game.exe')), false)
    assert.equal(await wineExecutable('wine'), false)
  },
)

test(
  'The reader stages only the small binaries and links the original read-only data',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const { home, create } = await fixture(t)
    const data = path.join(home, 'Game Æ/StageTour_Data')
    const dll = 'Plugins/x86_64/AssetLoading.dll'
    const pac = 'StreamingAssets/songs.pac'
    await create('Game Æ/StageTour_Data/' + pac)
    assert.equal(await windowsData(data), false)
    for (const name of [dll, 'Plugins/x86_64/fmodstudio.dll', 'resources.assets'])
      await create('Game Æ/StageTour_Data/' + name)
    assert.equal(await windowsData(data), true)
    const dir = path.join(home, 'work')
    await prepareWine(dir, data, await create('reader.exe'))
    assert.equal(await fs.realpath(path.join(dir, 'data', pac)), path.join(data, pac))
    assert.ok((await fs.lstat(path.join(dir, 'data', dll))).isFile())
    await fs.rm(dir, { recursive: true })
    assert.equal(await windowsData(data), true)
    assert.ok((await fs.stat(path.join(data, pac))).isFile())
  },
)
