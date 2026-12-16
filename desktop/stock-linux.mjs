import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'

const targets = ['libAssetLoading.so', 'libfmod.so']
const symbols = [
  [
    'OpenPackageFile',
    'ClosePackageFile',
    'DecryptFresh',
    'FreeAsset',
    'InitReencryptionStream',
    'ReadReencryption',
    'CloseReencryption',
  ],
  ['FMOD_System_Create', 'FMOD_System_CreateSound', 'FMOD_Sound_Lock', 'FMOD_Sound_Unlock'],
]
const maxLibrary = 64 * 1024 * 1024

function elf64(header) {
  return (
    header.length >= 20 &&
    header.readUInt32BE(0) === 0x7f454c46 &&
    header[4] === 2 &&
    header[5] === 1 &&
    header.readUInt16LE(18) === 62
  )
}

async function binary(file) {
  const handle = await fs.open(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK).catch(() => null)
  if (!handle) return false
  try {
    if (!(await handle.stat()).isFile()) return false
    const header = Buffer.alloc(20)
    return (await handle.read(header, 0, header.length, 0)).bytesRead === header.length && elf64(header)
  } finally {
    await handle.close()
  }
}

// Library browsing reads only headers. Never load game code in Electron.
export async function inspectLinuxGame(root) {
  if (!(await binary(path.join(root, 'StageTour'))) && !(await binary(path.join(root, 'StageTour.x86_64'))))
    return
  const data = path.join(root, 'StageTour_Data')
  if (!(await fs.stat(path.join(data, 'resources.assets')).catch(() => null))?.isFile())
    return {
      issue: 'Native Linux · Missing StageTour_Data/resources.assets. Verify the installation in Steam.',
    }
  const plugins = path.join(data, 'Plugins')
  const folders = [path.join(plugins, 'x86_64'), plugins]
  const candidates = []
  for (const folder of folders) {
    const names = await fs.readdir(folder).catch(() => [])
    for (const name of names) candidates.push(path.join(folder, name))
  }
  async function find(pattern) {
    const files = candidates.filter((file) => pattern.test(path.basename(file)))
    for (const file of files.slice(0, 10)) if (await binary(file)) return file
  }
  const reader = await find(/^(lib)?assetloading\.so(?:\.\d+)*$/i)
  const audio = (await find(/^libfmodL?\.so(?:\.\d+)*$/i)) ?? (await find(/^libfmodstudioL?\.so(?:\.\d+)*$/i))
  if (reader && audio) return { libraries: [reader, audio] }
  const missing = [!reader && 'AssetLoading', !audio && 'FMOD'].filter(Boolean).join(' and ')
  return {
    issue:
      'Native Linux · Could not find x64 ' +
      missing +
      ' in StageTour_Data/Plugins. Verify the game files in Steam.',
  }
}

// Take a private snapshot before asking for trust. The helper loads only
// these bytes, even if Steam updates the installation while the dialog is up.
export async function stageLibraries(files, dir) {
  const hash = createHash('sha256')
  for (const [i, target] of targets.entries()) {
    const input = await fs.open(files[i], fs.constants.O_RDONLY | fs.constants.O_NONBLOCK)
    try {
      const stat = await input.stat()
      const size = stat.size
      if (!stat.isFile() || size < 20 || size > maxLibrary)
        throw Error('Unsupported Linux game library size.')
      const contents = Buffer.alloc(size)
      const { bytesRead } = await input.read(contents, 0, size, 0)
      if (bytesRead !== size || !elf64(contents) || contents.readUInt16LE(16) !== 3)
        throw Error('Invalid Linux x64 game library.')
      // Reject incompatible builds before asking to run anything. The helper
      // resolves the actual functions when it opens the approved libraries.
      const missing = symbols[i].find((name) => !contents.includes(name + '\0'))
      if (missing)
        throw Error('Unsupported Linux game build. ' + path.basename(files[i]) + ' lacks ' + missing + '.')
      hash.update(createHash('sha256').update(contents).digest())
      await fs.writeFile(path.join(dir, target), contents, { flag: 'wx', mode: 0o600 })
    } finally {
      await input.close()
    }
  }
  return hash.digest('hex')
}
