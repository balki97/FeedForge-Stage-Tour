import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { stageLibraries } from './stock-linux.mjs'
import { openSong } from './library.mjs'
import { prepareWine, wineEnv, wineExecutable, windowsData } from './stock-wine.mjs'

const run = promisify(execFile)
const linux = process.platform === 'linux'
const windowsPath = (file) => 'Z:' + file.replaceAll('/', '\\')

export async function openStock(entry, root, executable, { runner, prefix, native, approve } = {}) {
  if ((!linux && process.platform !== 'win32') || !root || !entry?.sections || entry.file)
    throw Error('Open songs.pac from its original game folder to read this song.')
  const data = path.join(root, 'StageTour_Data')
  if (linux && !native) {
    if (!(await windowsData(data))) throw Error('Select the Windows game folder containing StageTour.exe.')
    if (!(await wineExecutable(runner))) throw Error('Install Wine or select a Wine runner in Library.')
  }
  const dir = await fs.mkdtemp(path.join(linux ? '/tmp' : os.tmpdir(), 'feedforge-stage-tour-'))
  try {
    const output = path.join(dir, 'song')
    await fs.mkdir(output)
    const options = { windowsHide: true, timeout: 240000, maxBuffer: 256 * 1024 }
    let command = executable
    let args = [data, entry.id, output]
    if (linux && native) {
      const digest = await stageLibraries(native, dir)
      if (!(await approve(native, digest))) return
      options.cwd = dir
    } else if (linux) {
      await prepareWine(dir, data, executable)
      command = runner
      const local = (name) => windowsPath(path.join(dir, name))
      args = [local('StockReader.exe'), local('data'), entry.id, local('song')]
      options.cwd = dir
      options.env = wineEnv(prefix)
    }
    const { stderr } = await run(command, args, options).catch((error) => {
      if (error.killed) throw Error('Reading the game song timed out. Please try again.')
      const detail = error.stderr
        ?.trim()
        .split(/\r?\n/)
        .find((line) =>
          /^(Unsupported |The |Invalid |Song ID |Could not open package|Game reader unavailable)/.test(line),
        )
      if (native) {
        const reason = error.stderr?.trim().split(/\r?\n/)[0]?.slice(0, 250)
        throw Error(
          'Native Stage Tour reader failed. ' +
            (detail || reason || 'Check the Linux game files and version.'),
        )
      }
      if (linux)
        throw Error(detail || 'The reader could not run. Choose another Wine or GE-Proton runner in Library.')
      throw Error(error.stderr?.trim() || 'The local game reader could not finish.')
    })
    const result = await openSong(path.join(output, 'song.dat'))
    Object.assign(result.source.song.meta, { name: entry.name, artist: entry.artist })
    const warning = stderr.split(/\r?\n/).find((line) => line.startsWith('Opened chart only.'))
    if (warning) result.source.warnings.push(warning)
    return result
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
