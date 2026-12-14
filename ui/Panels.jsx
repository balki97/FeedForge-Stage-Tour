import React, { useRef, useState, useEffect } from 'react'
import discord from './discord.svg'
import kofi from './kofi.png'
import { Globe } from 'lucide-react'
import { parts, at, sorted, difficulties, exportErrors, clock, endTick } from '../core/song.mjs'
import {
  GuitarElectric,
  Guitar,
  Drum,
  AudioLines,
  Piano,
  MicVocal,
  Plus,
  Trash2,
  Music2,
  ImagePlus,
  SlidersHorizontal,
  Scissors,
  FolderOutput,
  FileArchive,
  FileMusic,
  Gamepad2,
  ExternalLink,
  X,
  Flag,
  Clock3,
  MousePointerClick,
  Settings2,
  ChevronRight,
} from 'lucide-react'
import { stamp } from './Timeline.jsx'
const icons = { Single: GuitarElectric, DoubleBass: Guitar, DoubleRhythm: AudioLines, Drums: Drum }
const stemIcons = { guitar: GuitarElectric, bass: Guitar, drums: Drum, vocals: MicVocal, keys: Piano }
const slots = {
  song: 'Backing / full mix',
  guitar: 'Guitar',
  bass: 'Bass',
  drums: 'Drums',
  vocals: 'Vocals',
  keys: 'Keys',
  rhythm: 'Rhythm',
  crowd: 'Crowd',
  countin: 'Count-in',
}
export function Sidebar({ song, part, diff, select, media, attach, setModal, mixer, setMixer, split }) {
  const count = (p) => song.notes[diff + p].length
  function toggle(key, prop) {
    setMixer({ ...mixer, [key]: { ...mixer[key], [prop]: !mixer[key]?.[prop] } })
  }
  return (
    <aside className="sidebar">
      <div className="sideContents">
        <button className="identity" title="Song details" onClick={() => setModal('details')}>
          {media.url ? (
            <img src={media.url} />
          ) : (
            <div className="emptyCover">
              <Music2 />
            </div>
          )}
          <div>
            <strong>{song.meta.name || 'Untitled'}</strong>
            <small>{song.meta.artist || 'Add artist'}</small>
          </div>
          <ChevronRight />
        </button>
        <section>
          <h3>Instruments</h3>
          {Object.entries(parts).map(([key, label]) => {
            const Icon = icons[key]
            return (
              <button
                className={'track ' + (part === key ? 'active' : '')}
                key={key}
                onClick={() => select(key)}
              >
                <Icon />
                {label}
                <span className="grow" />
                <small>{count(key) || '–'}</small>
              </button>
            )
          })}
          {song.vocals > 0 && (
            <div className="track muted" title="Preserved MIDI vocals">
              <MicVocal />
              Vocals · MIDI
              <span className="grow" />
              {song.vocals}
            </div>
          )}
        </section>
        <section className="mixer">
          <h3>
            Audio stems
            <button title="Manage audio" onClick={() => setModal('stems')}>
              <Plus />
            </button>
          </h3>
          {media.audio.map((key) => {
            const name = key.split('.')[0],
              Icon = stemIcons[name] ?? AudioLines
            return (
              <div key={key} className="stem" title={key}>
                <Icon />
                <span>{name === 'song' ? 'Backing' : name.replace('_', ' ')}</span>
                <input
                  type="range"
                  className="stemLevel"
                  aria-label={name + ' monitoring level'}
                  min="0"
                  max="100"
                  value={mixer[key]?.level ?? 100}
                  title={name + ' monitor ' + (mixer[key]?.level ?? 100) + '%'}
                  onChange={(e) =>
                    setMixer({ ...mixer, [key]: { ...mixer[key], level: Number(e.target.value) } })
                  }
                />
                <button
                  title={'Mute ' + name}
                  className={mixer[key]?.mute ? 'mute' : ''}
                  onClick={() => toggle(key, 'mute')}
                >
                  M
                </button>
                <button
                  title={'Solo ' + name}
                  className={mixer[key]?.solo ? 'solo' : ''}
                  onClick={() => toggle(key, 'solo')}
                >
                  S
                </button>
              </div>
            )
          })}
          {!media.audio.length && (
            <button className="outline wide" onClick={() => attach('song')}>
              <Plus />
              Add audio
            </button>
          )}
          {media.audio.length > 0 && (
            <button
              className="outline wide"
              onClick={media.audio.length === 1 ? split : () => setModal('stems')}
            >
              {media.audio.length === 1 ? (
                <>
                  <Scissors />
                  Split stems
                </>
              ) : (
                <>
                  <SlidersHorizontal />
                  Manage stems
                </>
              )}
            </button>
          )}
        </section>
      </div>
      <nav aria-label="FeedForge community">
        <button title="Open FeedForge Hub" onClick={() => window.studio.external('hub')}>
          <Globe />
          <span>FeedForge Hub</span>
          <ExternalLink />
        </button>
        <button title="Join the FeedForge Discord" onClick={() => window.studio.external('discord')}>
          <img src={discord} alt="" />
          <span>Discord</span>
          <ExternalLink />
        </button>
        <button title="Support FeedForge on Ko-fi" onClick={() => window.studio.external('support')}>
          <img src={kofi} alt="" />
          <span>Support on Ko-fi</span>
          <ExternalLink />
        </button>
      </nav>
    </aside>
  )
}
export function NumberField({ label, value, apply, min = -86400000, max = 86400000, decimals = 0, unit }) {
  const fmt = (v) => String(+v.toFixed(decimals))
  const [raw, set] = useState(fmt(value))
  useEffect(() => set(fmt(value)), [value])
  function commit() {
    const n = Number(raw)
    if (!raw.trim() || !Number.isFinite(n) || n < min || n > max) {
      set(fmt(value))
      return
    }
    set(fmt(n))
    if (+fmt(n) !== +fmt(value)) apply(+fmt(n))
  }
  return (
    <label className="number">
      <input
        aria-label={label}
        inputMode="decimal"
        value={raw}
        onChange={(e) => set(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.target.blur()
        }}
      />
      {unit && <span>{unit}</span>}
    </label>
  )
}
export function Inspector({ song, tick, change, meta, seek, map, setModal, pos }) {
  const tempo = at(song.tempos, tick),
    meter = at(song.signatures, tick)
  const taps = useRef([])
  function update(key, event, remove = false) {
    const next = song[key].filter((x) => x.tick !== event.tick)
    if (!remove) next.push(event)
    change({ ...song, [key]: sorted(next) })
  }
  const bpm = (value) => update('tempos', { ...tempo, bpm: value })
  function tap() {
    const now = performance.now()
    taps.current = [...taps.current.filter((t) => now - t < 5000), now].slice(-8)
    const times = taps.current
    if (times.length >= 3 && now - times[0] > 300)
      bpm(+((60000 * (times.length - 1)) / (now - times[0])).toFixed(2))
  }
  return (
    <aside className="inspector">
      <section>
        <h3>
          <Clock3 />
          Timing
        </h3>
        <div className="fieldTitle">Tempo</div>
        <div className="row">
          <NumberField
            label="Tempo"
            min={4}
            max={1000}
            value={tempo.bpm}
            apply={bpm}
            unit="BPM"
            decimals={3}
          />
          <button className="outline" onClick={tap} title="Tap three or more beats to set this segment">
            <MousePointerClick />
            Tap
          </button>
        </div>
        <div className="fieldTitle">Chart delay</div>
        <div className="row">
          <NumberField
            label="Chart delay"
            value={Number(song.meta.delay)}
            apply={(v) => meta({ delay: String(v) })}
            unit="ms"
          />
          <button
            className="outline"
            title="Set first beat at playhead"
            onClick={() => meta({ delay: String(Math.round(pos * 1000)) })}
          >
            Align
          </button>
        </div>
        <div className="fieldTitle">Time signature</div>
        <div className="row meter">
          <NumberField
            label="Beats"
            min={1}
            max={32}
            value={meter.num}
            apply={(num) => update('signatures', { ...meter, num })}
          />
          <span>/</span>
          <select
            aria-label="Beat unit"
            value={meter.den}
            onChange={(e) => update('signatures', { ...meter, den: +e.target.value })}
          >
            {[1, 2, 4, 8, 16, 32, 64].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </div>
        <button className="outline wide" onClick={() => setModal('timing')}>
          <Settings2 />
          Tempo map
          <span className="grow" />
          {song.tempos.length}
        </button>
      </section>
      <section className="sections">
        <h3>
          <Flag />
          Sections
          <button title="Add section" onClick={() => setModal('section')}>
            <Plus />
          </button>
        </h3>
        {!song.sections.length && (
          <button className="outline wide" onClick={() => setModal('section')}>
            Add section
          </button>
        )}
        {song.sections.map((s, i) => (
          <div
            key={i}
            className={'sectionRow ' + (s === at(song.sections, tick) && tick >= s.tick ? 'current' : '')}
          >
            <button onClick={() => seek(map.seconds(s.tick))}>
              <i />
              {s.name}
              <span className="grow" />
              <small>{stamp(map.seconds(s.tick))}</small>
            </button>
            <button title="Remove section" onClick={() => update('sections', s, true)}>
              <X />
            </button>
          </div>
        ))}
      </section>
    </aside>
  )
}
export function Modal({ name, close, children, locked }) {
  return (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div role="dialog" aria-label={name}>
        <h2>
          {name}
          <button title="Close" disabled={locked} onClick={close}>
            <X />
          </button>
        </h2>
        {children}
      </div>
    </div>
  )
}
export function Details({ song, meta, attach, pos, close }) {
  const [fields, set] = useState(song.meta)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        meta(fields)
        close()
      }}
    >
      <div className="fields">
        {Object.entries({
          name: 'Title',
          artist: 'Artist',
          album: 'Album',
          year: 'Year',
          genre: 'Genre',
          charter: 'Charter',
          preview_start_time: 'Preview start (ms)',
        }).map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              maxLength={220}
              type={key === 'preview_start_time' ? 'number' : 'text'}
              value={fields[key] ?? ''}
              onChange={(e) => set({ ...fields, [key]: e.target.value })}
            />
          </label>
        ))}
        <button
          type="button"
          className="outline"
          onClick={() => set({ ...fields, preview_start_time: Math.round(pos * 1000) })}
        >
          Use playhead
        </button>
      </div>
      <footer>
        <button type="button" className="outline" onClick={() => attach('album')}>
          <ImagePlus />
          Cover art
        </button>
        <div className="grow" />
        <button className="primary">Apply</button>
      </footer>
    </form>
  )
}
export function Stems({ media, attach, split }) {
  return (
    <>
      <p>
        Use one full mix, or add synchronized instrument files with a backing track. All loaded audio plays
        together.
      </p>
      {media.audio.map((key) => (
        <div className="listRow" key={key}>
          <Music2 />
          {key}
          <span className="grow" />
          <button onClick={() => attach(key.split('.')[0])}>Replace</button>
          <button title="Remove" onClick={() => attach(key.split('.')[0], true)}>
            <Trash2 />
          </button>
        </div>
      ))}
      <footer>
        <select aria-label="Add stem" value="" onChange={(e) => attach(e.target.value)}>
          <option disabled value="">
            + Add audio
          </option>
          {Object.entries(slots).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <div className="grow" />
        <button className="primary" disabled={media.audio.length !== 1} onClick={split}>
          <Scissors />
          Split mix
        </button>
      </footer>
    </>
  )
}
export function Export({ song, media, save }) {
  const [location, setLocation] = useState(),
    [locationError, setLocationError] = useState('')
  useEffect(() => {
    window.studio.locations().then(setLocation)
  }, [])
  const errors = exportErrors(song, media.audio)
  const warnings = []
  if (Number(song.meta.delay) > 0)
    warnings.push(
      'This export adds the chart delay to the event times. Save a project ZIP to keep the original grid.',
    )
  if (Number(song.meta.delay) < 0)
    warnings.push(
      'This export adds silence before each stem and writes 16-bit WAV audio. Save a project ZIP to keep the original files.',
    )
  if (clock(song).seconds(endTick(song)) > media.length && media.length)
    warnings.push('Some notes extend beyond the audio.')
  if (media.failures.length)
    errors.push('Cannot preview ' + media.failures.join(', ') + '. Replace damaged or unsupported audio.')
  if (['DoubleBass', 'DoubleRhythm'].every((p) => difficulties.some((d) => song.notes[d + p].length)))
    warnings.push(
      'Native Groove uses bass when both bass and rhythm are charted. Standard files retain both parts.',
    )
  return (
    <>
      <p>
        Choose a destination for your chart and audio. Exports leave songs.pac unchanged.
      </p>
      {window.studio.gamePlatform && <><p className="batchPath">
        {location?.loader
          ? 'Stage Tour songs · ' + location.loader.folder
          : 'Choose the game folder to see where songs will be saved.'}
      </p>
      <button
        className="outline"
        onClick={async () => {
          try {
            await window.studio.chooseGame()
            setLocation(await window.studio.locations())
            setLocationError('')
          } catch (e) {
            setLocationError(e.message)
          }
        }}
      >
        <FolderOutput />
        Choose game folder
      </button>
      </>}
      {location?.loader && !location.loader.installed && (
        <button
          className="outline"
          onClick={async () => {
            try {
              await window.studio.installGameSupport()
              setLocation(await window.studio.locations())
            } catch (e) {
              setLocationError(e.message)
            }
          }}
        >
          <Gamepad2 />
          Set up FeedForge playback
        </button>
      )}
      {locationError && <p className="error">{locationError}</p>}
      {errors.map((e) => (
        <p className="error" key={e}>
          {e}
        </p>
      ))}
      {warnings.map((e) => (
        <p className="warning" key={e}>
          {e}
        </p>
      ))}
      {[
        [
          Music2,
          'hero',
          'Clone Hero / YARG',
          media.native
            ? 'Export MIDI, stems and artwork to your Songs folder'
            : 'Choose your Songs folder, then scan songs in the game',
        ],
        [FolderOutput, 'folder', 'Song folder', 'Write chart and audio to a folder you choose'],
        [FileArchive, 'zip', 'Stage Tour song ZIP', 'Share one song with its chart, recordings and artwork'],
        [
          FileMusic,
          'native',
          'Native files · Preview',
          'STct chart.bin and STSG song.dat with separate audio',
        ],
        [FolderOutput, 'transfer', 'Playable game folder', 'Copy this entire song folder into FeedForge/Songs on your game PC'],
        ...(window.studio.gamePlatform ? [[Gamepad2, 'game', 'Add to Stage Tour', 'Install or update this song · Ctrl+Shift+S']] : []),
      ].map(([Icon, key, label, help]) => (
        <button key={key} data-export={key} disabled={!!errors.length} className="exportRow" onClick={() => save(key)}>
          <Icon />
          <div>
            {label}
            <small>{help}</small>
          </div>
          <ChevronRight />
        </button>
      ))}
    </>
  )
}
export function Timing({ song, tick, change, map, seek, close }) {
  return (
    <>
      <p>Insert a change at tick {tick}. Then adjust the active tempo or meter in Timing.</p>
      {['tempos', 'signatures'].map((key) => (
        <section key={key}>
          <h3>
            {key === 'tempos' ? 'Tempo' : 'Time signature'}
            <button
              className="outline"
              disabled={song[key].some((e) => e.tick === tick)}
              onClick={() => {
                change({ ...song, [key]: sorted([...song[key], { ...at(song[key], tick), tick }]) })
                close()
              }}
            >
              <Plus />
              Insert
            </button>
          </h3>
          {song[key].map((s) => (
            <div className="listRow" key={s.tick}>
              <button
                onClick={() => {
                  seek(map.seconds(s.tick))
                  close()
                }}
              >
                {stamp(map.seconds(s.tick), true)} · {s.bpm ? s.bpm.toFixed(3) + ' BPM' : s.num + '/' + s.den}
              </button>
              <div className="grow" />
              <button
                disabled={!s.tick}
                onClick={() => change({ ...song, [key]: song[key].filter((x) => x !== s) })}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </section>
      ))}
    </>
  )
}
