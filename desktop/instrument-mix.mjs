import net from 'node:net'
import path from 'node:path'
import { createHash } from 'node:crypto'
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
