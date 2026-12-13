import React, { useEffect, useState } from 'react'
import { AudioLines, FolderOpen, Gamepad2, Layout, Library, Monitor, Palette, Play, Volume2 } from 'lucide-react'
import InstrumentMixer from './InstrumentMixer.jsx'
import { gameOptions } from '../core/game-options.mjs'

const studio = window.studio
const groups = { Playback: Volume2, 'Instrument mix': AudioLines, Library, Appearance: Palette, Display: Monitor, 'Tour HUD': Layout }

export default function GameTools({ lock, onUpdates }) {
  const [state, setState] = useState(null)
  const [edits, setEdits] = useState({})
  const [group, setGroup] = useState('Playback')
  const [mixSaving, setMixSaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const loader = state?.loader
  const changed = Object.keys(edits).length > 0

  async function refresh() {
    setState(await studio.gameTools())
    setEdits({})
  }
  async function action(work) {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      await work()
    } catch (e) {
      setError(e.message.replace(/^Error invoking remote method '[^']+': Error: /, ''))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    action(refresh)
  }, [])
  useEffect(() => {
    lock(busy || changed || mixSaving)
    return () => lock(false)
  }, [busy, changed, mixSaving, lock])

  function change(key, value) {
    setStatus('')
    setEdits((previous) => {
      const next = { ...previous, [key]: value }
      if (value === state.values[key]) delete next[key]
      return next
    })
  }
  async function save(event) {
    event.preventDefault()
    if (group === 'Instrument mix') return
    await action(async () => {
      setState(await studio.writeGameTools(loader.root, edits, state.values))
      setEdits({})
      setStatus('Settings saved. They take effect the next time Stage Tour starts.')
    })
  }
  return (
    <div className="gameTools">
      <div className="toolsInstall">
        <strong>
          {loader?.installed
            ? 'Game tools installed'
            : loader?.updateAvailable
              ? 'Game tools update available'
              : loader
                ? 'Game tools are not installed'
                : state
                  ? 'Choose a Stage Tour installation'
                  : 'Loading game tools…'}
        </strong>
        {loader && <small className="toolsPath">{loader.root}</small>}
        {!loader && state && studio.platform !== 'win32' && (
          <p>{studio.platform === 'darwin'
            ? 'Select the Windows game folder inside your CrossOver or Wine bottle. Stage Tour has no native Mac build.'
            : 'Select the folder containing StageTour for native Linux or StageTour.exe for Proton. In Steam, choose Manage → Browse local files.'}</p>
        )}
        {loader?.installed && loader.help && (
          <div className="toolsActions">
            <span role="status">{loader.active ? 'Connected to the in-game plugin' : 'Waiting for Stage Tour'}</span>
            <button className="outline" type="button" disabled={busy || changed || mixSaving}
              onClick={() => action(refresh)}>Check connection</button>
          </div>
        )}
        {loader?.issue && <p className="error">{loader.issue}</p>}
        {loader?.help && !loader.issue && (
          <div className="runtimeHelp">
            <b>{{linux: 'Native Linux', proton: 'Steam Proton', wine: 'CrossOver / Wine'}[loader.mode]}</b>
            <p>{loader.help}</p>
            {loader.launchOption && <div>
              <code>{loader.launchOption}</code>
              <button className="outline" type="button" disabled={busy} onClick={() => action(async () => {
                await studio.copyLaunchOption(loader.root)
                setStatus('Copied. Paste into Steam launch options.')
              })}>Copy launch option</button>
            </div>}
          </div>
        )}
        <div className="toolsActions">
          {loader && <button className="primary launchGame" disabled={busy || changed || mixSaving}
            onClick={() => action(async () => { await studio.launchGame(loader.root); setStatus('Launch requested. Press F9 in the game to check the plugin.') })}>
            <Play /> Launch Stage Tour
          </button>}
          <button
            className="outline"
            disabled={busy || changed || mixSaving}
            onClick={() =>
              action(async () => {
                await studio.chooseGame()
                await refresh()
              })
            }
          >
            <FolderOpen /> Choose game folder
          </button>
          {loader && <button disabled={busy || changed || mixSaving}
            onClick={() => action(() => studio.revealDestination('game'))}>Open songs folder</button>}
          <button disabled={busy || changed || mixSaving} onClick={onUpdates}>Check for updates</button>
          {loader && !loader.installed && !loader.issue && (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                action(async () => {
                  await studio.installGameSupport(loader.root)
                  await refresh()
                })
              }
            >
              {loader.updateAvailable ? 'Update game tools' : 'Install game tools'}
            </button>
          )}
          {loader?.installed && (
            <button
              disabled={busy || changed || mixSaving}
              onClick={() =>
                action(async () => {
                  await studio.removeGameSupport()
                  await refresh()
                })
              }
            >
              Remove game tools
            </button>
          )}
        </div>
      </div>
      {loader?.installed && (
        <form onSubmit={save}>
          <p className="inGameShortcut"><Gamepad2 aria-hidden="true" /> In Stage Tour, press <kbd>F9</kbd> for the mixer and game options. Rebind controls from the main menu.</p>
          <div className="toolsGroups" role="group" aria-label="Game settings">
            {Object.entries(groups).map(([item, Icon]) => (
              <button
                key={item}
                type="button"
                disabled={mixSaving}
                aria-pressed={group === item}
                onClick={() => setGroup(item)}
              >
                <Icon aria-hidden="true" /> {item}
              </button>
            ))}
          </div>
          {group === 'Instrument mix' ? (
            <InstrumentMixer root={loader.root} onSaving={setMixSaving} />
          ) : (
            <>
              <fieldset disabled={busy}>
                {gameOptions
                  .filter((field) => field.group === group)
                  .map((field) => {
                    const value = edits[field.key] ?? state.values[field.key]
                    return (
                      <label className="toolsSetting" key={field.key}>
                        {field.label}
                        {typeof field.default === 'boolean' ? (
                          <input
                            data-option={field.key}
                            type="checkbox"
                            checked={value}
                            onChange={(e) => change(field.key, e.target.checked)}
                          />
                        ) : field.choices ? (
                          <select data-option={field.key} value={value} onChange={(e) => change(field.key, Number(e.target.value))}>
                            {field.choices.map((name, i) => <option key={name} value={i}>{name}</option>)}
                          </select>
                        ) : typeof field.default === 'number' ? (
                          <input
                            data-option={field.key}
                            type="number"
                            required
                            min={field.min}
                            max={field.max}
                            step="1"
                            value={value}
                            onChange={(e) =>
                              change(field.key, e.target.value === '' ? '' : Number(e.target.value))
                            }
                          />
                        ) : (
                          <input
                            data-option={field.key}
                            type="color"
                            value={value}
                            onChange={(e) => change(field.key, e.target.value.toUpperCase())}
                          />
                        )}
                      </label>
                    )
                  })}
              </fieldset>
              <p>Close Stage Tour before saving. The game reads these settings on launch.</p>
              <div className="toolsActions">
                <button
                  type="button"
                  className="outline"
                  disabled={busy || changed || mixSaving}
                  onClick={() =>
                    action(async () => {
                      await studio.showGameConfig(loader.root)
                      await refresh()
                    })
                  }
                >
                  Show config file
                </button>
                <button type="button" disabled={busy} onClick={() => action(refresh)}>
                  {changed ? 'Discard and reload' : 'Reload'}
                </button>
                <button className="primary" disabled={busy || !changed}>
                  Save changes
                </button>
              </div>
            </>
          )}
        </form>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {status && <p role="status">{status}</p>}
    </div>
  )
}
