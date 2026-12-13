import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { sign, createHash, generateKeyPairSync, constants } from 'node:crypto'
import { downloadRelease, readRelease, checkRelease, replaceAppImage } from '../../desktop/updates.mjs'
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
import { releaseTarget } from '../../desktop/release-target.mjs'
const windows = releaseTarget('win32', 'x64')
const bytes = Buffer.from('installer fixture')
const release = {
  product: 'org.feedforge.stagetour',
  version: '0.10.0',
  notes: 'Four difficulties',
  size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
}
function envelope(fields = {}) {
  const payload = JSON.stringify({ ...release, ...fields })
  return {
    payload,
    signature: sign('sha256', Buffer.from(payload), {
      key: privateKey,
      padding: constants.RSA_PKCS1_PSS_PADDING,
      saltLength: 32,
    }).toString('base64'),
  }
}
test('Signed update, version order, no downgrade, signature and product checks', () => {
  const ok = envelope()
  assert.deepEqual(readRelease(ok, publicKey, '0.9.1', windows), release)
  for (const v of ['0.10.0', '1.0.0']) assert.equal(readRelease(ok, publicKey, v, windows), null)
  for (const data of [
    { ...ok, payload: ok.payload + ' ' },
    envelope({ product: 'FeedBack' }),
    envelope({ notes: '' }),
    envelope({ version: '../exe' }),
    envelope({ version: '1.0.0-beta' }),
  ])
    assert.throws(() => readRelease(data, publicKey, '0.1.0', windows), /verified/)
})
test('Check only requests metadata and handles a missing channel', async () => {
  const urls = []
  await assert.rejects(
    checkRelease('0.2.0', async (url) => {
      urls.push(url)
      return new Response(null, { status: 404 })
    }, windows),
    /public/,
  )
  assert.equal(urls.length, 1)
  assert.ok(urls[0].endsWith('/latest/download/feedforge-stage-tour.json'))
})
test('Only the complete requested installer with the signed hash survives streaming', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-update-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const signal = new AbortController().signal
  const attempts = []
  const get = (body) =>
    downloadRelease(
      release,
      dir,
      signal,
      (p) => attempts.push(p),
      async (url) => {
        assert.equal(
          url,
          'https://github.com/balki97/FeedForge-Stage-Tour/releases/download/v0.10.0/FeedForge-Stage-Tour-Setup-0.10.0.exe',
        )
        return new Response(body)
      }, windows,
    )
  for (const invalid of [bytes.subarray(1), Buffer.alloc(bytes.length), Buffer.alloc(bytes.length + 1)])
    await assert.rejects(get(invalid), /verified/)
  assert.deepEqual(await fs.readdir(dir), [])
  assert.deepEqual(await fs.readFile(await get(bytes)), bytes)
  assert.equal(attempts.at(-1), 100)
})

test('signed platform assets cannot cross update channels', async () => {
  for (const [osName, arch] of [['darwin','arm64'], ['darwin','x64'], ['linux','x64']]) {
    const target = releaseTarget(osName, arch)
    assert.throws(() => readRelease(envelope(), publicKey, '0.0.1', target), /verified/)
    assert.throws(() => readRelease(envelope({target: target.id}), publicKey, '0.0.1', windows), /verified/)
    const info = readRelease(envelope({target: target.id}), publicKey, '0.0.1', target)
    assert.equal(info.target, target.id)
    assert.match(target.filename(info.version), osName === 'linux' ? /AppImage$/ : /dmg$/)
  }
})

test('AppImage replacement is atomic and preserves executable permissions', {skip: process.platform !== 'linux'}, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ff-appimage-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const app = path.join(dir, 'FeedForge.AppImage'), incoming = path.join(dir, 'download')
  await fs.writeFile(app, 'old', {mode: 0o750})
  await assert.rejects(replaceAppImage(incoming, app))
  assert.equal(await fs.readFile(app, 'utf8'), 'old')
  await fs.writeFile(incoming, bytes)
  await replaceAppImage(incoming, app)
  assert.deepEqual(await fs.readFile(app), bytes)
  assert.equal((await fs.stat(app)).mode & 0o777, 0o750)
  assert.equal((await fs.readdir(dir)).length, 2)
})
