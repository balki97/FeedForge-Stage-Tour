import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  FilePlus2,
  FolderOpen,
  LibraryBig,
  AudioLines,
  Save,
  Upload,
  Undo2,
  Redo2,
  CircleHelp,
  ArrowDownCircle,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat2,
  Gamepad2,
  SlidersHorizontal,
  Volume2,
  Metronome,
  Music2,
  X,
  LoaderCircle,
  Square,
} from 'lucide-react'

import logo from './feedforge.svg'
import edition from './stage-tour.svg'
import './style.css'
import { blank, changeNote, clock, difficulties, endTick, parts, snap, sorted } from '../core/song.mjs'
import { Timeline, stamp } from './Timeline.jsx'
import { renderStreams } from './game-media.js'
import GameTools from './GameTools.jsx'
import Batch from './Batch.jsx'
import { Library } from './Library.jsx'
import { editNotes, toggleTechnique, togglePower, copyLevel } from '../core/techniques.mjs'
import { Levels } from './Levels.jsx'
import { Sidebar, Inspector, Modal, Details, Stems, Export, Timing } from './Panels.jsx'
import * as audio from './audio.js'
const studio = window.studio
const messages = {
  batch: 'Batch convert',
  gameTools: 'Game tools',
  updates: 'FeedForge updates',
  library: 'Song library',
  details: 'Song details',
  stems: 'Audio stems',
  timing: 'Tempo map',
  export: 'Export song',
  section: 'Add section',
  help: 'Editor shortcuts',
  loop: 'Loop & copy',
  discard: 'Unsaved changes',
  downloaded: 'Open downloaded song',
  runtime: 'Stem separation',
}
function App() {
  const [batchLock, setBatchLock] = useState(false)
  const [downloadCount, setDownloadCount] = useState(0)
  const [openedLibrary, setOpenedLibrary] = useState()
  const [update, setUpdate] = useState(),
    [prompt, promptUpdate] = useState(false)
  const [song, setSong] = useState(blank),
    [part, setPart] = useState('Single'),
    [diff, setDiff] = useState('Expert')
  const [media, setMedia] = useState({ audio: [], length: 0, failures: [] }),
    [mixer, setMixer] = useState({})
  const [busy, setBusy] = useState('Loading editor'),
    [notice, notify] = useState(),
    [modal, setModal] = useState()
  const [pos, setPos] = useState(0),
    [playing, play] = useState(false),
    [click, setClick] = useState(false),
    [hits, setHits] = useState(false),
    [rate, setRate] = useState(1),
    [vol, setVol] = useState(0.8)
  const [div, setDiv] = useState(16),
    [tool, setTool] = useState('draw'),
    [zoom, setZoom] = useState(16),
    [goTo, reveal] = useState(0)
  const [loop, setLoop] = useState(null),
    [copied, copy] = useState(),
    [dirty, setDirty] = useState(false)
  const history = useRef({ past: [], future: [] }),
    pending = useRef(),
    timer = useRef(),
    url = useRef()
  const key = diff + part,
    notes = song.notes[key],
    r = song.resolution
  const map = useMemo(() => clock(song), [song.tempos, song.resolution, song.meta.delay])
  const duration = useMemo(
    () =>
      Math.max(
        media.length || Math.min(86400, Number(song.meta.song_length) / 1000 || 60),
        map.seconds(endTick(song)) + (media.length ? 0 : 8),
      ),
    [song.notes, media, map, song.meta.song_length],
  )
  const tick = snap(song, map.tick(pos), div)
  function message(text, error = false, output = false) {
    clearTimeout(timer.current)
    notify({ text, error, output })
    timer.current = setTimeout(() => notify(null), error ? 12000 : 6000)
  }
  function pause() {
    audio.stop()
    play(false)
  }
  function start(t = pos) {
    if (loop && (t < loop[0] || t >= loop[1])) t = loop[0]
    if (t >= duration) t = 0
    audio.start(t, rate, song, map, click, loop?.[1] ?? duration, hits ? notes : [], part === 'Drums')
    setPos(t)
    play(true)
  }
  function seek(t, follow = true) {
    t = Math.max(0, Math.min(duration, t))
    if (playing) start(t)
    else setPos(t)
    if (follow) reveal((v) => v + 1)
  }
  function toggle() {
    playing ? pause() : start()
  }
  useEffect(() => {
    if (!playing) return
    start(pos)
    let frame
    function update() {
      const now = audio.time()
      if (loop && now >= loop[1]) start(loop[0])
      else if (now >= duration) {
        pause()
        setPos(duration)
        return
      } else setPos(Math.max(0, now))
      frame = requestAnimationFrame(update)
    }
    frame = requestAnimationFrame(update)
    return () => cancelAnimationFrame(frame)
  }, [playing, rate, click, hits, key, map, loop, song.signatures, duration])
  useEffect(() => {
    audio.volume(vol)
  }, [vol])
  useEffect(() => {
    const solo = Object.values(mixer).some((m) => m.solo)
    audio.mix(
      Object.fromEntries(
        media.audio.map((n) => [
          n,
          mixer[n]?.mute || (solo && !mixer[n]?.solo) ? 0 : (mixer[n]?.level ?? 100) / 100,
        ]),
      ),
    )
  }, [media, mixer])
  function mark() {
    studio.dirty()
    setDirty(true)
  }
  function change(next) {
    const h = history.current
    h.past.push(song)
    if (h.past.length > 100) h.past.shift()
    h.future = []
    mark()
    setSong(next)
  }
  function undo(forward = false) {
    const { past, future } = history.current,
      next = (forward ? future : past).pop()
    if (next) {
      ;(forward ? past : future).push(song)
      mark()
      setSong(next)
    }
  }
  function edit(list) {
    change(editNotes(song, key, list))
  }
  function meta(fields) {
    change({ ...song, meta: { ...song.meta, ...fields } })
  }
  function select(p) {
    setTool('draw')
    setPart(p)
  }
  async function task(label, fn) {
    pause()
    setBusy(label)
    notify(null)
    try {
      await fn()
    } catch (e) {
      message(e.message.replace(/^Error invoking remote method '[^']+': Error: /, ''), true)
    } finally {
      setBusy('')
    }
  }
  async function load(data) {
    const result = await audio.load(data.audio)
    if (url.current) URL.revokeObjectURL(url.current)
    url.current = data.cover ? URL.createObjectURL(new Blob([await studio.bytes(data.cover)])) : null
    setMedia({ ...data, ...result, song: undefined, url: url.current })
    setMixer({})
    if (result.failures.length) message('Unable to decode ' + result.failures.join(', '), true)
  }
  function begin(kind, confirmed = false) {
    if (dirty && !confirmed && kind !== 'open' && kind !== 'download') {
      pending.current = kind
      setModal('discard')
      return
    }
    setModal(null)
    task(
      Number.isInteger(kind?.stock) ? 'Reading the game chart and decoding audio stems…' : 'Opening…',
      async () => {
        const data = await studio.begin(kind)
        if (!data) return
        if (data.library) {
          setOpenedLibrary(data.library)
          setModal('library')
          return
        }
        if (data.confirm) {
          pending.current = 'selected'
          setModal('discard')
          return
        }
        await load(data)
        setDirty(false)
        setSong(data.song)
        setTool('draw')
        setHits(!data.audio.length)
        if (data.warnings?.length) message(data.warnings.join(' '))
        setLoop(null)
        copy(null)
        history.current = { past: [], future: [] }
        const first =
          Object.keys(parts).find((p) => difficulties.some((d) => data.song.notes[d + p].length)) ?? 'Single'
        setPart(first)
        setDiff(
          difficulties
            .slice()
            .reverse()
            .find((d) => data.song.notes[d + first].length) ?? 'Expert',
        )
        setPos(data.demo ? 2.5 : 0)
        reveal((v) => v + 1)
        setZoom(16)
        if (kind === 'new' || kind?.template !== undefined) setModal('details')
        if (data.downloaded) setModal('downloaded')
      },
    )
  }
  async function checkUpdates(manual = false) {
    if (manual) {
      pause()
      setModal('updates')
      setUpdate(null)
    }
    try {
      const result = await studio.checkUpdate()
      setUpdate(result)
      if (result.release && !manual) promptUpdate(true)
    } catch (e) {
      setUpdate({ error: e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') })
    }
  }
  useEffect(() => {
    const unsubscribe = studio.onDownloadedSongs(setDownloadCount)
    begin('startup')
    checkUpdates()
    const unsubscribeProgress = studio.onProgress((pct) => setBusy('Downloading update · ' + pct + '%'))
    return () => {
      unsubscribe()
      unsubscribeProgress()
    }
  }, [])
  useEffect(() => {
    if (downloadCount && !busy && !modal && !batchLock) begin('download')
  }, [downloadCount, busy, modal, batchLock])
  useEffect(() => {
    if (prompt && !downloadCount && !playing && !busy && !modal && !dirty) {
      setModal('updates')
      promptUpdate(false)
    }
  }, [prompt, downloadCount, playing, busy, modal, dirty])
  function attach(slot, remove = false) {
    task('Loading media', async () => {
      const data = await studio.attach(slot, remove)
      if (data) {
        mark()
        await load({ ...data, canSplit: media.canSplit, native: media.native })
        setLoop(null)
        setPos(0)
      }
    })
  }
  function split() {
    if (!media.canSplit) {
      setModal('runtime')
      return
    }
    task('Separating stems', async () => {
      const data = await studio.separate()
      if (data) {
        mark()
        await load({ ...data, canSplit: true, native: media.native })
        setModal(null)
        message('Six stems are ready. Solo each stem to check the mix.')
      }
    })
  }
  function save(mode = 'save') {
    task('Writing song', async () => {
      const meta = { ...song.meta }
      if (media.length) meta.song_length = String(Math.round(media.length * 1000))
      const padded =
        (mode === 'game' || mode === 'transfer' || mode === 'hero')
          ? await renderStreams(await studio.gameGroups(meta.delay, mode === 'hero'), Math.max(0, -Number(meta.delay)))
          : mode !== 'save' && +meta.delay < 0
            ? audio.padAudio(-meta.delay)
            : undefined
      const out = await studio.save({ ...song, meta }, mode, padded)
      if (out) {
        setModal(null)
        if (mode === 'hero') {
          message('Exported. Scan songs in Clone Hero or YARG. ' + out, false, true)
          return
        }
        setDirty(false)
        const status = mode === 'game' ? 'Installed. Find the song in the Stage Tour music library. ' : 'Saved '
        message(status + out, false, true)
      }
    })
  }
  function installShortcut() {
    if (studio.gamePlatform) save('game')
    else setModal('export')
  }
  function duplicate() {
    if (!loop) return
    const a = Math.round(map.tick(loop[0])),
      b = Math.round(map.tick(loop[1]))
    const selected = notes.filter((n) => n.tick >= a && n.tick < b).map((n) => ({ ...n, tick: n.tick - a }))
    if (!selected.length) {
      message('No notes in the loop.', true)
      return
    }
    copy({ notes: selected, drums: part === 'Drums' })
    message(selected.length + ' notes copied')
  }
  function paste() {
    if (!copied || copied.drums !== (part === 'Drums')) return
    edit(copied.notes.reduce((list, n) => changeNote(list, { ...n, tick: n.tick + tick }), notes))
  }
  useEffect(() => {
    function keys(e) {
      if (e.key === 'Escape' && !busy && !batchLock) {
        setModal(null)
        return
      }
      if (busy || modal || ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return
      const k = e.key.toLowerCase(),
        ctrl = e.ctrlKey || e.metaKey
      if (k === ' ') {
        e.preventDefault()
        if (!e.repeat) toggle()
      } else if (ctrl) {
        if (!['z', 'y', 's', 'o', 'n', 'c', 'v'].includes(k)) return
        e.preventDefault()
        if (k === 's') e.shiftKey ? installShortcut() : save()
        else if (k === 'o') begin('open')
        else if (k === 'n') begin('new')
        else if (k === 'c') duplicate()
        else if (k === 'v') paste()
        else undo(k === 'y' || e.shiftKey)
      } else if (k === 'arrowright' || k === 'arrowleft') {
        e.preventDefault()
        seek(map.seconds(tick + ((k === 'arrowright' ? 1 : -1) * r * 4) / (div || 16)))
      } else if (k === 'home') seek(0)
      else if (k === 'm') setClick(!click)
      else if (k === 'l') loop ? setLoop(null) : setModal('loop')
      else if (k === '?' || k === 'f1') setModal('help')
      else if (!e.repeat && (/^[1-5]$/.test(k) || (k === 'o' && part !== 'Drums'))) {
        const lane = k === 'o' ? 7 : Number(k) - 1
        edit(
          changeNote(
            notes,
            { tick, lane, len: 0 },
            notes.some((n) => n.tick === tick && n.lane === lane),
          ),
        )
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  const close = () => {
    if (!batchLock) setModal(null)
  }
  const common = { song, media, change, meta, attach, close, seek, map, pos, tick, save, split }
  const jumps = song.sections.map((s) => map.seconds(s.tick))
  return (
    <div className="app">
      <header>
        <div className="brand">
          <div className="brand-lockup">
            <img src={logo} alt="FeedForge" />
            <img className="edition" src={edition} alt="Stage Tour" />
          </div>
        </div>
        <button onClick={() => begin('new')} title="New chart (Ctrl+N)">
          <FilePlus2 />
          New
        </button>
        <button onClick={() => begin('open')} title="Open a song, chart or .pac library (Ctrl+O)">
          <FolderOpen />
          Open
        </button>
        <button
          onClick={() => {
            pause()
            setOpenedLibrary(undefined)
            setModal('library')
          }}
          title="Browse Stage Tour and local songs"
        >
          <LibraryBig />
          Library
        </button>
        <button onClick={() => save()} title="Save a new editable ZIP (Ctrl+S)">
          <Save />
          Save project{dirty ? ' •' : ''}
        </button>
        <button
          className="batchButton"
          onClick={() => {
            pause()
            setModal('batch')
          }}
          title="Convert multiple songs"
        >
          <FolderOpen />
          Batch convert
        </button>
        {studio.gamePlatform && <button className="gameToolsButton" title="Game tools" onClick={() => { pause(); setModal('gameTools') }}>
          <SlidersHorizontal /> Game tools
        </button>}
        <span className="line" />
        <button title="Undo" disabled={!history.current.past.length} onClick={() => undo()}>
          <Undo2 />
        </button>
        <button title="Redo" disabled={!history.current.future.length} onClick={() => undo(true)}>
          <Redo2 />
        </button>
        <div className="grow" />
        <button
          title="Check for updates"
          className={update?.release ? 'on' : ''}
          onClick={() => {
            promptUpdate(false)
            checkUpdates(true)
          }}
        >
          <ArrowDownCircle />
        </button>
        <button title="Help" onClick={() => setModal('help')}>
          <CircleHelp />
        </button>
        {studio.gamePlatform && <button className="gameInstallButton" title="Install or update this song in Stage Tour (Ctrl+Shift+S)" onClick={installShortcut}>
          <Gamepad2 /> Add to game
        </button>}
        <button className="primary" onClick={() => setModal('export')}>
          <Upload />
          Export
        </button>
      </header>
      <div className="workspace">
        <Sidebar {...{ ...common, part, diff, select, mixer, setMixer, setModal }} />
        <div className="center">
          <div className="heading">
            <Music2 />
            <h1>{parts[part]}</h1>
            {!notes.length && difficulties.some((d) => song.notes[d + part].length) ? (
              <select
                aria-label="Copy notes from difficulty"
                defaultValue=""
                onChange={(e) => change(copyLevel(song, part, e.target.value, diff))}
              >
                <option value="" disabled>
                  Copy from…
                </option>
                {difficulties
                  .filter((d) => song.notes[d + part].length)
                  .map((d) => (
                    <option key={d}>{d}</option>
                  ))}
              </select>
            ) : (
              <span className="muted">{notes.length.toLocaleString()} notes</span>
            )}
            <div className="grow" />
            <Levels
              value={diff}
              onChange={setDiff}
              counts={Object.fromEntries(difficulties.map((d) => [d, song.notes[d + part].length]))}
            />
          </div>
          <Timeline
            track={key}
            techniques={song.techniques?.[key]}
            markNote={(n, value) => {
              if (value === 5 && n.tick === notes[0]?.tick)
                return message('A HOPO needs a preceding note. Use Strum or Tap for the first note.')
              change(toggleTechnique(song, key, n, value))
            }}
            {...{
              ...common,
              notes,
              drums: part === 'Drums',
              audio: media,
              duration,
              playing,
              edit,
              div,
              setDiv,
              loop,
              goTo,
              tool,
              setTool,
              zoom,
              setZoom,
            }}
          />
        </div>
        <Inspector {...{ ...common, setModal }} />
      </div>
      <div className="transport">
        <div className="playbuttons">
          <button title="Previous section" onClick={() => seek(jumps.findLast((t) => t < pos - 0.1) ?? 0)}>
            <SkipBack />
          </button>
          <button className="play" title={playing ? 'Pause' : 'Play'} onClick={toggle}>
            {playing ? <Pause /> : <Play />}
          </button>
          <button
            title="Stop"
            onClick={() => {
              pause()
              setPos(0)
              reveal((v) => v + 1)
            }}
          >
            <Square />
          </button>
          <button title="Next section" onClick={() => seek(jumps.find((t) => t > pos + 0.1) ?? duration)}>
            <SkipForward />
          </button>
        </div>
        <div className="timer mono">
          {stamp(pos, true)} <span>/ {stamp(duration)}</span>
        </div>
        <div className="grow" />
        <button
          title="Play lane sounds on each note"
          aria-pressed={hits}
          className={hits ? 'on' : ''}
          onClick={() => setHits(!hits)}
        >
          <AudioLines />
          Notes
        </button>
        <button title="Loop & copy" className={loop ? 'on' : ''} onClick={() => setModal('loop')}>
          <Repeat2 />
          Loop
        </button>
        <button title="Metronome (M)" className={click ? 'on' : ''} onClick={() => setClick(!click)}>
          <Metronome />
          Click
        </button>
        <select aria-label="Playback speed" value={rate} onChange={(e) => setRate(+e.target.value)}>
          {[0.25, 0.5, 0.75, 0.9, 1, 1.25, 1.5].map((x) => (
            <option key={x} value={x}>
              {x}×
            </option>
          ))}
        </select>
        <div className="line" />
        <Volume2 />
        <input
          type="range"
          aria-label="Volume"
          min="0"
          max="1"
          step=".01"
          value={vol}
          onChange={(e) => setVol(+e.target.value)}
        />
      </div>
      <div className="status">
        <span>
          <i /> {media.native ? 'STct' : song.format === 'mid' ? 'MIDI' : '.chart'} · {r} PPQ
        </span>
        <span className="tips">
          {tool === 'draw'
            ? 'Click to toggle · Drag to sustain · Right-click to erase'
            : tool === 'tap'
              ? 'Click a note to toggle tapping'
              : tool === 'flip'
                ? 'Click a note to switch between strum and HOPO'
                : tool === 'cymbal'
                  ? 'Click yellow, blue or green to toggle a cymbal'
                  : tool === 'seek'
                    ? 'Click a lane to seek'
                    : 'Click a note to erase'}
        </span>
        <span className="mono">Tick {tick}</span>
      </div>
      {modal && (
        <Modal name={messages[modal]} close={close} locked={batchLock}>
          {modal === 'gameTools' && <GameTools lock={setBatchLock} onUpdates={() => checkUpdates(true)} />}
          {modal === 'batch' && <Batch lock={setBatchLock} />}
          {modal === 'updates' && (
            <>
              {!update ? (
                <p>Checking for updates…</p>
              ) : update.error ? (
                <p>{update.error}</p>
              ) : (
                <>
                  <small>FeedForge Stage Tour · {update.current}</small>
                  {update.release ? (
                    <>
                      <h1 style={{ marginTop: 18 }}>What’s new in {update.release.version}</h1>
                      <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                        {update.release.notes}
                      </p>
                      <small>
                        {Math.ceil(update.release.size / 1048576)} MB from GitHub · {studio.platform === "darwin" ? "Opens a verified disk image. Drag FeedForge to Applications to finish." : studio.platform === "linux" ? "Updates your AppImage for the next launch." : "Installs in your Windows account and restarts FeedForge."}
                      </small>
                      {dirty && <p>Save your project before installing.</p>}
                      <footer>
                        <button onClick={close}>Later</button>
                        <button
                          className="primary"
                          disabled={dirty}
                          onClick={() =>
                            task('Downloading update', () => studio.installUpdate(update.release.version))
                          }
                        >
                          Download &amp; install
                        </button>
                      </footer>
                    </>
                  ) : (
                    <p>You’re up to date.</p>
                  )}
                </>
              )}
            </>
          )}
          {modal === 'library' && <Library begin={begin} initial={openedLibrary} />}
          {modal === 'details' && <Details {...common} />}
          {modal === 'timing' && <Timing {...common} />}
          {modal === 'export' && <Export {...common} />}
          {modal === 'stems' && <Stems {...common} />}
          {modal === 'section' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const name = e.target.elements.label.value.trim()
                if (!name) return
                change({
                  ...song,
                  sections: sorted([...song.sections.filter((s) => s.tick !== tick), { name, tick }]),
                })
                close()
              }}
            >
              <p>Set a marker at tick {tick}.</p>
              <input name="label" placeholder="Section name" pattern='[^"]+' autoFocus required />
              <footer>
                <button className="primary">Set section</button>
              </footer>
            </form>
          )}
          {modal === 'loop' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const { a, b } = e.target.elements
                if (+b.value <= +a.value) {
                  message('End must be after start.', true)
                  return
                }
                if (e.nativeEvent.submitter?.value === 'power') {
                  const from = snap(song, map.tick(+a.value), div)
                  const to = snap(song, map.tick(+b.value), div)
                  if (to <= from) {
                    message('Choose at least one grid step for Stage Power.', true)
                    return
                  }
                  change(togglePower(song, key, from, to))
                  close()
                  return
                }
                setLoop([+a.value, +b.value])
                seek(+a.value)
                close()
              }}
            >
              <div className="fields">
                {['Start', 'End'].map((text, i) => (
                  <label key={text}>
                    {text} (seconds)
                    <input
                      type="number"
                      required
                      min="0"
                      max={duration}
                      step="any"
                      name={i ? 'b' : 'a'}
                      defaultValue={
                        loop?.[i] ?? Math.min(duration, Math.max(0, map.seconds(tick + i * r * 4)))
                      }
                    />
                  </label>
                ))}
              </div>
              <p>Ctrl+C copies notes inside the loop. Move the playhead and press Ctrl+V to paste.</p>
              <footer>
                <button
                  type="button"
                  onClick={() => {
                    setLoop(null)
                    close()
                  }}
                >
                  Clear loop
                </button>
                <div className="grow" />
                <button className="primary">Set loop</button>
                {song.techniques && (
                  <button
                    className="outline"
                    type="submit"
                    value="power"
                    title="Toggle a snapped Stage Power phrase for this instrument and difficulty"
                  >
                    Stage Power
                  </button>
                )}
              </footer>
            </form>
          )}
          {modal === 'downloaded' && (
            <>
              <h3>{song.meta.name}</h3>
              <p>{song.meta.artist}</p>
              <footer>
                <button className="outline" onClick={close}>Open in editor</button>
                {studio.gamePlatform && <button className="primary" onClick={installShortcut}><Gamepad2 /> Add to game</button>}
              </footer>
            </>
          )}
          {modal === 'discard' && (
            <>
              <p>Opening another song will discard unsaved changes.</p>
              <footer>
                <button onClick={close}>Cancel</button>
                <button className="outline" onClick={() => begin(pending.current, true)}>
                  Discard
                </button>
                <button className="primary" onClick={() => save()}>
                  Save project
                </button>
              </footer>
            </>
          )}
          {modal === 'runtime' && (
            <p>
              Install the FeedForge stem tools and reopen this song. Stem separation runs on your computer.
            </p>
          )}
          {modal === 'help' && (
            <>
              <p>
                Choose New and add audio, or open a chart, MIDI, song.dat, chart.bin, ZIP or SNG. Pick an
                instrument and a difficulty. A plus marks an empty level. Draw notes or choose Copy from to
                adapt an existing level.
              </p>
              <p>In Stage Tour, press F9 at the main menu and choose Gameplay controls to rebind keys or gamepad buttons.</p>
              {Object.entries({
                Space: 'Play / pause',
                '←  →': 'Move by grid step',
                '1 – 5 / O': 'Toggle lane / open note',
                'Shift + drag note': 'Resize sustain',
                'Wheel / Ctrl + wheel': 'Scroll / zoom',
                'Ctrl + Shift + S': 'Install or update this song in Stage Tour',
                'L / M': 'Loop / metronome',
                'Ctrl + C / V': 'Copy loop notes / paste',
                'Ctrl + Z / Y': 'Undo / redo chart edits',
                'Ctrl + S': 'Save a new ZIP',
              }).map(([k, v]) => (
                <div key={k} className="listRow">
                  {v}
                  <div className="grow" />
                  <kbd>{k}</kbd>
                </div>
              ))}
              <footer>
                <button className="outline" onClick={() => begin('demo')}>
                  Open practice song
                </button>
              </footer>
            </>
          )}
        </Modal>
      )}
      {busy && (
        <div className="shade">
          <div className="busy">
            <LoaderCircle />
            {busy}
            {busy.startsWith('Downloading update') && (
              <button className="outline" onClick={() => studio.cancelUpdate()}>
                Cancel
              </button>
            )}
            {busy === 'Separating stems' && (
              <button className="outline" onClick={() => studio.cancel()}>
                Cancel
              </button>
            )}
          </div>
        </div>
      )}
      {notice && (
        <div className={'notice ' + (notice.error ? 'error' : '')} role="status">
          {notice.text}
          {notice.output && <button onClick={() => studio.reveal()}>Show file</button>}
          <button onClick={() => notify(null)}>
            <X />
          </button>
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')).render(<App />)
