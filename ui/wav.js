// A negative chart delay means the audio starts later than tick zero.
export function paddedWav(buffer, ms, gain = 1) {
  const channels = buffer.numberOfChannels,
    rate = buffer.sampleRate
  const pad = Math.round((ms * rate) / 1000)
  const size = (buffer.length + pad) * channels * 2
  if (size > 512 * 1024 * 1024) throw Error('Padded stem exceeds 512 MiB.')
  const result = new Uint8Array(44 + size)
  const view = new DataView(result.buffer)
  const tag = (offset, text) => result.set(new TextEncoder().encode(text), offset)
  tag(0, 'RIFF')
  view.setUint32(4, 36 + size, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * channels * 2, true)
  view.setUint16(32, channels * 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, size, true)
  for (let ch = 0; ch < channels; ch++) {
    const samples = buffer.getChannelData(ch)
    for (let i = 0; i < samples.length; i++)
      view.setInt16(
        44 + 2 * ((i + pad) * channels + ch),
        Math.max(-32768, Math.min(32767, Math.round(samples[i] * gain * 32768))),
        true,
      )
  }
  return result
}
