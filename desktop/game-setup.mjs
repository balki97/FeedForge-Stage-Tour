import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import yauzl from 'yauzl'

const url =
  'https://builds.bepinex.dev/projects/bepinex_be/793/BepInEx-Unity.IL2CPP-win-x64-6.0.0-be.793%2Bdbc82f0.zip'
const digest = '5b63d7d0e92a2448ccd13b738ff95ff1cc1026c6d718555d4df8e6c824953ac4'
const size = 34339235
export async function setupHost(root, request = fetch) {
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
    staged.sort(
      (a, b) => Number(path.basename(a[1]) === 'winhttp.dll') - Number(path.basename(b[1]) === 'winhttp.dll'),
    )
    for (const [file, target] of staged) {
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.copyFile(file, target, fs.constants.COPYFILE_EXCL)
    }
  } finally {
    await fs.rm(temp, { recursive: true, force: true })
  }
}
