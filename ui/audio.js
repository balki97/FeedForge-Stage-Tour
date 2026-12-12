import { paddedWav } from './wav.js'
import { bars } from '../core/song.mjs'
const ctx = new AudioContext()
const master = ctx.createGain()
master.connect(ctx.destination)
let buffers = [],
  active = [],
  origin = 0,
  speed = 1
let previewTimer
const ringing = new Set()
// Keep preview sounds separate from source stems and exported audio.
function audition(notes, drums, seconds, end, map) {
  const clicks = new Map()
  let i = 0
  const schedule = () => {
    const horizon = Math.min(time() + 0.3, end)
    while (i < notes.length) {
      const note = notes[i]
      const t = map.seconds(note.tick)
      if (t > horizon) break
      i++
      if (t < seconds || t >= end) continue
      const lane = note.lane
      if (!clicks.has(lane)) {
        const sound = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.082), ctx.sampleRate)
        const data = sound.getChannelData(0)
        const freq = drums ? [95, 260, 1100, 540, 340, 440][lane] : [330, 392, 440, 494, 588, 0, 0, 247][lane]
        for (let j = 0; j < data.length; j++) {
          const u = j / ctx.sampleRate
          const wave = drums && lane === 1 ? Math.random() * 2 - 1 : Math.sin(2 * Math.PI * freq * u)
          data[j] = 0.17 * wave * Math.exp(-65 * u)
        }
        clicks.set(lane, sound)
      }
      const source = ctx.createBufferSource()
      source.buffer = clicks.get(lane)
      source.connect(master)
      ringing.add(source)
      source.onended = () => {
        source.disconnect()
        ringing.delete(source)
      }
      source.start(Math.max(ctx.currentTime, origin + t / speed))
    }
    if (i < notes.length && horizon < end) previewTimer = setTimeout(schedule, 100)
  }
  schedule()
}
export function volume(value) {
  master.gain.setTargetAtTime(value, ctx.currentTime, 0.01)
}
export function mix(levels) {
  for (const { key, gain } of buffers) gain.gain.setTargetAtTime(levels[key] ?? 1, ctx.currentTime, 0.008)
}
export async function load(names) {
  stop()
  for (const entry of buffers) entry.gain.disconnect()
  buffers = []
  let length = 0
  const failures = []
  for (const key of names) {
    try {
      const data = await window.studio.bytes(key)
      const buffer = await ctx.decodeAudioData(
        data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
          ? data.buffer
          : data.slice().buffer,
      )
      length = Math.max(length, buffer.duration)
      const gain = ctx.createGain()
      gain.connect(master)
      buffers.push({ key, buffer, gain })
    } catch {
      failures.push(key)
    }
  }
  const peaks = new Float32Array(16000)
  for (const { buffer } of buffers) {
    const samples = buffer.getChannelData(0),
      stride = (length * buffer.sampleRate) / peaks.length
    for (let i = 0; i < samples.length; i += 5) {
      const bin = Math.floor(i / stride)
      peaks[bin] = Math.max(peaks[bin], Math.abs(samples[i]))
    }
  }
  const max = Math.max(0.0001, ...peaks)
  return { peaks: peaks.map((p) => p / max), length, failures }
}
export function padAudio(ms) {
  const total = buffers.reduce(
    (sum, { buffer }) =>
      sum + (buffer.length + (ms * buffer.sampleRate) / 1000) * 2 * buffer.numberOfChannels,
    0,
  )
  if (total > 512 * 1024 * 1024) throw Error('Padded audio would exceed the song size limit.')
  return Object.fromEntries(buffers.map(({ key, buffer }) => [key, paddedWav(buffer, ms)]))
}
export function stop() {
  clearTimeout(previewTimer)
  for (const s of ringing) {
    s.stop()
    s.disconnect()
  }
  ringing.clear()
  for (const source of active) {
    source.stop()
    source.disconnect()
  }
  active = []
}
export function time() {
  return (ctx.currentTime - origin) * speed
}
export function start(seconds, rate, song, map, click, end, notes, drums) {
  ctx.resume()
  stop()
  speed = rate
  const when = ctx.currentTime + 0.025
  origin = when - seconds / speed
  if (notes.length) audition(notes, drums, seconds, end, map)
  for (const { buffer, gain } of buffers) {
    if (seconds >= buffer.duration) continue
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = speed
    source.connect(gain)
    source.start(when, seconds)
    active.push(source)
  }
  if (click) {
    const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.044), ctx.sampleRate)
    const samples = b.getChannelData(0)
    for (let i = 0; i < samples.length; i++)
      samples[i] =
        0.28 * Math.sin((2 * Math.PI * i * 980) / ctx.sampleRate) * Math.exp((-7 * i) / samples.length)
    for (const bar of bars(song, map.tick(seconds), map.tick(end))) {
      for (let t = bar.start; t < bar.end; t += bar.beat) {
        const s = map.seconds(t)
        if (s < seconds || s >= end) continue
        const source = ctx.createBufferSource()
        source.buffer = b
        source.playbackRate.value = t === bar.start ? 1.5 : 1
        source.connect(master)
        source.start(when + (s - seconds) / speed)
        active.push(source)
      }
    }
  }
}
