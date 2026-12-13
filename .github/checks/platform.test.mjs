import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { loaderAt, launchPlan, detectGames } from '../../desktop/game-paths.mjs'
import { hostStatus, setupHost, installPlugin } from '../../desktop/game-setup.mjs'
import { fileMix, mixFields, mixRequest, pluginActive } from '../../desktop/instrument-mix.mjs'

async function scratch(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-platform-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  return root
}
async function put(root, name, data = '') {
  const dest = path.join(root, name)
  await fs.mkdir(path.dirname(dest), { recursive: true })
  await fs.writeFile(dest, data, { mode: 0o755 })
  return dest
}
test('Steam discovery follows a Flatpak library to the installed Linux or Proton depot', async t => {
  const home = await scratch(t)
  const library = path.join(home, 'External disk')
  await put(home, '.var/app/com.valvesoftware.Steam/.local/share/Steam/steamapps/libraryfolders.vdf',
    '"path" "' + library.replaceAll('\\', '\\\\') + '"')
  const game = path.join(library, 'steamapps/common/Custom name')
  const manifest = 'steamapps/appmanifest_4452700.acf'
  await put(library, manifest, '"installdir" "Custom name"\n"4452702" {}')
  await put(game, 'StageTour')
  const find = async () => (await detectGames('linux', home)).find(g => g.root === game)
  const linux = await find()
  assert.equal(linux.mode, 'linux')
  assert.equal(linux.launchOption, './run_bepinex.sh %command%')
  assert.equal((await launchPlan(linux)).url, 'steam://rungameid/4452700')
  await put(game, 'StageTour.exe')
  assert.equal((await find()).mode, 'linux')
  await put(library, manifest, '"installdir" "Custom name"\n"4452701" {}')
  const proton = await find()
  assert.equal(proton.mode, 'proton')
  assert.equal(proton.launchOption, 'WINEDLLOVERRIDES="winhttp.dll=n,b" %command%')
  assert.equal((await launchPlan(proton)).url, 'steam://rungameid/4452700')
  await fs.unlink(path.join(library, manifest))
  assert.equal(await loaderAt(game, 'linux'), null)
})
test('CrossOver discovery and launch stay in the selected bottle', async t => {
  const home = await scratch(t)
  const root = path.join(home, 'Library/Application Support/CrossOver/Bottles/Music Programs/drive_c/Program Files (x86)/Steam/steamapps/common/STAGE TOUR')
  await put(root, 'StageTour.exe')
  await put(home, 'Applications/CrossOver.app/Contents/SharedSupport/CrossOver/bin/wine')
  const game = (await detectGames('darwin', home)).find(g => g.root === root)
  assert.equal(game.mode, 'wine')
  const plan = await launchPlan({ ...game, installed: true }, home)
  assert.deepEqual(plan.args, ['--bottle', 'Music Programs', '--cx-app', 'steam.exe', '-applaunch', '4452700'])
  assert.equal(plan.override, 'winhttp=n,b')
  assert.equal((await loaderAt(root, 'win32')).mode, 'windows')
})
test('A native standalone launch uses the wrapper and preserves other plugins', async t => {
  const root = await scratch(t)
  const exe = await put(root, 'StageTour.x86_64')
  const other = await put(root, 'BepInEx/plugins/Other.dll', 'unrelated')
  const linux = () => loaderAt(root, 'linux')
  await put(root, 'BepInEx/core/BepInEx.Unity.IL2CPP.dll')
  assert.match((await hostStatus(await linux())).error, /run_bepinex/)
  const command = await put(root, 'run_bepinex.sh')
  assert.ok((await hostStatus(await linux())).ready)
  const dest = await installPlugin(await linux(), await put(root, 'source', 'v1'))
  await installPlugin(await linux(), await put(root, 'source', 'v2'))
  assert.equal(await fs.readFile(other, 'utf8'), 'unrelated')
  assert.equal(await fs.readFile(dest, 'utf8'), 'v2')
  assert.deepEqual(await launchPlan(await linux()), { command, args: [exe] })
  await put(root, 'dotnet/coreclr.dll')
  assert.match((await hostStatus(await linux())).error, /other game build/)
})
test('A corrupt download never writes a loader or activates a plugin', async t => {
  const root = await scratch(t)
  for (const mode of ['linux', 'proton', 'wine', 'windows']) {
    await assert.rejects(setupHost(root, mode, async url => {
      assert.ok(url.includes(mode === 'linux' ? 'linux-x64' : 'win-x64'))
      return new Response('bad archive')
    }), /integrity/)
  }
  assert.deepEqual(await fs.readdir(root), [])
})
test('The host mixer rejects stale sessions and ignores a previous reply', async t => {
  const root = await scratch(t)
  const active = await put(root, 'FeedForge/.mix-active')
  await fs.utimes(active, 0, 0)
  assert.equal(await pluginActive(root), false)
  assert.equal(await fileMix(root, mixRequest({})), null)
  await fs.utimes(active, new Date(), new Date())
  const reply = await put(root, 'FeedForge/.mix-reply', Buffer.alloc(20))
  const request = mixRequest({ [mixFields[0].key]: 82 })
  const pending = fileMix(root, request)
  for (let n = 0; n < 100; n++) {
    const data = await fs.readFile(path.join(root, 'FeedForge/.mix-request')).catch(() => null)
    if (!data) { await wait(10); continue }
    assert.deepEqual(data.subarray(16), request)
    await wait(80)
    await fs.writeFile(reply, Buffer.concat([data.subarray(0, 16), Buffer.from([82, 55, 23, 0])]))
    break
  }
  assert.deepEqual(Object.values(await pending), [82, 55, 23, 0])
})
