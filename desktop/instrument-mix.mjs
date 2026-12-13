import net from 'node:net'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { gameOptions } from '../core/game-options.mjs'

export const mixFields = gameOptions.filter((field) => field.section === 'Mix')

export function mixRequest(changes) {
  const data = Buffer.alloc(5)
  for (const [key, value] of Object.entries(changes)) {
    const index = mixFields.findIndex((field) => field.key === key)
    if (index < 0 || !Number.isInteger(value) || value < 0 || value > 100)
      throw Error('Invalid instrument level: ' + key)
    data[0] |= 1 << index
    data[index + 1] = value
  }
  return data
}

export async function liveMix(root, changes, wasConnected = false) {
  const request = mixRequest(changes)
  if (process.platform !== 'win32') return fileMix(root, request)
  const id = createHash('sha256').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 24)
  const address = path.win32.join('//./pipe/', 'feedforge-stage-mix-' + id)
  for (let attempt = 0; ; attempt++) {
    try {
      return await exchange(address, request)
    } catch (e) {
      if (e.code === 'ENOENT' && (!wasConnected || attempt === 3)) return null
      if (!['ENOENT', 'EBUSY'].includes(e.code) || attempt === 3) throw e
      await wait(50)
    }
  }
}

// A Wine named pipe is not visible to the host editor. Use the shared game
// directory and match replies to a single request, even across restarts.
export async function pluginActive(root) {
  const file = path.join(root, 'FeedForge', '.mix-active')
  const status = await fs.stat(file).catch(() => null)
  return !!status && Math.abs(Date.now() - status.mtimeMs) < 12000
}

export async function fileMix(root, request) {
  if (!(await pluginActive(root))) return null
  const dir = path.join(root, 'FeedForge')
  const token = randomBytes(16)
  const tmp = path.join(dir, '.mix-' + token.toString('hex'))
  await fs.writeFile(tmp, Buffer.concat([token, request]), { flag: 'wx' })
  try {
    await fs.rename(tmp, path.join(dir, '.mix-request'))
    for (let i = 0; i < 100; i++) {
      await wait(40)
      const reply = await fs.readFile(path.join(dir, '.mix-reply')).catch(() => null)
      if (reply?.length !== 20 || !token.equals(reply.subarray(0, 16))) continue
      if (reply.subarray(16).some((v) => v > 100)) throw Error('Invalid mixer level.')
      return Object.fromEntries(mixFields.map((f, i) => [f.key, reply[16 + i]]))
    }
    throw Error('Stage Tour did not answer. Check the F9 menu.')
  } finally {
    await fs.rm(tmp, { force: true })
  }
}

function exchange(address, request) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(address)
    const reply = Buffer.alloc(4)
    let length = 0
    socket.setTimeout(5000, () => socket.destroy(Error('Stage Tour did not answer the mixer.')))
    socket.once('connect', () => socket.write(request))
    socket.on('data', (chunk) => {
      if (length + chunk.length > 4) return socket.destroy(Error('Invalid mixer reply.'))
      chunk.copy(reply, length)
      length += chunk.length
      if (length === 4) {
        if (reply.some((v) => v > 100)) return socket.destroy(Error('Invalid mixer level.'))
        resolve(Object.fromEntries(mixFields.map((f, i) => [f.key, reply[i]])))
        socket.destroy()
      }
    })
    socket.once('error', reject)
    socket.once('close', () => {
      if (length !== 4) reject(Error('Stage Tour closed the mixer connection.'))
    })
  })
}
