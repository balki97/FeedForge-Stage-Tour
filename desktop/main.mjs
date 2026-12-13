import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import path from 'node:path'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { exercise } from '../core/demo.mjs'
import { blank } from '../core/song.mjs'
import { midiFrets } from '../core/native.mjs'
import { getTechniques, withTechniques } from '../core/techniques.mjs'
import {
  openSong,
  sound,
  art,
  title,
  bundle,
  nativeBundle,
  gameBundle,
  saveZip,
  exportFolder,
} from './library.mjs'
import { catalogAt, reference } from './catalog.mjs'
import { interpreter, split } from './stems.mjs'
import { discover, prepareFile, installPrepared, inputExtensions } from './batch.mjs'
import { detectGames } from './game-paths.mjs'
import { installEditorSong } from './editor-install.mjs'
import { liveMix, mixFields } from './instrument-mix.mjs'
import { readGameOptions, saveGameOptions } from './game-options.mjs'
import { setupHost } from './game-setup.mjs'
import { audioGroups } from '../core/game-media.mjs'
import { openStock } from './stock.mjs'
import { migratePreferences } from './preferences.mjs'
import { createUpdater } from './updates.mjs'
import { SongLinks, describeLinks, linkedSong, localRecording, loaderAt, preview } from './recordings.mjs'
const here = path.dirname(fileURLToPath(import.meta.url))
const smoke = process.argv.includes('--smoke')
if (smoke)
  setTimeout(
    () => {
      console.error('Desktop self-test timed out.')
      app.exit(1)
    },
    (process.env.FEEDFORGE_TEST_LIBRARY || process.env.FEEDFORGE_TEST_MIX_GAME) ? 120000 : 30000,
  ).unref()
app.setName('FeedForge Stage Tour')
app.setPath(
  'userData',
  path.join(app.getPath('appData'), smoke ? 'FeedForge Stage Tour QA' : 'FeedForge Stage Tour'),
)
const gamePlatform = process.platform === 'win32' && process.arch === 'x64'
if (gamePlatform) app.setAppUserModelId('org.feedforge.stagetour')
let window,
  source,
  assets = new Map(),
  job,
  dirty = false,
  lastOutput
