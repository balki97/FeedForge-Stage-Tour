// One stream per game mixer channel. Identify Opus in its Ogg container even
// when the file extension has been changed.
export function audioGroups(entries, delay = 0, measure = false, portable = false) {
  const groups = new Map()
  for (const [name, bytes] of entries) {
    if (!/\.(ogg|opus|wav|mp3|flac)$/i.test(name)) continue
    const stem = name.split('.')[0].toLowerCase()
    const split = portable && /^(drums_[1-4]|vocals_[12])$/.test(stem)
    const slot = split ? stem : stem.replace(/_\d+$/, '').replace(/^backing$/, 'song')
    if (portable && slot === 'countin') continue
    if (!groups.has(slot)) groups.set(slot, [])
    groups.get(slot).push([name, bytes])
  }
  const decode = []
  for (const [slot, files] of groups) {
    const opus = files.some(
      ([name, b]) =>
        name.endsWith('.opus') || String.fromCharCode(...b.subarray(0, 100)).includes('OpusHead'),
    )
    const flac = portable && files.some(([name]) => name.endsWith('.flac'))
    const rename = !slot.includes('_') && /_\d+\./.test(files[0][0])
    if (files.length > 1 || opus || flac || delay < 0 || rename)
      decode.push({ slot, files })
    else if (measure) decode.push({ slot, files, measureOnly: true })
  }
  return decode
}
