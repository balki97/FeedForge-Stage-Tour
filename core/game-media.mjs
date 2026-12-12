// One stream per game mixer channel. Identify Opus in its Ogg container even
// when the file extension has been changed.
export function audioGroups(entries, delay = 0, measure = false) {
  const groups = new Map()
  for (const [name, bytes] of entries) {
    if (!/\.(ogg|opus|wav|mp3|flac)$/i.test(name)) continue
    const slot = name
      .split('.')[0]
      .replace(/_\d+$/, '')
      .replace(/^backing$/, 'song')
    if (!groups.has(slot)) groups.set(slot, [])
    groups.get(slot).push([name, bytes])
  }
  const decode = []
  for (const [slot, files] of groups) {
    const opus = files.some(
      ([name, b]) =>
        name.endsWith('.opus') || String.fromCharCode(...b.subarray(0, 100)).includes('OpusHead'),
    )
    if (files.length > 1 || opus || delay < 0 || (files.length === 1 && /_\d+\./.test(files[0][0])))
      decode.push({ slot, files })
    else if (measure) decode.push({ slot, files, measureOnly: true })
  }
  return decode
}
