import { PNG } from 'pngjs'
import jpeg from 'jpeg-js'

// Unity's raw texture API takes bottom-up RGBA rows.
export function gameArt(bytes) {
  if (!bytes?.length || bytes.length > 16 * 1024 * 1024) throw Error('Invalid cover size.')
  let img
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    if (bytes.length < 24 || bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 16000000)
      throw Error('Cover exceeds 16 megapixels.')
    img = PNG.sync.read(bytes)
  } else {
    img = jpeg.decode(bytes, { maxResolutionInMP: 16, maxMemoryUsageInMB: 160, useTArray: true })
  }
  const scale = Math.min(1, 512 / Math.max(img.width, img.height))
  const w = Math.max(1, Math.round(img.width * scale)),
    h = Math.max(1, Math.round(img.height * scale))
  const data = Buffer.alloc(8 + w * h * 4)
  data.writeUInt32LE(w, 0)
  data.writeUInt32LE(h, 4)
  for (let y = 0; y < h; y++) {
    const row = Math.floor(((h - y - 0.5) * img.height) / h) * img.width
    for (let x = 0; x < w; x++) {
      const p = (row + Math.floor(((x + 0.5) * img.width) / w)) * 4
      data.set(img.data.subarray(p, p + 4), 8 + (y * w + x) * 4)
    }
  }
  return data
}
