import { addToStereo, peakGain } from '../core/stereo.mjs'
import { paddedWav } from './wav.js'

// Web Audio decodes each member at the context sample rate. Render one mixer
// channel at a time and release decoded inputs before processing the next.
async function audioLength(bytes) {
  const url = URL.createObjectURL(new Blob([bytes]))
  const audio = new Audio()
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(Error('Recording metadata timed out.')), 12000)
      function finish(error) {
        clearTimeout(timer)
        if (error) reject(error)
        else resolve(audio.duration)
      }
      audio.preload = 'metadata'
      audio.onloadedmetadata = () =>
        finish(Number.isFinite(audio.duration) ? null : Error('Invalid recording duration.'))
      audio.onerror = () => finish(Error('Could not read the recording duration.'))
      audio.src = url
    })
  } finally {
    audio.onloadedmetadata = null
    audio.onerror = null
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(url)
  }
}
export async function renderStreams(groups, delay) {
  if (!groups.length) return { streams: {}, duration: 0 }
  const result = {},
    ctx = new AudioContext({ sampleRate: 44100 })
  let total = 0,
    duration = 0
  try {
    for (const { slot, files, measureOnly } of groups) {
      if (measureOnly) {
        duration = Math.max(duration, await audioLength(files[0][1]))
        continue
      }
      let mix,
        frames = 0
      for (const [, bytes] of files) {
        const b = await ctx.decodeAudioData(new Uint8Array(bytes).buffer)
        duration = Math.max(duration, b.duration)
        if (b.length > frames) {
          if (total + (b.length + Math.round((delay * ctx.sampleRate) / 1000)) * 4 > 512 * 1024 ** 2)
            throw Error('Decoded song exceeds the 512 MiB export limit.')
          const larger = [new Float32Array(b.length), new Float32Array(b.length)]
          if (mix) for (let c = 0; c < 2; c++) larger[c].set(mix[c])
          mix = larger
          frames = b.length
        }
        addToStereo(mix, b)
      }
      if (!frames) throw Error('Empty recording in ' + slot)
      // One gain across both channels preserves the stereo image and the waveform.
      const gain = peakGain(mix)
      const wav = paddedWav(
        { numberOfChannels: 2, sampleRate: ctx.sampleRate, length: frames, getChannelData: (c) => mix[c] },
        delay,
        gain,
      )
      total += wav.byteLength
      result[slot + '.wav'] = wav
    }
    return { streams: result, duration }
  } finally {
    await ctx.close()
  }
}
