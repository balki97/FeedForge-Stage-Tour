import React, { useEffect, useRef, useState } from 'react'
import { FolderOpen, Files, Gamepad2, Check, SkipForward, CircleAlert } from 'lucide-react'
import { renderStreams } from './game-media.js'
const studio = window.studio
const clean = (e) => e.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
const basename = (p) => p.split(/[\\/]/).at(-1)

export default function Batch({ lock }) {
  const [locations, setLocations] = useState({}),
    [mode, setMode] = useState(studio.gamePlatform ? 'game' : 'folder'),
    [plan, setPlan] = useState(),
    [results, setResults] = useState([]),
    [progress, setProgress] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [page, setPage] = useState(0),
    [stopping, setStopping] = useState(false)
  const stop = useRef(false)
  const folder = mode === 'game' ? locations.loader?.folder : locations.exportDir
  const active = progress !== null
  useEffect(() => {
    studio
      .locations()
      .then(setLocations)
      .catch((e) => setError(clean(e)))
  }, [])
  async function action(fn) {
    setError('')
    setBusy(true)
    lock(true)
    try {
      await fn()
    } catch (e) {
      setError(clean(e))
    } finally {
      setBusy(false)
      lock(false)
    }
  }
  async function pickTarget() {
    await (mode === 'game' ? studio.chooseGame() : studio.batchFolder())
    setLocations(await studio.locations())
  }
  async function pickSources(kind) {
    const p = await studio.batchSources(kind, folder)
    if (p) {
      setPlan(p)
      setPage(0)
      setResults([])
    }
  }
  async function run() {
    let started = false
    stop.current = false
    setStopping(false)
    try {
      await studio.startBatch(mode, folder)
      started = true
      setResults([])
      for (let i = 0; i < plan.files.length && !stop.current; i++) {
        setProgress(i)
        setPage(Math.floor(i / 25))
        let row
        try {
          row = await studio.convertBatchItem(i)
          if (row.groups) row = await studio.convertBatchItem(i, await renderStreams(row.groups, row.delay))
        } catch (e) {
          row = { status: 'needs attention', detail: clean(e) }
        }
        setResults((prev) => [...prev, row])
      }
    } finally {
      if (started) await studio.endBatch()
      setProgress(null)
    }
  }
  const counts = results.reduce((n, r) => ((n[r.status] = (n[r.status] ?? 0) + 1), n), {})
  const pageCount = Math.ceil((plan?.files.length ?? 0) / 25)
  return (
    <div className="batch">
      <label htmlFor="batch-target">Destination</label>
      <div className="batchActions">
        <select
          id="batch-target"
          value={mode}
          disabled={busy}
          onChange={(e) => {
            setMode(e.target.value)
            setResults([])
          }}
        >
          {studio.gamePlatform && <option value="game">Stage Tour songs</option>}
          <option value="folder">Another folder</option>
        </select>
        <button className="outline" disabled={busy} onClick={() => action(pickTarget)}>
          <FolderOpen />
          {mode === 'game' ? 'Choose game folder' : 'Choose folder'}
        </button>
      </div>
      <p className="batchPath">
        {folder ??
          (mode === 'game'
            ? 'Choose your Stage Tour installation folder.'
            : 'Choose where converted songs should be written.')}
      </p>
      {mode === 'game' && folder && !locations.loader?.installed && (
        <button
          disabled={busy}
          className="outline"
          onClick={() =>
            action(async () => {
              await studio.installGameSupport()
              setLocations(await studio.locations())
            })
          }
        >
          <Gamepad2 />
          Set up FeedForge playback
        </button>
      )}
      {mode === 'game' && locations.loader?.installed && (
        <button
          className="outline"
          disabled={busy}
          onClick={() =>
            action(async () => {
              await studio.removeGameSupport()
              setLocations(await studio.locations())
            })
          }
        >
          Remove FeedForge playback
        </button>
      )}
      {mode === 'game' && locations.loader?.installed && (
        <p>To rebind keys or gamepad buttons, open Gameplay controls with F9 in the Stage Tour main menu.</p>
      )}
      <label>Source songs</label>
      <div className="batchActions">
        <button className="outline" disabled={busy} onClick={() => action(() => pickSources('folder'))}>
          <FolderOpen />
          Choose source folder
        </button>
        <button className="outline" disabled={busy} onClick={() => action(() => pickSources('files'))}>
          <Files />
          Choose files
        </button>
      </div>
      <p>
        {plan
          ? plan.files.length + ' songs found · ' + plan.source
          : 'Select Rocksmith, FeedPak, Guitar Pro, Clone Hero or YARG files. Folders include their subfolders.'}
      </p>
      {plan?.warnings.length > 0 && (
        <details>
          <summary>{plan.warnings.length} scan issues</summary>
          {plan.warnings.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
        </details>
      )}
      {!!plan?.files.length && (
        <>
          <div className="batchList">
            {plan.files.slice(page * 25, page * 25 + 25).map((file, j) => {
              const i = page * 25 + j,
                r = results[i],
                label = r?.status ?? (progress === i ? 'converting' : 'queued')
              const Icon =
                r?.status === 'converted'
                  ? Check
                  : r?.status === 'skipped'
                    ? SkipForward
                    : r
                      ? CircleAlert
                      : Files
              return (
                <div className="batchItem" key={file}>
                  <Icon />
                  <div>
                    <strong title={file}>
                      {basename(file).match(/^(notes\.|song\.dat$|chart\.bin$)/i)
                        ? basename(file.substring(0, file.lastIndexOf(basename(file)) - 1))
                        : basename(file)}
                    </strong>
                    <small title={file}>{r?.output ?? file}</small>
                    {r?.detail && <small>{r.detail}</small>}
                  </div>
                  <span>{label}</span>
                </div>
              )
            })}
          </div>
          {pageCount > 1 && (
            <div className="batchActions">
              <button disabled={page === 0} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <small>
                Page {page + 1} of {pageCount}
              </small>
              <button disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          )}
        </>
      )}
      {active && <progress max={plan.files.length} value={results.length} />}
      {!!results.length && (
        <p aria-live="polite">
          {counts.converted ?? 0} converted · {counts.skipped ?? 0} skipped · {counts['needs attention'] ?? 0}{' '}
          need attention
          {!active && results.length < plan.files.length
            ? ' · ' + (plan.files.length - results.length) + ' pending'
            : ''}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <footer>
        {!!folder && (
          <button disabled={busy} onClick={() => action(() => studio.revealDestination(mode))}>
            <FolderOpen />
            Open destination
          </button>
        )}
        {active ? (
          <button
            disabled={stopping}
            onClick={() => {
              stop.current = true
              setStopping(true)
            }}
          >
            {stopping ? 'Stopping after this song' : 'Stop after this song'}
          </button>
        ) : (
          <button
            className="primary"
            disabled={busy || !folder || !plan?.files.length}
            onClick={() => action(run)}
          >
            {busy ? 'Working…' : 'Convert ' + (plan?.files.length ?? 0) + ' songs'}
          </button>
        )}
      </footer>
    </div>
  )
}
