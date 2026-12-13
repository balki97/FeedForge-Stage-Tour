import path from 'node:path'
import fs from 'node:fs/promises'
import os from 'node:os'

export const appId = '4452700'
const file = async (p) => (await fs.stat(p).catch(() => null))?.isFile()
const read = async (p) => fs.readFile(p, 'utf8').catch(() => '')
const overrides = 'WINEDLLOVERRIDES="winhttp.dll=n,b" %command%'
const linuxScript = './run_bepinex.sh %command%'

export function launchHelp({ mode, steam }) {
  if (mode === 'windows') return ''
  if (mode === 'wine')
    return 'In the same bottle, open Wine Configuration → Libraries. Add winhttp and set it to Native, then Builtin. Restart Steam inside that bottle. Try Fn + F9 if your keyboard uses media keys.'
  if (mode === 'linux' && !steam)
    return 'Launch from Game tools to run the Linux loader. If Steam restarts the game, set ./run_bepinex.sh %command% in its launch options.'
  return 'In Steam, open Stage Tour → Properties → General → Launch Options. Set this once before starting the game. If you already use launch options, keep your settings and combine them with one %command%.'
}

export function winePrefix(root) {
  for (let dir = root; dir !== path.dirname(dir); dir = path.dirname(dir))
    if (path.basename(dir).toLowerCase() === 'drive_c') return path.dirname(dir)
}

// Choose the loader for the game binary, independently of the editor host.
export async function loaderAt(selected, platform = process.platform) {
  if (!selected) return null
  for (const root of [selected, path.join(selected, 'Content')]) {
    const names = await fs.readdir(root).catch(() => [])
    const windows = names.find((n) => /^StageTour\.exe$/i.test(n)) ??
      names.find((n) => /^ProjectRebirth\.exe$/i.test(n))
    const native = platform === 'linux' && names.find((n) => /^StageTour(?:\.x86_64)?$/.test(n))
    if (!windows && !native) continue
    const steam = path.basename(path.dirname(root)).toLowerCase() === 'common' &&
      path.basename(path.resolve(root, '../..')).toLowerCase() === 'steamapps'
    let executable = native || windows
    if (native && windows) {
      const manifest = await read(path.resolve(root, '../..', 'appmanifest_' + appId + '.acf'))
      if (/"4452701"\s*\{/.test(manifest)) executable = windows
      else if (!/"4452702"\s*\{/.test(manifest)) continue
    }
    if (!(await file(path.join(root, executable)))) continue
    const prefix = winePrefix(root)
    const mode = executable === native ? 'linux' : platform === 'win32' ? 'windows'
      : platform === 'linux' && !prefix ? 'proton' : 'wine'
    const launchOption = mode === 'linux' ? (steam ? linuxScript : '') : mode === 'proton' ? overrides : ''
    const installed = !!(await file(path.join(root, 'BepInEx', 'plugins', 'FeedForge.StageTour.dll')))
    return { name: 'Stage Tour songs', root, folder: path.join(root, 'FeedForge', 'Songs'),
      installed, executable, mode, steam, launchOption }
  }
  return null
}

export async function detectGames(platform = process.platform, home = os.homedir()) {
  const steam = new Set(), games = new Set()
  if (platform === 'win32') {
    if (process.env['ProgramFiles(x86)']) steam.add(path.join(process.env['ProgramFiles(x86)'], 'Steam'))
    await Promise.all(Array.from({ length: 24 }, async (_, i) => {
      const drive = String.fromCharCode(67 + i) + ':\\'
      for (const f of ['Steam', 'SteamLibrary']) steam.add(path.join(drive, f))
      games.add(path.join(drive, 'XboxGames', 'Stage Tour', 'Content'))
      const marker = await fs.readFile(path.join(drive, '.GamingRoot')).catch(() => null)
      if (marker && marker.length > 8 && marker.length < 4096) {
        const name = marker.toString('utf16le', 8).replace(/\0+$/, '')
        if (name && !name.split(/[\\/]/).includes('..'))
          games.add(path.join(drive, name, 'Stage Tour', 'Content'))
      }
    }))
  } else {
    if (platform === 'linux') {
      for (const folder of ['.local/share/Steam', '.steam/steam', '.steam/root',
        '.var/app/com.valvesoftware.Steam/.local/share/Steam', 'snap/steam/common/.local/share/Steam'])
        steam.add(path.join(home, folder))
    }
    const prefixes = [path.join(home, '.wine')]
    if (process.env.WINEPREFIX) prefixes.push(process.env.WINEPREFIX)
    const bottles = path.join(home, 'Library/Application Support/CrossOver/Bottles')
    if (platform === 'darwin')
      for (const entry of await fs.readdir(bottles).catch(() => [])) prefixes.push(path.join(bottles, entry))
    for (const prefix of prefixes)
      for (const programs of ['Program Files (x86)', 'Program Files'])
        steam.add(path.join(prefix, 'drive_c', programs, 'Steam'))
  }
  for (const root of [...steam]) {
    const data = await read(path.join(root, 'steamapps', 'libraryfolders.vdf'))
    for (const m of data.matchAll(/"path"\s*"([^"]+)"/gi)) {
      const p = m[1].replaceAll('\\\\', '\\')
      if (path.isAbsolute(p)) steam.add(p)
      else if (winePrefix(root) && /^c:\\/i.test(p))
        steam.add(path.join(winePrefix(root), 'drive_c', ...p.slice(3).split('\\')))
    }
  }
  for (const root of steam) {
    const apps = path.join(root, 'steamapps')
    const manifest = await read(path.join(apps, 'appmanifest_' + appId + '.acf'))
    const folder = manifest.match(/"installdir"\s*"([^"\\/]+)"/i)?.[1]
    for (const name of [folder, 'STAGE TOUR', 'Stage Tour'])
      if (name && name !== '.' && name !== '..') games.add(path.join(apps, 'common', name))
  }
  const detected = new Map()
  for (const p of games) {
    const g = await loaderAt(p, platform)
    if (!g) continue
    const real = await fs.realpath(g.root)
    const key = platform === 'win32' ? real.toLowerCase() : real
    if (!detected.has(key)) detected.set(key, g)
  }
  return [...detected.values()]
}

