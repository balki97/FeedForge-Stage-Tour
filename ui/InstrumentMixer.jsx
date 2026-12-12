import React, { useEffect, useRef, useState } from 'react'
import { gameOptions } from '../core/game-options.mjs'

const fields = gameOptions.filter((field) => field.section === 'Mix')

export default function InstrumentMixer({ root, onSaving }) {
  const [levels, setLevels] = useState(null)
  const [live, setLive] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef({})

  useEffect(() => {
    let active = true,
      sending = false,
      nextRead = 0,
      connected = false
    let writeFailed = false
    async function sync() {
      if (sending) return
      const changes = pending.current
      const writing = Object.keys(changes).length > 0
      if (!writing && Date.now() < nextRead) return
      sending = true
      pending.current = {}
      try {
        const state = await window.studio.instrumentMix(root, changes, writing && connected)
        if (!active) return
        setLevels({ ...state.values, ...pending.current })
        connected = state.live
        setLive(state.live)
        if (writing) writeFailed = false
        if (!writeFailed) setError('')
      } catch (e) {
        if (writing) writeFailed = true
        if (active) setError(e.message.replace(/^Error invoking remote method '[^']+': Error: /, ''))
      } finally {
        sending = false
        nextRead = Date.now() + (writing ? 0 : 1000)
        if (active && !Object.keys(pending.current).length) onSaving(false)
      }
    }
    sync()
    const timer = setInterval(sync, 90)
    return () => {
      active = false
      clearInterval(timer)
      onSaving(false)
    }
  }, [root, onSaving])

  function change(values) {
    Object.assign(pending.current, values)
    onSaving(true)
    setLevels((previous) => ({ ...previous, ...values }))
  }

  return (
    <section className="instrumentMixer" aria-label="Instrument levels">
      <p role="status">
        {!levels
          ? 'Reading instrument levels…'
          : live
            ? 'Connected to Stage Tour · Changes apply while you play.'
            : 'Levels are saved for the next game session.'}
      </p>
      {fields.map((field) => (
        <label className="mixSlider" key={field.key}>
          <span>{field.label}</span>
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            data-mix={field.key}
            disabled={!levels}
            value={levels?.[field.key] ?? 100}
            onChange={(e) => change({ [field.key]: Number(e.target.value) })}
          />
          <output>{levels ? levels[field.key] + '%' : '—'}</output>
        </label>
      ))}
      <p>
        100% is the original mix. Guitar controls lead and rhythm stems. Songs with a single backing track
        have no separate parts to adjust.
      </p>
      <button
        type="button"
        className="outline"
        disabled={!levels}
        onClick={() => change(Object.fromEntries(fields.map((f) => [f.key, 100])))}
      >
        Restore original mix
      </button>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  )
}
