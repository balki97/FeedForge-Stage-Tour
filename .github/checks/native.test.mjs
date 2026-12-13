import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, tracks } from '../../core/song.mjs'
import { exercise } from '../../core/demo.mjs'
import { readChart } from '../../core/chart.mjs'
import { readNative, writeNative } from '../../core/native.mjs'
import { fixture } from './fixtures.mjs'

// Hand laid out independently of the encoder. 480 PPQ, one quarter-note
// green sustain on expert, 120 BPM and a 4/4 meter. No audio or game assets.
const binary = Buffer.from(
  [
    '53546374 ed6a8e01 e0010000 20a1070000000000',
    '5354746b 10000000 01000000 00 20a10700 01000000 00 04 02',
    '5354746b 0a000000 02000000 00 00 a0c21e 01',
    '5354746b 00000000',
    '5354746b 00000000',
    '5354746b 2f000000 00000000 00000000 00000000 00000000 00000000 01000000 00 01',
    '00000000 00000000 00000000 01000000 00 02 a0c21e',
    '5354746b 00000000',
    '5354746b 00000000',
    '5354746b 00000000',
    '5354746b 00000000',
    '5354746b 00000000',
  ]
    .join('')
    .replaceAll(' ', ''),
  'hex',
)
test('Native fixture reads and independently assembled song compiles to the same bytes', () => {
  const { song } = readNative(binary, { artist: 'Test' })
  assert.equal(song.meta.artist, 'Test')
  assert.deepEqual(song.notes.ExpertSingle, [
    { tick: 0, lane: 0, len: 480, style: 0, timeUs: 0, durationUs: 500000 },
  ])
  const input = blank()
  input.resolution = 480
  input.notes.ExpertSingle.push({ tick: 0, lane: 0, len: 480 })
  const { chart, dat } = writeNative(input)
  assert.deepEqual(chart, binary)
  assert.equal(dat.toString('latin1', 0, 4), 'STSG')
  assert.equal(dat.readBigUInt64LE(24), 56n)
  assert.equal(dat.readBigUInt64LE(32), BigInt(binary.length))
  assert.equal(dat.toString('latin1', 56 + binary.length, 60 + binary.length), 'STlp')
})
test('STSG preserves every exercise lane, difficulty, section, image and original native track', () => {
  const { song } = exercise(),
    cover = Buffer.from('example cover')
  const { dat } = writeNative(song, cover)
  const saved = readNative(dat)
  assert.deepEqual(saved.cover, cover)
  for (const key of tracks)
    assert.deepEqual(
      saved.song.notes[key].map(({ tick, lane, len }) => ({ tick, lane, len })),
      song.notes[key],
    )
  assert.deepEqual(
    saved.song.sections.map(({ name, tick }) => ({ name, tick })),
    song.sections,
  )
  assert.deepEqual(writeNative(saved.song, undefined, saved).dat, dat)
})
test('Tempo changes, accented fret attacks, disjoint sustains, drum modifiers and power phrases', () => {
  const src = readChart(
    '[Song]\nResolution = 480\n[SyncTrack]\n0 = B 120000\n480 = B 100000\n480 = TS 3 3\n[Events]\n720 = E "section 紹介"\n[ExpertSingle]\n0 = N 7 0\n125 = N 1 480\n125 = N 4 0\n125 = N 6 0\n0 = S 2 120\n[ExpertDrums]\n720 = N 2 0\n720 = N 66 0\n720 = N 35 0\n720 = N 109 0',
  )
  const { song, extra } = readNative(writeNative(src.song, undefined, src).chart)
  assert.equal(song.sections[0].name, '紹介')
  assert.equal(song.sections[0].timeUs, 800000)
  assert.deepEqual(song.signatures.at(-1), { tick: 480, num: 3, den: 8 })
  assert.deepEqual(
    song.notes.ExpertSingle.map((n) => [n.lane, n.len, n.style]),
    [
      [7, 0, 0],
      [1, 480, 2],
      [4, 0, 2],
    ],
  )
  assert.equal(song.notes.ExpertDrums[0].flags, 4)
  assert.equal(song.notes.ExpertDrums[0].cymbal, true)
  assert.equal(song.notes.ExpertDrums[0].dynamics, 2)
  assert.ok(extra.get('ExpertSingle').includes('0 = S 2 120'))
})
test('An edit preserves existing sub-tick timestamps. A tempo edit retimes the chart', () => {
  const source = readNative(binary)
  const song = structuredClone(source.song)
  song.notes.ExpertSingle[0].timeUs = 71
  song.notes.ExpertSingle.push({ tick: 960, lane: 2, len: 0 })
  const changed = readNative(writeNative(song, undefined, source).chart)
  assert.equal(changed.song.notes.ExpertSingle[0].timeUs, 71)
  song.tempos[0].bpm = 60
  const retimed = readNative(writeNative(song, undefined, source).chart)
  assert.equal(retimed.song.notes.ExpertSingle[0].durationUs, 1000000)
  assert.equal(retimed.song.notes.ExpertSingle[1].timeUs, 2000000)
})
test('MIDI conversion preserves guitar, section and phrase timing', () => {
  const src = fixture()
  const { chart, warnings } = writeNative(src.song, undefined, src)
  const read = readNative(chart)
  assert.equal(read.song.notes.ExpertSingle[0].timeUs, 125000)
  assert.equal(read.song.tempos[1].tick, 960)
  assert.ok(read.extra.get('ExpertSingle').includes('280 = S 2 100'))
  assert.equal(read.song.sections[0].name, 'Test')
  assert.equal(read.song.vocals, 1)
  assert.ok(read.native.blocks[7].includes(Buffer.from('Hello')))
  assert.ok(warnings.some((w) => w.includes('SysEx')))
})
test('Malformed native containers and unsupported versions are rejected', () => {
  const dat = writeNative(blank()).dat
  const corrupt = Buffer.from(dat)
  corrupt.writeBigUInt64LE(55n, 24)
  const badVersion = Buffer.from(binary)
  badVersion.writeUInt32LE(999, 4)
  const tooMany = Buffer.from(binary)
  tooMany.writeUInt32LE(0xffffffff, 28)
  for (const b of [
    Buffer.alloc(0),
    Buffer.from('STpc'),
    binary.subarray(0, -1),
    dat.subarray(0, -1),
    corrupt,
    badVersion,
    tooMany,
  ])
    assert.throws(() => readNative(b))
})

