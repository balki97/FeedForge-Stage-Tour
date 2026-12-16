import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const gameDlls = ['AssetLoading.dll', 'fmodstudio.dll']
const plugins = path.join('Plugins', 'x86_64')

export async function windowsData(data) {
  for (const file of [...gameDlls.map((dll) => path.join(plugins, dll)), 'resources.assets']) {
    if (!(await fs.stat(path.join(data, file)).catch(() => null))?.isFile()) return false
  }
  return true
}

export async function wineExecutable(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || !/^wine(64)?$/.test(path.basename(file)))
    return false
  try {
    await fs.access(file, fs.constants.X_OK)
    return (await fs.stat(file)).isFile()
  } catch {
    return false
  }
}

// Faugus keeps its runners in Steam's compatibility tools directory. Only
// look in installed tool locations, never alongside a selected song or game.
export async function findWine(home = os.homedir(), env = process.env) {
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue
    for (const name of ['wine', 'wine64']) {
      const file = path.join(dir, name)
      if (await wineExecutable(file)) return file
    }
  }
  const steam = [
    path.join(env.XDG_DATA_HOME || path.join(home, '.local/share'), 'Steam'),
    path.join(home, '.steam/root'),
    path.join(home, '.var/app/com.valvesoftware.Steam/data/Steam'),
    path.join(home, '.var/app/io.github.Faugus.faugus-launcher/data/Steam'),
  ]
  for (const base of steam) {
    for (const dir of ['compatibilitytools.d', 'steamapps/common']) {
      const parent = path.join(base, dir)
      const names = await fs.readdir(parent).catch(() => [])
      for (const name of names.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))) {
        if (!/^(GE-Proton|Proton[ -]|UMU-Proton)/i.test(name)) continue
        for (const bin of ['wine64', 'wine']) {
          const file = path.join(parent, name, 'files/bin', bin)
          if (await wineExecutable(file)) return file
        }
      }
    }
  }
}

export function wineLabel(runner) {
  if (!runner) return ''
  return runner.endsWith('/files/bin/' + path.basename(runner))
    ? path.basename(path.resolve(runner, '../../..'))
    : runner
}

export function wineEnv(prefix, env = process.env) {
  const clean = { ...env }
  for (const key of ['WINEARCH', 'WINESERVER', 'WINELOADER', 'WINEDLLPATH', 'DOTNET_BUNDLE_EXTRACT_BASE_DIR'])
    delete clean[key]
  return {
    ...clean,
    WINEPREFIX: prefix,
    WINEDEBUG: '-all',
    WINEDLLOVERRIDES: 'mscoree,mshtml,winedbg.exe=d',
    LC_ALL: 'C.UTF-8',
  }
}

// Keep the paths passed to the game's narrow-string APIs ASCII. Wine also
// needs executable mappings for DLLs on shared drives and AppImage mounts.
// The reader checks both DLLs and both data files before loading anything.
export async function prepareWine(dir, data, executable) {
  const local = path.join(dir, 'data')
  await fs.mkdir(path.join(local, plugins), { recursive: true })
  await fs.mkdir(path.join(local, 'StreamingAssets'))
  for (const dll of gameDlls) {
    const source = path.join(data, plugins, dll)
    if ((await fs.stat(source)).size > 32 * 1024 * 1024) throw Error('Unsupported game library.')
    await fs.copyFile(source, path.join(local, plugins, dll))
  }
  for (const name of ['resources.assets', 'StreamingAssets/songs.pac'])
    await fs.symlink(path.join(data, name), path.join(local, name))
  await fs.copyFile(executable, path.join(dir, 'StockReader.exe'))
}