const getAssets = () => ({
  audio: [...assets.keys()].filter((n) => sound.test(n)),
  cover: [...assets.keys()].find((n) => art.test(n)),
})
// Finder sends open-file. Windows and Linux pass the downloaded file on the command line.
const downloadedSongs = []
function queueDownloads(files) {
  for (const file of files) {
    if (path.isAbsolute(file) && /\.(zip|ffstage)$/i.test(file) && !downloadedSongs.includes(file))
      downloadedSongs.push(file)
  }
  if (window && !window.isDestroyed()) {
    window.webContents.send('downloadedSongs', downloadedSongs.length)
    if (window.isMinimized()) window.restore()
    window.focus()
  }
}
app.on('open-file', (event, file) => {
  event.preventDefault()
  queueDownloads([file])
})
if (!smoke && !app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', (_event, argv) => queueDownloads(argv))
queueDownloads(process.argv.slice(1))
const pick = async (title, extensions, options = {}) => {
  const { filePaths } = await dialog.showOpenDialog(window, {
    title,
    properties: ['openFile'],
    filters: [{ name: title, extensions }],
    ...options,
  })
  return filePaths[0]
}
const librarySettings = path.join(app.getPath('userData'), 'library.json')
async function openLocal(file) {
  if (path.extname(file).toLowerCase() !== '.psarc') return openSong(file)
  const prefs = path.join(app.getPath('userData'), 'rocksmith-converter.json')
  let converterPath = await fs
    .readFile(prefs, 'utf8')
    .then(JSON.parse)
    .catch(() => null)
  try {
    return await openSong(file, { converterPath })
  } catch (e) {
    if (e.code !== 'FEEDFORGE_CONVERTER_MISSING') throw e
    converterPath = await pick("Locate FeedForge's psarc2feedpak.exe", ['exe'])
    if (!converterPath || path.basename(converterPath).toLowerCase() !== 'psarc2feedpak.exe') throw e
    const result = await openSong(file, { converterPath })
    await fs.writeFile(prefs, JSON.stringify(converterPath))
    return result
  }
}
const projectDir = path.join(
  smoke ? app.getPath('userData') : app.getPath('documents'),
  'FeedForge Stage Tour',
  'Projects',
)
const links = new SongLinks(app.getPath('userData'))
let activeId
const gamePreference = path.join(app.getPath('userData'), 'game-folder.json')
const batchPreference = path.join(app.getPath('userData'), 'batch-folder.json')
const readSetting = (f) =>
  fs
    .readFile(f, 'utf8')
    .then(JSON.parse)
    .catch(() => null)
let batchPlan = [],
  batchTarget,
  batchPending,
  batchActive = false,
  batchWorking = false
let installations
const detect = () => (installations ??= detectGames())
async function gameDestination() {
  if (!gamePlatform) return null
  const saved = await readSetting(gamePreference)
  const previous = (await readSetting(librarySettings))?.path
  const root =
    previous &&
    (path.basename(previous).toLowerCase() === 'songs.pac'
      ? path.resolve(path.dirname(previous), '../..')
      : previous)
  for (const p of [saved, library?.root, root])
    if (p) {
      const g = await loaderAt(p)
      if (g) return g
    }
  const found = await detect()
  return found.length === 1 ? loaderAt(found[0].root) : null
}
async function chooseGame() {
  if (!gamePlatform) throw Error("Game integration requires Stage Tour on Windows x64.")
  if (batchActive) throw Error('Finish the current batch first.')
  let p
  const found = await detect()
  if (found.length) {
    const options = found.map((g) => g.root)
    const choice = await dialog.showMessageBox(window, {
      type: 'question',
      message: 'Choose your Stage Tour installation',
      buttons: [...options, 'Browse…', 'Cancel'],
      cancelId: options.length + 1,
    })
    if (choice.response === options.length + 1) return
    p = options[choice.response]
  }
  p ??= await pick('Choose the Stage Tour installation folder', [], {
    filters: [],
    properties: ['openDirectory'],
  })
  if (!p) return
  const g = await loaderAt(p)
  if (!g) throw Error('Choose the installation folder containing StageTour.exe or ProjectRebirth.exe.')
  await fs.writeFile(gamePreference, JSON.stringify(p))
  return g
}
async function requireClosedGame(root, runningMessage = 'Close Stage Tour and try again.') {
  if (process.platform !== 'win32') return
  const { stdout } = await promisify(execFile)(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "Get-Process -Name 'StageTour','ProjectRebirth' -ErrorAction SilentlyContinue | ForEach-Object { $_.Path }; exit 0",
    ],
    { windowsHide: true, timeout: 15000 },
  )
  const game = path.resolve(root).toLowerCase()
  if (stdout.split(/\r?\n/).some((line) => line.trim() && path.dirname(line.trim()).toLowerCase() === game))
    throw Error(runningMessage)
}
async function removeGameSupport() {
  const target = await gameDestination()
  if (!target) throw Error('Choose the Stage Tour game folder first.')
  const answer = await dialog.showMessageBox(window, {
    type: 'question',
    buttons: ['Keep game tools', 'Remove game tools'],
    cancelId: 0,
    message: 'Remove the FeedForge game tools from this game?',
    detail: 'Your converted song folders and the shared playback runtime will stay on disk.',
  })
  if (answer.response !== 1) return
  await requireClosedGame(target.root)
  await fs.rm(path.join(target.root, 'BepInEx', 'plugins', 'FeedForge.StageTour.dll'), { force: true })
}
async function installGameSupport() {
  const target = await gameDestination()
  if (!target) throw Error('Choose the Stage Tour game folder first.')
  const root = target.root,
    core = path.join(root, 'BepInEx', 'core', 'BepInEx.Unity.IL2CPP.dll')
  await requireClosedGame(root)
  const hasRuntime = (await fs.stat(core).catch(() => null))?.isFile()
  const choice = await dialog.showMessageBox(window, {
    type: 'question',
    buttons: [hasRuntime ? 'Set up playback' : 'Download and set up', 'Cancel'],
    cancelId: 1,
    message: 'Install the Stage Tour game tools?',
    detail: hasRuntime
      ? 'FeedForge will install its playback plugin in your existing BepInEx installation at ' + root + '.'
      : 'FeedForge will download and verify the 33 MiB Windows x64 BepInEx runtime and install playback support in ' + root + '.',
  })
  if (choice.response !== 0) return
  if (!hasRuntime) await setupHost(root)
  const file = app.isPackaged
    ? path.join(process.resourcesPath, 'FeedForge.StageTour.dll')
    : path.join(here, '../resources/windows-x64/FeedForge.StageTour.dll')
  const dir = path.join(root, 'BepInEx', 'plugins')
  await fs.mkdir(dir, { recursive: true })
  const targetFile = path.join(dir, 'FeedForge.StageTour.dll'),
    tmp = targetFile + '.' + process.pid + '.tmp'
  try {
    await fs.copyFile(file, tmp)
    await fs.rename(tmp, targetFile)
  } finally {
    await fs.rm(tmp, { force: true })
  }
  await fs.mkdir(target.folder, { recursive: true })
  return targetFile
}
async function locations() {
  const loader = await gameDestination()
  if (loader?.installed) {
    const file = app.isPackaged
      ? path.join(process.resourcesPath, 'FeedForge.StageTour.dll')
      : path.join(here, '../resources/windows-x64/FeedForge.StageTour.dll')
    const current = await fs
      .readFile(path.join(loader.root, 'BepInEx', 'plugins', 'FeedForge.StageTour.dll'))
      .catch(() => null)
    loader.installed = current?.equals(await fs.readFile(file)) ?? false
    loader.updateAvailable = !!current && !loader.installed
  }
  return { projectDir, loader, exportDir: await readSetting(batchPreference) }
}
async function gameTools() {
  const { loader } = await locations()
  if (!loader) return { loader: null }
  const { file, exists, values } = await readGameOptions(loader.root)
  return { loader, file, exists, values }
}
async function launchGame(expectedRoot) {
  const target = await gameDestination()
  if (!target || target.root !== expectedRoot) throw Error('Select your Stage Tour installation first.')
  await requireClosedGame(target.root, 'Stage Tour is already running.')
  for (const name of ['StageTour.exe', 'ProjectRebirth.exe']) {
    const file = path.join(target.root, name)
    if (!(await fs.stat(file).catch(() => null))?.isFile()) continue
    const child = spawn(file, [], { cwd: target.root, detached: true, stdio: 'ignore' })
    await once(child, 'spawn')
    child.unref()
    return
  }
  throw Error('The game executable is missing from this installation.')
}
async function writeGameTools(root, changes, expected) {
  const { loader } = await locations()
  if (loader?.root !== root || !loader?.installed) throw Error('Select the game folder and install the current game tools first.')
  await requireClosedGame(root)
  await saveGameOptions(root, changes, expected)
  return gameTools()
}
async function instrumentMix(root, changes = {}, requireLive = false) {
  const { loader } = await locations()
  if (loader?.root !== root || !loader?.installed) throw Error('Install the current game tools in the selected game first.')
  const connected = await liveMix(root, changes, requireLive)
  if (connected) return { values: connected, live: true }
  if (requireLive) throw Error("Stage Tour disconnected. Check the mixer before making another change.")
  if (Object.keys(changes).length) {
    await requireClosedGame(root, 'Stage Tour is running but its mixer has not connected. Wait for the main menu or update Game tools with the game closed.')
    const { values } = await readGameOptions(root)
    await saveGameOptions(root, changes, values)
  }
  const { values } = await readGameOptions(root)
  return { values: Object.fromEntries(mixFields.map(f => [f.key,values[f.key]])), live: false }
}
async function showGameConfig(root) {
  const state = await gameTools()
  if (!state.loader || state.loader.root !== root) throw Error('The selected game folder changed.')
  if (!state.exists) await writeGameTools(root, {}, {})
  shell.showItemInFolder(state.file)
}
async function batchFolder() {
  if (batchActive) throw Error('Finish the current batch first.')
  const p = await pick('Choose converted song destination', [], {
    filters: [],
    properties: ['openDirectory', 'createDirectory'],
  })
  if (p) await fs.writeFile(batchPreference, JSON.stringify(p))
  return p
}
async function batchSources(kind, excluded) {
  if (batchActive) throw Error('Finish the current batch first.')
  const folder = kind === 'folder'
  const { filePaths } = await dialog.showOpenDialog(window, {
    title: folder ? 'Choose a folder of songs' : 'Choose songs to convert',
    properties: folder ? ['openDirectory'] : ['openFile', 'multiSelections'],
    filters: folder ? [] : [{ name: 'Charts and song packages', extensions: inputExtensions }],
  })
  if (!filePaths.length) return
  const data = await discover(filePaths, excluded)
  batchPlan = data.files
  return {
    files: data.files,
    warnings: data.warnings,
    source: folder ? filePaths[0] : filePaths.length + ' selected files',
  }
}
async function startBatch(mode, expected) {
  if (batchActive || !batchPlan.length) throw Error('Select songs before starting a batch.')
  const dir = mode === 'game' ? (await gameDestination())?.folder : await readSetting(batchPreference)
  if (!dir || dir !== expected) throw Error('The destination changed. Review the folder and try again.')
  await fs.mkdir(dir, { recursive: true })
  batchTarget = dir
  batchPending = null
  batchActive = true
}
async function convertBatchItem(index, padded) {
  if (!batchActive || batchWorking || !Number.isInteger(index) || !batchPlan[index])
    throw Error('Invalid batch item.')
  batchWorking = true
  try {
    let item
    if (padded) {
      if (batchPending?.index !== index) throw Error('Select the batch source again.')
      item = batchPending.item
    } else item = await prepareFile(batchPlan[index], batchTarget, openLocal)
    batchPending = null
    if (item.status) return item
    if (!padded) {
      const delay = Number(item.source.song.meta.delay)
      const groups = audioGroups(item.assets, delay, !Number(item.source.song.meta.song_length))
      if (groups.length) {
        batchPending = { item, index }
        return { delay: Math.max(0, -delay), groups }
      }
    }
    return await installPrepared(item, batchTarget, padded)
  } catch (e) {
    return { status: 'needs attention', detail: e.message }
  } finally {
    batchWorking = false
  }
}
function endBatch() {
  if (!batchWorking) {
    batchActive = false
    batchPending = null
  }
}
async function revealDestination(mode) {
  const dir = mode === 'game' ? (await gameDestination())?.folder : await readSetting(batchPreference)
  if (dir && (await fs.stat(dir).catch(() => null))?.isDirectory()) {
    const error = await shell.openPath(dir)
    if (error) throw Error(error)
  } else throw Error('This folder will be created on the first export.')
}
async function linkFile(index, slot, remove = false) {
  const entry = library?.entries[index]
  if (!entry || entry.file || !['chart', 'recording'].includes(slot)) throw Error('Select a game song first.')
  const audio = slot === 'recording'
  const file = remove
    ? null
    : await pick(
        audio ? 'Choose a full recording' : 'Choose a local chart or song project',
        audio ? ['wav', 'ogg', 'opus', 'mp3', 'flac'] : chartExtensions,
      )
  if (!file && !remove) return
  if (file && !audio) await openLocal(file)
  return links.set(entry.id, { [slot]: file })
}
async function recording(index) {
  const entry = library?.entries[index]
  if (!entry || entry.file) throw Error('Choose a game song first.')
  return localRecording((await links.read()).get(entry.id)?.recording)
}
let library, pendingChart
const chartExtensions = [
  'ffstage',
  'ini',
  'chart',
  'mid',
  'sng',
  'zip',
  'stct',
  'stsg',
  'bin',
  'dat',
  'gp5',
  'psarc',
  'feedpak',
]
async function browse(mode = 'last') {
  let selected
  if (mode === 'folder')
    selected = await pick('Select Stage Tour or a song library', [], {
      filters: [],
      properties: ['openDirectory'],
    })
  else if (mode === 'pac') selected = await pick('Select songs.pac', ['pac'])
  else if (smoke) selected = process.env.FEEDFORGE_TEST_LIBRARY
  else
    selected = await fs
      .readFile(librarySettings, 'utf8')
      .then((s) => JSON.parse(s).path)
      .catch(() => null)
  if (!selected && mode !== 'folder' && mode !== 'pac') selected = (await gameDestination())?.root
  return loadLibrary(selected, mode !== 'last')
}
async function loadLibrary(selected, remember) {
  if (!selected) return null
  const result = await catalogAt(selected)
  if (!smoke && remember) await fs.writeFile(librarySettings, JSON.stringify({ path: selected }))
  library = result
  const saved = await links.read()
  return {
    label: result.label,
    version: result.version,
    packageInfo: result.packageInfo,
    ...(await locations()),
    entries: result.entries.map(({ file, ...entry }, index) => ({
      ...entry,
      index,
      editable: !!file,
      stock: !!result.root && !!entry.sections,
      links: file ? {} : describeLinks(saved.get(entry.id)),
    })),
  }
}
async function begin(kind) {
  let song
  let id
  let downloaded = false
  if (kind === 'startup') kind = downloadedSongs.length ? 'download' : 'demo'
  if (Number.isInteger(kind?.stock)) {
    const entry = library?.entries[kind.stock]
    const binary = app.isPackaged
      ? path.join(process.resourcesPath, 'StockReader.exe')
      : path.join(here, '..', 'dist-native', 'StockReader.exe')
    const result = await openStock(entry, library?.root, binary)
    source = result.source
    assets = result.assets
    song = source.song
    id = entry.id
  } else if (Number.isInteger(kind?.linked)) {
    const entry = library?.entries[kind.linked]
    if (!entry || entry.file) throw Error('Choose a game song first.')
    const result = await linkedSong(entry, (await links.read()).get(entry.id), kind.project, openLocal)
    source = result.source
    assets = result.assets
    song = source.song
    id = entry.id
  } else if (kind === 'open' || kind === 'download' || kind === 'selected' || Number.isInteger(kind?.index)) {
    const entry = library?.entries[kind?.index]
    let file
    if (kind === 'open' || kind === 'download') {
      pendingChart = undefined
      if (kind === 'download') {
        file = downloadedSongs.shift()
        window.webContents.send('downloadedSongs', downloadedSongs.length)
      } else file = await pick('Open a song or Stage Tour library', [], {
        filters: [
          { name: 'Songs and Stage Tour libraries', extensions: ['pac', ...chartExtensions] },
          { name: 'Stage Tour library', extensions: ['pac'] },
          { name: 'Charts and song projects', extensions: chartExtensions },
        ],
      })
      if (!file) return
      if (path.extname(file).toLowerCase() === '.pac') return { library: await loadLibrary(file, true) }
      if (dirty) {
        pendingChart = { file, downloaded: kind === 'download' }
        return { confirm: true }
      }
    } else if (kind === 'selected') {
      file = pendingChart?.file
      downloaded = Boolean(pendingChart?.downloaded)
      pendingChart = undefined
    } else file = entry?.file ?? (await pick('Open a local chart for this song', chartExtensions))
    if (!file) return
    downloaded ||= kind === 'download' || path.extname(file).toLowerCase() === '.ffstage'
    if (entry?.file) {
      const project = path.join(path.dirname(entry.file), '.feedforge-project.zip')
      if ((await fs.lstat(project).catch(() => null))?.isFile()) file = project
    }
    const result = await openLocal(file)
    source = result.source
    assets = result.assets
    song = source.song
    if (entry && !entry.file && song.meta.name === 'Untitled song') {
      song.meta.name = entry.name
      song.meta.artist = entry.artist
    }
  } else if (kind === 'demo') {
    const demo = exercise()
    source = null
    song = demo.song
    assets = demo.assets
    assets.set('album.png', await fs.readFile(path.join(here, 'cover.png')))
  } else {
    source = null
    assets = new Map()
    const entry = library?.entries[kind?.template]
    id = entry?.id
    song = blank(entry?.name)
    if (entry) song.meta.artist = entry.artist
  }
  if (song.format === 'chart' && !source?.native) song = { ...song, techniques: getTechniques(source?.extra) }
  if (song.format === 'mid') song = { ...song, midiFrets: midiFrets(source) }
  if (source?.native) song = { ...song, nativeTempos: song.tempos }
  activeId = id
  dirty = false
  return {
    song,
    downloaded,
    demo: kind === 'demo',
    ...getAssets(),
    canSplit: Boolean(interpreter()),
    native: !!source?.native,
    warnings: source?.warnings,
  }
}
async function attach(slot, remove = false) {
  const cover = slot === 'album'
  if (!cover && !sound.test(slot + '.wav')) throw Error('Unknown stem.')
  let replacement
  if (!remove) {
    const file = await pick(
      cover ? 'Choose cover art' : 'Choose audio',
      cover ? ['jpg', 'jpeg', 'png'] : ['ogg', 'opus', 'wav', 'mp3', 'flac'],
    )
    if (!file) return
    const name = slot + path.extname(file).toLowerCase()
    if (!(cover ? art : sound).test(name) || (await fs.stat(file)).size > 512 * 1024 * 1024)
      throw Error('Unsupported file or file too large.')
    replacement = [name, await fs.readFile(file)]
  }
  for (const key of assets.keys()) {
    if (cover ? art.test(key) : key.split('.')[0] === slot || (slot === 'song' && key.startsWith('backing.')))
      assets.delete(key)
  }
  if (replacement) assets.set(...replacement)
  dirty = true
  return getAssets()
}
async function separate() {
  const { audio } = getAssets()
  if (audio.length !== 1 || job) throw Error('Start with a single mix.')
  if (
    (
      await dialog.showMessageBox(window, {
        type: 'question',
        buttons: ['Separate', 'Cancel'],
        cancelId: 1,
        message: 'Split into six stems?',
        detail:
          'Demucs runs locally. The first run may download model weights. The original file stays on disk. Your project mix will be replaced with six stems.',
      })
    ).response !== 0
  )
    return
  job = new AbortController()
  try {
    const stems = await split(audio[0], assets.get(audio[0]), job.signal)
    assets.delete(audio[0])
    for (const entry of stems) assets.set(...entry)
    dirty = true
    return getAssets()
  } finally {
    job = null
  }
}
async function save(song, mode, padded) {
  const draft = mode === 'save',
    name = title(song.meta)
  const input = withTechniques(song, source)
  const { files, warnings = [] } =
    (mode === 'game' || mode === 'transfer')
      ? gameBundle(song, input, assets, padded)
      : mode === 'native' || (draft && source?.native)
        ? nativeBundle(song, input, assets, draft, padded)
        : { files: bundle(song, input, assets, draft, padded) }
  if (
    warnings.length &&
    (
      await dialog.showMessageBox(window, {
        type: 'warning',
        buttons: ['Continue', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        message: 'Review conversion limits',
        detail: warnings.join('\n'),
      })
    ).response !== 0
  )
    return
  if (draft || mode === 'zip' || mode === 'community') {
    if (draft) await fs.mkdir(projectDir, { recursive: true })
    const { filePath } = await dialog.showSaveDialog(window, {
      title: draft ? 'Save editable song archive' : 'Export Stage Tour song ZIP',
      defaultPath: draft ? path.join(projectDir, name + ' - project.zip') : name + '.zip',
      filters: [{ name: draft ? 'Editable song ZIP' : 'Stage Tour song ZIP', extensions: ['zip'] }],
    })
    if (!filePath) return
    try {
      lastOutput = await saveZip(filePath, files)
      if (draft && activeId) await links.set(activeId, { project: lastOutput })
    } catch (e) {
      if (e.code === 'EEXIST') throw Error('Choose a new archive name. Existing files are protected.')
      throw e
    }
  } else {
    const game = mode === 'game'
    let parent
    if (game) {
      let { loader } = await locations()
      if (!loader) {
        if (!(await chooseGame())) return
        loader = (await locations()).loader
      }
      if (!loader) throw Error('The selected Stage Tour installation is no longer available.')
      if (!loader.installed && !(await installGameSupport())) return
      parent = loader.folder
      await fs.mkdir(parent, { recursive: true })
    } else
      parent = await pick('Choose the parent folder', [], {
        properties: ['openDirectory', 'createDirectory'],
        filters: [],
      })
    if (!parent) return
    if (game) {
      const draftFiles = source?.native
        ? nativeBundle(song, input, assets, true).files
        : bundle(song, input, assets, true)
      const output = await installEditorSong(parent, name, files, draftFiles, async (folder) => {
        const choice = await dialog.showMessageBox(window, {
          type: 'question',
          buttons: ['Update song', 'Cancel'],
          cancelId: 1,
          message: 'Update the installed copy of ' + song.meta.name + '?',
          detail: folder + '\nEarlier versions are kept in the installed song folder.',
        })
        return choice.response === 0
      })
      if (!output) return
      lastOutput = output
    } else lastOutput = await exportFolder(parent, name, files)
  }
  dirty = false
  return lastOutput
}
app
  .whenReady()
  .then(async () => {
    if (!smoke) await migratePreferences(app.getPath('appData'))
    window = new BrowserWindow({
      width: 1490,
      height: 940,
      minWidth: 1080,
      minHeight: 720,
      show: false,
      backgroundColor: '#101113',
      icon: path.join(here, 'icon.png'),
      webPreferences: {
        offscreen: smoke,
        backgroundThrottling: !smoke,
        preload: path.join(here, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    window.setMenu(null)
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', (e) => e.preventDefault())
    window.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    window.on('close', (e) => {
      if (
        !smoke &&
        (dirty || job || batchActive) &&
        dialog.showMessageBoxSync(window, {
          buttons: ['Keep editing', 'Discard and close'],
          defaultId: 0,
          cancelId: 0,
          message: 'Discard unsaved work and close?',
        }) === 0
      ) {
        e.preventDefault()
        return
      }
      job?.abort()
    })
    const destinations = new Map([
      ['hub', 'https://feedforge.org/'],
      ['discord', 'https://discord.gg/9cUe6cacQN'],
      ['support', 'https://ko-fi.com/feedforge'],
      ['paths', 'https://st.rhythmmoth.lol/'],
    ])
    function external(key) {
      const url = destinations.get(key)
      if (!url) throw Error('Unknown destination.')
      if (smoke) return url
      return shell.openExternal(url)
    }
    const updater = createUpdater(app, window, () => dirty || Boolean(job) || batchActive, smoke)
    window.on('closed', updater.cancelUpdate)
    const api = {
      ...updater,
      gameGroups: (delay) => audioGroups(assets, Number(delay)),
      browse,
      locations,
      installGameSupport,
      removeGameSupport,
      gameTools,
      launchGame,
      writeGameTools,
      instrumentMix,
      showGameConfig,
      chooseGame,
      batchFolder,
      batchSources,
      startBatch,
      convertBatchItem,
      endBatch,
      revealDestination,
      linkFile,
      recording,
      preview: (id) => preview(id),
      reference,
      external,
      begin,
      attach,
      save,
      separate,
      bytes: (name) => assets.get(name),
      cancel: () => job?.abort(),
      reveal: () => {
        if (lastOutput) shell.showItemInFolder(lastOutput)
      },
    }
    for (const [name, fn] of Object.entries(api))
      ipcMain.handle(name, (e, ...args) => {
        if (e.senderFrame !== window.webContents.mainFrame) throw Error('Invalid frame.')
        return fn(...args)
      })
    ipcMain.on('dirty', () => {
      dirty = true
    })
    app.on('window-all-closed', () => app.quit())
    await window.loadFile(path.join(here, '../dist/index.html'))
    if (smoke) {
      const { run } = await import('./smoke.mjs')
      try {
        if (process.env.FEEDFORGE_CAPTURE_GUIDE) {
          const { captureGuide } = await import('./guide-check.mjs')
          await captureGuide(window, process.env.FEEDFORGE_CAPTURE_GUIDE)
        } else await run(window, !app.isPackaged)
        console.log('Desktop checks passed.')
        app.exit(0)
      } catch (e) {
        console.error(e)
        app.exit(1)
      }
    } else window.show()
  })
  .catch((e) => {
    console.error(e)
    app.exit(1)
  })
