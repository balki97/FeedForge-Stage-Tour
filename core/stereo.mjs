// Web Audio speaker order: L, R, C, LFE, SL, SR for a 5.1 input.
export function addToStereo(mix, buffer) {
  const n = buffer.numberOfChannels
  if (![1, 2, 4, 6].includes(n))
    throw Error('Unsupported ' + n + '-channel recording. Supply a mono, stereo, quad or 5.1 stem.')
  const channels = Array.from({ length: n }, (_, index) => buffer.getChannelData(index))
  for (let side = 0; side < 2; side++) {
    const front = channels[n === 1 ? 0 : side]
    const out = mix[side]
    for (let i = 0; i < buffer.length; i++) {
      let sample = front[i]
      if (n === 4) sample = (sample + channels[2 + side][i]) * 0.5
      if (n === 6) sample += Math.SQRT1_2 * (channels[2][i] + channels[4 + side][i])
      out[i] += sample
    }
  }
}
export function peakGain(channels) {
  let peak = 1
  for (const samples of channels)
    for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]))
  if (!Number.isFinite(peak)) throw Error('Recording contains invalid audio samples.')
  return 1 / peak
}
