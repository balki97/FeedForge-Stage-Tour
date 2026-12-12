import { createHash, constants, verify } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { pipeline } from 'node:stream/promises'
import { constants as fsConstants, createWriteStream } from 'node:fs'
import { releaseTarget } from './release-target.mjs'

const releases = 'https://github.com/balki97/FeedForge-Stage-Tour/releases'
const stable = /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/
const invalid = () => {
  throw Error('This update could not be verified. Your installation has not changed.')
}
export function readRelease(envelope, key, current, target = releaseTarget()) {
  const { payload, signature } = envelope
  if (
    typeof payload !== 'string' ||
    typeof signature !== 'string' ||
    !verify(
      'sha256',
      Buffer.from(payload),
      { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 },
      Buffer.from(signature, 'base64'),
    )
  )
    invalid()
  const info = JSON.parse(payload)
  const { version, size, sha256, notes, product } = info
  if (
    product !== 'org.feedforge.stagetour' ||
    (info.target ?? 'win32-x64') !== target.id ||
    typeof version !== 'string' ||
    !stable.test(version) ||
    !stable.test(current) ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > 512 * 1024 ** 2 ||
    !/^[a-f0-9]{64}$/.test(sha256) ||
    typeof notes !== 'string' ||
    !notes.trim() ||
    notes.length > 16000
  )
    invalid()
  const installed = current.split('.')
  const diff = version
    .split('.')
    .map((n, i) => Number(n) - Number(installed[i]))
    .find((n) => n !== 0)
  return diff > 0 ? info : null
}
export async function checkRelease(current, request = fetch, target = releaseTarget()) {
  const res = await request(releases + '/latest/download/' + target.manifest, {
    signal: AbortSignal.timeout(12000),
    cache: 'no-store',
  })
  if (res.status === 404) throw Error('No public Stage Tour release is available yet.')
  if (!res.ok) throw Error('Could not check GitHub for updates. Try again later.')
  const chunks = []
  let size = 0
  for await (const chunk of res.body) {
    size += chunk.length
    if (size > 128 * 1024) invalid()
    chunks.push(chunk)
  }
  return readRelease(
    JSON.parse(Buffer.concat(chunks).toString()),
    await fs.readFile(new URL('./release-key.pem', import.meta.url)),
    current,
    target,
  )
}
export async function downloadRelease(info, dir, signal, progress, request = fetch, target = releaseTarget()) {
  if ((info.target ?? 'win32-x64') !== target.id || !stable.test(info.version)) invalid()
  const name = target.filename(info.version)
  const res = await request(releases + '/download/v' + info.version + '/' + name, { signal })
  if (!res.ok) throw Error('The update is unavailable. Try again later.')
  await fs.mkdir(dir, { recursive: true })
  const folder = await fs.mkdtemp(path.join(dir, 'download-'))
  const destination = path.join(folder, name)
  try {
    let size = 0,
      last = -1
    const hash = createHash('sha256')
    await pipeline(
      res.body,
      async function* (source) {
        for await (const chunk of source) {
          size += chunk.length
          if (size > info.size) invalid()
          hash.update(chunk)
          const pct = Math.floor((100 * size) / info.size)
          if (pct !== last) progress((last = pct))
          yield chunk
        }
      },
      createWriteStream(destination, { flags: 'wx' }),
      { signal },
    )
    if (size !== info.size || hash.digest('hex') !== info.sha256) invalid()
    return destination
  } catch (err) {
    await fs.rm(folder, { recursive: true, force: true })
    throw err
  }
}
export async function replaceAppImage(verifiedFile, installed) {
  if (!installed || !path.isAbsolute(installed)) throw Error('Launch the installed AppImage to update it.')
  const dest = await fs.realpath(installed)
  const staging = await fs.mkdtemp(path.join(path.dirname(dest), '.feedforge-update-'))
  try {
    const next = path.join(staging, 'FeedForge.AppImage')
    await fs.copyFile(verifiedFile, next, fsConstants.COPYFILE_EXCL)
    await fs.chmod(next, (await fs.stat(dest)).mode & 0o777)
    await fs.rename(next, dest)
  } finally {
    await fs.rm(staging, { recursive: true, force: true })
  }
}
export function createUpdater(app, win, blocked, smoke) {
  let release, checking, download
  const current = app.getVersion()
  const dir = path.join(app.getPath('userData'), 'updates')
  async function checkUpdate() {
    if (smoke || !app.isPackaged) return { current }
    checking ??= checkRelease(current).finally(() => {
      checking = null
    })
    release = await checking
    return { current, release }
  }
  async function installUpdate(version) {
    if (!release || version !== release.version || download || smoke || !app.isPackaged) invalid()
    if (blocked()) throw Error('Save your work and finish any audio jobs before updating.')
    download = new AbortController()
    try {
      const signal = AbortSignal.any([download.signal, AbortSignal.timeout(15 * 60 * 1000)])
      const file = await downloadRelease(release, dir, signal, (p) =>
        win.webContents.send('downloadProgress', p),
      )
      signal.throwIfAborted()
      if (blocked()) throw Error('Save your project before updating.')
      if (process.platform === 'darwin') {
        const { shell } = await import('electron')
        const error = await shell.openPath(file)
        if (error) throw Error(error)
        app.quit()
        return
      }
      if (process.platform === 'linux') {
        await replaceAppImage(file, process.env.APPIMAGE)
        await fs.rm(path.dirname(file), { recursive: true, force: true })
        app.quit()
        return
      }
      const proc = spawn(file, ['--updated', '--force-run', '--currentuser'], {
        detached: true,
        stdio: 'ignore',
        cwd: path.dirname(file),
      })
      await once(proc, 'spawn')
      proc.unref()
      app.quit()
    } finally {
      download = null
    }
  }
  return { checkUpdate, installUpdate, cancelUpdate: () => download?.abort() }
}