test('stock STSG missing-section sentinel requires a zero length', () => {
  const container = Buffer.alloc(56)
  container.write('STSG')
  container.writeUInt32LE(26071401, 4)
  container.writeBigInt64LE(-1n, 8)
  container.writeBigInt64LE(56n, 24)
  container.writeBigInt64LE(BigInt(binary.length), 32)
  container.writeBigInt64LE(-1n, 40)
  const bytes = Buffer.concat([container, binary])
  const src = readNative(bytes)
  assert.equal(src.song.notes.ExpertSingle.length, 1)
  assert.deepEqual(writeNative(src.song, undefined, src).dat, bytes)
  bytes.writeBigInt64LE(1n, 48)
  assert.throws(() => readNative(bytes))
})

test('a drum cue with a float payload leaves all four difficulty lists aligned', () => {
  // Eight empty phrase lists, one timed cue with tag and float, two empty cue lists.
  const prefix = Buffer.alloc(32 + 4 + 6 + 8)
  prefix.writeUInt32LE(1, 32)
  prefix[36] = 0
  prefix[37] = 2
  prefix.writeFloatLE(0.75, 38)
  const note = Buffer.from([1, 0, 0, 0, 0, 2, 0])
  const drums = Buffer.concat([prefix, note, note, note, note, Buffer.alloc(4)])
  let p = 20
  for (let j = 0; j < 6; j++) p += 8 + binary.readUInt32LE(p + 4)
  const head = Buffer.from(binary.subarray(p, p + 8))
  head.writeUInt32LE(drums.length, 4)
  const chart = Buffer.concat([binary.subarray(0, p), head, drums, binary.subarray(p + 8)])
  const src = readNative(chart)
  assert.deepEqual(src.native.prefixes.Drums, prefix)
  for (const level of ['Easy', 'Medium', 'Hard', 'Expert'])
    assert.equal(src.song.notes[level + 'Drums'][0].lane, 1)
})

test('singer chart strips trailing continuation and talky markers while preserving the word and pitch events', () => {
  const src = fixture()
  const word = src.channels.find((c) => c.name === 'PART VOCALS').events.find((e) => e.text === 'Hello')
  for (const [raw, clean] of [
    ['drive+#', 'drive'],
    ['a+b+#', 'a+b'],
    ['+#', ''],
  ]) {
    word.text = raw
    const { native } = readNative(writeNative(src.song, undefined, src).chart)
    const block = native.blocks[7]
    if (clean) assert.ok(block.includes(Buffer.from(clean)))
    assert.ok(!block.includes(Buffer.from(raw)))
    if (!clean.includes('+')) assert.ok(!block.includes(43))
    assert.ok(block.length)
  }
})
