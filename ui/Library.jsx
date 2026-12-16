import React, { useState, useEffect, useRef } from 'react'
import {
  LibraryBig,
  ChevronRight,
  FolderOpen,
  Search,
  FileMusic,
  Disc3,
  ArrowLeft,
  ExternalLink,
  Play,
  X,
  RefreshCw,
  AudioLines,
} from 'lucide-react'
import { stamp } from './Timeline.jsx'
import { Levels } from './Levels.jsx'
import './library.css'
const studio = window.studio
const labels = { guitar: 'Lead guitar', bass: 'Groove', '4lpad': 'Arcade 4', '5lpad': 'Arcade 5' }
const simplify = (text) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replaceAll('æ', 'ae')
    .replace(/[^a-z0-9]/g, '')
const errorText = (e) => e.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
function Diagram({ item, back, recordingUrl }) {
  const [data, setData] = useState(),
    [err, error] = useState(''),
    [part, choose] = useState('guitar'),
    [diff, level] = useState('expert')
  const [zoom, scale] = useState(1),
    [url, link] = useState(recordingUrl),
    [delay, offset] = useState(0),
    [position, setPosition] = useState(0)
  const file = useRef(),
    player = useRef(),
    sheet = useRef()
  useEffect(() => {
    let alive = true
    studio
      .reference(item.id)
      .then((d) => {
        if (!alive) return
        const p = Object.keys(d.parts)[0]
        choose(p)
        level(Object.keys(d.parts[p])[0])
        setData(d)
      })
      .catch((e) => {
        if (alive) error(errorText(e))
      })
    return () => {
      alive = false
    }
  }, [item])
  useEffect(
    () => () => {
      if (url && url !== recordingUrl) URL.revokeObjectURL(url)
    },
    [url],
  )
  const view = data?.parts[part]?.[diff]
  function playAt(ms) {
    if (!url) {
      file.current.click()
      return
    }
    player.current.currentTime = Math.max(0, (ms + (+delay || 0)) / 1000)
    player.current.play().catch(() => error('Unable to play this audio file.'))
  }
  return (
    <div className="study">
      <div className="row">
        <button title="Back to library" onClick={back}>
          <ArrowLeft />
        </button>
        <strong>{item.name}</strong>
        <small>{item.artist}</small>
        <div className="grow" />
        {view && (
          <>
            <select
              aria-label="Reference instrument"
              value={part}
              onChange={(e) => {
                const p = e.target.value
                choose(p)
                if (!data.parts[p][diff]) level(Object.keys(data.parts[p])[0])
                sheet.current.scrollTop = 0
              }}
            >
              {Object.keys(data.parts).map((p) => (
                <option key={p} value={p}>
                  {labels[p]}
                </option>
              ))}
            </select>
            <Levels
              available={Object.keys(data.parts[part])}
              value={diff[0].toUpperCase() + diff.slice(1)}
              onChange={(d) => {
                error('')
                level(d.toLowerCase())
                sheet.current.scrollTop = 0
              }}
            />
            <select aria-label="Diagram zoom" value={zoom} onChange={(e) => scale(+e.target.value)}>
              {[1, 1.5, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n * 100}%
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      {err && <p className="error">{err}</p>}
      {!view && !err && <p>Loading community diagram…</p>}
      {view && (
        <>
          <div className="sheet" ref={sheet}>
            <img
              key={view.img}
              alt={'Chart diagram for ' + item.name}
              src={'https://st.rhythmmoth.lol/' + view.img}
              referrerPolicy="no-referrer"
              style={{ width: zoom * 100 + '%' }}
              onError={() => error('Chart image unavailable. Check your connection.')}
            />
          </div>
          <div className="studyControls">
            <div className="row">
              <input
                type="file"
                hidden
                accept="audio/*"
                ref={file}
                onChange={(e) => {
                  if (e.target.files[0]) {
                    link(URL.createObjectURL(e.target.files[0]))
                    error('')
                  }
                }}
              />
              <button className="outline" onClick={() => file.current.click()}>
                <AudioLines />
                {url ? 'Change audio' : 'Pair local audio'}
              </button>
              {url ? (
                <>
                  <audio
                    controls
                    key={url}
                    ref={player}
                    src={url}
                    onTimeUpdate={(e) => setPosition(e.target.currentTime)}
                    onError={() => error('Unsupported recording. Try WAV, MP3 or Ogg.')}
                  />
                  <label>
                    Offset (ms){' '}
                    <input
                      aria-label="Reference offset"
                      type="number"
                      step="10"
                      value={delay}
                      onChange={(e) => offset(e.target.value)}
                    />
                  </label>
                </>
              ) : (
                <small>Play your own recording alongside the diagram. Audio stays on this device.</small>
              )}
              <div className="grow" />
              <button onClick={() => studio.external('paths')}>
                Rhythmmoth <ExternalLink />
              </button>
            </div>
            <div className="row cueList">
              <small>Stage Power</small>
              {view.acts.map((a, i) => (
                <button
                  key={i}
                  disabled={!url}
                  title={url ? a.cue : 'Pair a recording to jump to this cue'}
                  onClick={() => playAt(a.ms)}
                  className={
                    position * 1000 - delay >= a.ms && position * 1000 - delay < a.endMs ? 'on' : 'outline'
                  }
                >
                  {stamp(a.ms / 1000, true)}
                </button>
              ))}
              {!view.acts.length && <small>No activation cues</small>}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
function GameSong({ item, begin, update, study, recordingUrl, nativeReader, readerIssue, wine, setWine }) {
  const [preview, setPreview] = useState(),
    [busy, setBusy] = useState(false),
    [err, error] = useState('')
  const { recording, chart, project } = item.links
  async function action(fn) {
    setBusy(true)
    error('')
    try {
      await fn()
    } catch (e) {
      error(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  function file(slot, remove = false) {
    action(async () => {
      const next = await studio.linkFile(item.index, slot, remove)
      if (next) {
        setPreview(null)
        update(next)
      }
    })
  }
  return (
    <>
      <p>
        {!window.studio.stockPlatform
          ? 'To open a built-in chart and audio, use FeedForge on Windows or Linux x64.'
          : !item.stock
            ? readerIssue || 'Select the full game folder with StageTour_Data and its game libraries. A standalone songs.pac only lists songs.'
            : nativeReader
              ? 'Native Linux · Uses the installed game libraries. Your edits save to a separate project.'
              : wine === ''
                ? 'Install Wine or choose wine or wine64 from your Proton runner’s files/bin folder.'
                : 'Open the installed chart and audio stems. Your edits save to a separate project.'}
      </p>
      {wine !== undefined && (
        <button
          className="outline wide runner"
          disabled={busy}
          onClick={() => action(async () => {
            const selected = await studio.chooseWine()
            if (selected) setWine(selected)
          })}
        >
          {wine ? 'Change runner · ' + wine : 'Choose Wine runner'}
        </button>
      )}
      {window.studio.stockPlatform && item.stock && (
        <button className="primary wide stockOpen" disabled={busy || wine === ''} onClick={() => begin({ stock: item.index })}>
          <FileMusic /> Open game chart and audio
        </button>
      )}
      {recordingUrl && !preview && (
        <audio
          aria-label="Linked recording"
          controls
          src={recordingUrl}
          onError={() => error('Cannot play this recording. Try WAV or Ogg.')}
        />
      )}
      {item.category === 'Song' && (
        <>
          {!preview ? (
            <button
              disabled={busy}
              className="outline wide listen"
              onClick={() => action(async () => setPreview(await studio.preview(item.id)))}
            >
              <Play /> {busy ? 'Loading…' : 'Preview on Apple Music'}
            </button>
          ) : (
            <>
              <iframe
                title="Apple Music song preview"
                src={
                  'https://embed.music.apple.com/us/album/song/' +
                  preview.album +
                  '?i=' +
                  preview.track +
                  '&theme=dark'
                }
                allow="autoplay; encrypted-media"
                sandbox="allow-scripts allow-same-origin"
                referrerPolicy="no-referrer"
              />
              <button className="wide" onClick={() => setPreview(null)}>
                Close preview
              </button>
            </>
          )}
          <small>Online album preview only. It cannot be saved or used as a chart soundtrack.</small>
          <button className="outline wide diagram" onClick={study}>
            View chart diagram
          </button>
          <small>Rhythmmoth reference image · View only</small>
        </>
      )}
      {err && (
        <p role="alert" className="error">
          {err}
        </p>
      )}
      <h3>Editable copy</h3>
      {project && (
        <button
          className="primary wide reopen"
          title={project}
          onClick={() => begin({ linked: item.index, project: true })}
        >
          Reopen saved project
        </button>
      )}
      {['recording', 'chart'].map((slot) => (
        <div className="row linkRow" key={slot}>
          <button
            disabled={busy}
            onClick={() => file(slot)}
            title={item.links[slot] || 'Choose local ' + slot}
          >
            {slot === 'chart' ? <FileMusic /> : <AudioLines />}
            <span>{item.links[slot] || 'Link local ' + slot}</span>
          </button>
          {item.links[slot] && (
            <button title={'Unlink ' + slot} disabled={busy} onClick={() => file(slot, true)}>
              <X />
            </button>
          )}
        </div>
      ))}
      {recording && chart && <small>Linked audio replaces the chart’s own audio in the editor.</small>}
      <button
        className={(project ? 'outline' : 'primary') + ' wide editSong'}
        disabled={busy}
        onClick={() => begin({ linked: item.index })}
      >
        {chart ? 'Edit linked chart' : recording ? 'Chart this recording' : 'Start blank chart'}
      </button>
    </>
  )
}
export function Library({ begin, initial }) {
  const [data, setData] = useState(initial),
    [selected, setSelected] = useState(),
    [query, search] = useState(''),
    [filter, setFilter] = useState('All')
  const [busy, setBusy] = useState(false),
    [err, error] = useState(''),
    [study, show] = useState()
  async function browse(mode) {
    setBusy(true)
    error('')
    try {
      const next = await studio.browse(mode)
      if (next) {
        setData(next)
        search('')
        setFilter('All')
        setSelected(null)
      }
    } catch (e) {
      error(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (!initial) browse('last')
  }, [])
  const rows = data?.entries ?? []
  const list = rows
    .filter(
      (s) =>
        (filter === 'All' || s.category === filter) &&
        simplify(s.artist + s.name + s.id).includes(simplify(query)),
    )
    .sort((a, b) => a.artist.localeCompare(b.artist) || a.name.localeCompare(b.name))
  const item = list.find((i) => i.index === selected) ?? list[0]
  const [recordingUrl, setUrl] = useState()
  useEffect(() => {
    let alive = true,
      url
    setUrl(undefined)
    if (item?.links.recording)
      studio
        .recording(item.index)
        .then((bytes) => {
          if (alive) {
            url = URL.createObjectURL(new Blob([bytes]))
            setUrl(url)
          }
        })
        .catch((e) => {
          if (alive) error(errorText(e))
        })
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [item])
  if (study) return <Diagram item={study} back={() => show(null)} recordingUrl={recordingUrl} />
  return (
    <div className="catalog">
      <div className="row">
        <button className="outline" disabled={busy} onClick={() => browse('folder')}>
          <FolderOpen />
          Choose folder
        </button>
        <button className="outline" disabled={busy} onClick={() => browse('pac')}>
          <Disc3 />
          Open .pac
        </button>
        <div className="grow" />
        {busy ? (
          <small>Reading library…</small>
        ) : (
          data && (
            <>
              <small>
                {data.label} · {rows.length} entries
              </small>
              <button title="Refresh library" onClick={() => browse('last')}>
                <RefreshCw />
              </button>
            </>
          )
        )}
      </div>
      {err && <p className="error">{err}</p>}
      {!data ? (
        <div className="catalogEmpty">
          <LibraryBig />
          <h1>Browse your songs</h1>
          <p>
            Select a Stage Tour installation, songs.pac, or a folder of custom charts. FeedForge remembers
            this location on this PC.
          </p>
        </div>
      ) : (
        <div className="catalogGrid">
          <div className="catalogLeft">
            <label className="finder">
              <Search />
              <input
                autoFocus
                aria-label="Search library"
                placeholder="Find a song or artist"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <div className="catalogFilters">
              {['All', 'Song', 'Custom', 'Tutorial', 'Calibration'].map((f) => {
                const total = rows.filter((s) => f === 'All' || s.category === f).length
                return total ? (
                  <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                    {f === 'Song' ? 'Songs' : f === 'Tutorial' ? 'Lessons' : f} {total}
                  </button>
                ) : null
              })}
            </div>
            <div className="catalogList" key={filter + query}>
              {!list.length && <p>No matches for this search.</p>}
              {list.map((s) => (
                <button
                  key={s.index}
                  className={item === s ? 'on' : ''}
                  onClick={() => setSelected(s.index)}
                  onDoubleClick={() =>
                    s.editable ? begin({ index: s.index }) : window.studio.stockPlatform && s.stock && data.wine !== '' && begin({ stock: s.index })
                  }
                >
                  {s.editable ? <FileMusic /> : <Disc3 />}
                  <div>
                    <strong>{s.name}</strong>
                    <small>{s.artist}</small>
                  </div>
                  <span>{s.editable ? 'Local' : s.category === 'Song' ? 'PAC' : s.category}</span>
                  <ChevronRight />
                </button>
              ))}
            </div>
          </div>
          {item && (
            <div className="catalogDetail" key={item.index}>
              <h3>{item.editable ? 'Local chart' : 'Stage Tour · ' + item.category}</h3>
              <h1>{item.name}</h1>
              <div>{item.artist}</div>
              <code>{item.id}</code>
              {item.sections && (
                <details className="pacInfo">
                  <summary>Package details · {(item.entryBytes / 1048576).toFixed(2)} MiB</summary>
                  <dl>
                    {Object.entries({
                      Format: data.packageInfo.magic + ' · ' + data.packageInfo.version,
                      'Package bytes': data.packageInfo.size,
                      'Directory offset': data.packageInfo.directoryOffset,
                      'Directory entries': data.packageInfo.count,
                      'Record offset': item.recordOffset,
                      'Record bytes': item.recordBytes,
                      'Chart · offset / stored bytes':
                        item.sections[0].offset + ' / ' + item.sections[0].bytes,
                      'Audio · offset / stored bytes':
                        item.sections[1].offset + ' / ' + item.sections[1].bytes,
                    }).map(([label, value]) => (
                      <React.Fragment key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </React.Fragment>
                    ))}
                  </dl>
                </details>
              )}
              {item.editable ? (
                <>
                  <p>
                    {item.hasProject
                      ? 'Reopen the editable project with its original audio and authored difficulties.'
                      : 'Open ' + item.type + ' with its available audio and artwork in the editor.'}
                  </p>
                  <button className="primary wide" onClick={() => begin({ index: item.index })}>
                    <FileMusic />
                    Open in editor
                  </button>
                </>
              ) : (
                <GameSong
                  item={item}
                  nativeReader={data.nativeReader}
                  readerIssue={data.readerIssue}
                  wine={data.wine}
                  setWine={(wine) => setData((prev) => ({ ...prev, wine }))}
                  begin={begin}
                  recordingUrl={recordingUrl}
                  study={() => show(item)}
                  update={(links) =>
                    setData((prev) => ({
                      ...prev,
                      entries: prev.entries.map((e) => (e.index === item.index ? { ...e, links } : e)),
                    }))
                  }
                />
              )}
            </div>
          )}
        </div>
      )}
      {data?.version && (
        <div className="songLocation">
          <small>Projects · {data.projectDir}</small>
          <small>
            {data.loader
              ? data.loader.name + ' · ' + data.loader.folder
              : 'Choose your Stage Tour installation in Batch convert to see its song folder.'}
          </small>
        </div>
      )}
    </div>
  )
}