export async function launchPlan(target, home = os.homedir()) {
  const { mode, root, executable, steam, installed } = target
  const exe = path.join(root, executable)
  if (mode === 'windows') return { command: exe, args: [] }
  if (mode === 'proton' || (mode === 'linux' && steam))
    return { url: 'steam://rungameid/' + appId }
  if (mode === 'linux')
    return installed ? { command: path.join(root, 'run_bepinex.sh'), args: [exe] } : { command: exe, args: [] }
  const prefix = winePrefix(root)
  if (!prefix) throw Error('Open the bottle that owns this installation and launch Stage Tour there.')
  const args = steam ? ['steam.exe', '-applaunch', appId] : [exe]
  const override = installed ? 'winhttp=n,b' : ''
  if (path.basename(path.dirname(prefix)) === 'Bottles') {
    for (const apps of ['/Applications', path.join(home, 'Applications')]) {
      const command = path.join(apps, 'CrossOver.app/Contents/SharedSupport/CrossOver/bin/wine')
      if (await file(command)) return { command, args: ['--bottle', path.basename(prefix), '--cx-app', ...args], override }
    }
    throw Error('Launch Stage Tour from Steam inside your CrossOver bottle.')
  }
  const command = ['/opt/homebrew/bin/wine', '/usr/local/bin/wine', '/usr/bin/wine']
  for (const wine of command) if (await file(wine))
    return { command: wine, args: steam ? [path.resolve(root, '../../..', 'steam.exe'), ...args.slice(1)] : args,
      prefix, override }
  throw Error('Launch Stage Tour from the Wine bottle containing the game.')
}
