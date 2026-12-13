import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import yauzl from 'yauzl'

const hosts = {
  win: { size: 34339235, digest: '5b63d7d0e92a2448ccd13b738ff95ff1cc1026c6d718555d4df8e6c824953ac4' },
  linux: { size: 33136088, digest: '0fce7375836e5383b7927807679fdbefc7bf88ed2073ef83a0f8d086cadbafed' },
}
const exists = async (file) => (await fs.stat(file).catch(() => null))?.isFile()
export function pluginFile(root) {
  return path.join(root, 'BepInEx', 'plugins', 'FeedForge.StageTour.dll')
}

export async function hostStatus({ root, mode }) {
  const linux = mode === 'linux'
  const has = (name) => exists(path.join(root, name))
  const core = await has('BepInEx/core/BepInEx.Unity.IL2CPP.dll')
  const foreign = await has(linux ? 'dotnet/coreclr.dll' : 'dotnet/libcoreclr.so')
  const local = await has(linux ? 'dotnet/libcoreclr.so' : 'dotnet/coreclr.dll')
  if (foreign && !local)
    return { error: 'This folder contains a runtime for the other game build. Use a separate clean game folder or restore the matching BepInEx runtime. Your plugins were left in place.' }
  if (core && linux && !(await has('run_bepinex.sh')))
    return { error: 'Your Linux BepInEx installation is missing run_bepinex.sh. Restore the launcher before installing FeedForge.' }
  if (core && linux && process.platform === 'linux' &&
      !(await fs.access(path.join(root, 'run_bepinex.sh'), fs.constants.X_OK).then(() => true, () => false)))
    return { error: 'Allow run_bepinex.sh to run as a program in your game folder, then reopen Game tools.' }
  if (!core && (await has('BepInEx/core/BepInEx.dll') || await has('BepInEx/core/BepInEx.Unity.Mono.dll')))
    return { error: 'This game needs BepInEx 6 for Unity IL2CPP. The existing loader was left untouched.' }
  return { ready: !!core }
}

export async function installPlugin(target, file) {
  const dest = pluginFile(target.root)
  await fs.mkdir(path.dirname(dest), { recursive: true })
  const tmp = dest + '.' + process.pid + '.tmp'
  await fs.copyFile(file, tmp, fs.constants.COPYFILE_EXCL)
  try {
    await fs.mkdir(target.folder, { recursive: true })
    if (target.mode !== 'windows')
      await fs.writeFile(path.join(target.root, 'FeedForge', '.unix-editor'), '', { flag: 'a' })
    await fs.rename(tmp, dest)
  } finally {
    await fs.rm(tmp, { force: true })
  }
  return dest
}

export async function setupHost(root, mode, request = fetch, beforeInstall = async () => {}) {
  const host = mode === 'linux' ? 'linux' : 'win'
  const { size, digest } = hosts[host]
  const url = 'https://builds.bepinex.dev/projects/bepinex_be/793/BepInEx-Unity.IL2CPP-' + host + '-x64-6.0.0-be.793%2Bdbc82f0.zip'
  const reply = await request(url, { signal: AbortSignal.timeout(120000) })
  if (!reply.ok) throw Error('Could not download the playback runtime.')
  const chunks = []
  let count = 0
  for await (const chunk of reply.body) {
    count += chunk.length
    if (count > size) throw Error('Unexpected runtime download size.')
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks)
  if (bytes.length !== size || createHash('sha256').update(bytes).digest('hex') !== digest)
    throw Error('Runtime download failed its integrity check.')
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'feedforge-runtime-'))
  const archive = path.join(temp, 'host.zip'),
    staged = []
  try {
    await fs.writeFile(archive, bytes)
    const zip = await yauzl.openPromise(archive)
    try {
      for await (const entry of zip.eachEntry()) {
        if (entry.fileName.endsWith('/') || entry.fileName === 'changelog.txt') continue
        const target = path.resolve(root, entry.fileName)
        if (!target.startsWith(path.resolve(root) + path.sep)) throw Error('Invalid runtime path.')
        const data = []
        for await (const part of await zip.openReadStreamPromise(entry)) data.push(part)
        const contents = Buffer.concat(data)
        const old = await fs.readFile(target).catch((e) => {
          if (e.code !== 'ENOENT') throw e
        })
        if (old) {
          if (!contents.equals(old)) throw Error('An existing runtime file differs: ' + target)
          continue
        }
        const file = path.join(temp, entry.fileName)
        await fs.mkdir(path.dirname(file), { recursive: true })
        await fs.writeFile(file, contents)
        staged.push([file, target])
      }
    } finally {
      zip.close()
    }
    // Activate the host only after the managed runtime has been installed.
    const launcher = host === 'linux' ? 'run_bepinex.sh' : 'winhttp.dll'
    staged.sort((a, b) => Number(path.basename(a[1]) === launcher) - Number(path.basename(b[1]) === launcher))
    await beforeInstall()
    const copied = []
    try {
      for (const [file, target] of staged) {
        await fs.mkdir(path.dirname(target), { recursive: true })
        await fs.copyFile(file, target, fs.constants.COPYFILE_EXCL)
        copied.push(target)
        if (path.basename(target) === 'run_bepinex.sh') await fs.chmod(target, 0o755)
      }
    } catch (e) {
      for (const file of copied.reverse()) await fs.unlink(file).catch(() => {})
      throw e
    }
  } finally {
    await fs.rm(temp, { recursive: true, force: true })
  }
}
