import midi from 'midi-file'
import { exercise } from '../../core/demo.mjs'
import { readMidi } from '../../core/midi.mjs'
import { bundle, exportFolder } from '../../desktop/library.mjs'
import fs from 'node:fs/promises'
export function fixture() {
  const track = (text, body) => [
    { type: 'trackName', text, deltaTime: 0 },
    ...body,
    { type: 'endOfTrack', deltaTime: 0 },
  ]
  const note = (noteNumber, deltaTime) => [
    { type: 'noteOn', channel: 0, noteNumber, velocity: 120, deltaTime },
    { type: 'noteOff', channel: 0, noteNumber, velocity: 0, deltaTime: 100 },
  ]
  const bytes = Buffer.from(
    midi.writeMidi({
      header: { format: 1, ticksPerBeat: 480 },
      tracks: [
        track('TEMPO', [
          { type: 'setTempo', microsecondsPerBeat: 500000, deltaTime: 0 },
          { type: 'setTempo', microsecondsPerBeat: 600000, deltaTime: 960 },
        ]),
        track('PART GUITAR', [
          ...note(96, 120),
          ...note(116, 60),
          { type: 'sysEx', data: [80, 83, 0, 0, 3, 4, 0, 247], deltaTime: 0 },
        ]),
        track('PART VOCALS', [{ type: 'lyrics', text: 'Hello', deltaTime: 480 }, ...note(60, 0)]),
        track('EVENTS', [{ type: 'text', text: '[section Test]', deltaTime: 0 }]),
      ],
    }),
  )
  return readMidi(bytes, { name: 'Test song', artist: 'FeedForge' })
}
if (process.argv.includes('--export')) {
  const root = await fs.mkdtemp('.qa/compat-')
  const { song, assets } = exercise()
  await exportFolder(root, 'practice', bundle(song, null, assets))
  const src = fixture(),
    edited = structuredClone(src.song)
  edited.notes.ExpertSingle.push({ tick: 1200, lane: 2, len: 480 })
  edited.notes.HardDoubleBass.push({ tick: 700, lane: 0, len: 0 })
  await exportFolder(root, 'midi', bundle(edited, src, assets))
  edited.meta.delay = '375'
  await exportFolder(root, 'shiftedMidi', bundle(edited, src, assets))
  song.meta.delay = '125'
  await exportFolder(root, 'shiftedChart', bundle(song, null, assets))
  console.log(root)
}
