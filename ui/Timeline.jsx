import React, { useState, useRef, useEffect, useMemo } from 'react'
import { Hand, FlipHorizontal2, Disc } from 'lucide-react'
import { bars, snap, changeNote } from '../core/song.mjs'
import { fretNames, previewFrets } from '../core/frets.mjs'
import { MousePointer2, Pencil, Minus, Plus, Eraser, Grid2x2, Magnet } from 'lucide-react'
export const stamp = (s, ms = false) => {
  const t = Math.max(0, Math.round(s * 1000))
  return (
    Math.floor(t / 60000) +
    ':' +
    String(Math.floor(t / 1000) % 60).padStart(2, '0') +
    (ms ? '.' + String(t % 1000).padStart(3, '0') : '')
  )
}
function Wave({ audio, start, end, map, width, overview = false }) {
  const ref = useRef()
  useEffect(() => {
    const canvas = ref.current,
      w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const dpr = window.devicePixelRatio
    canvas.width = w * dpr
    canvas.height = h * dpr
    const ctx = canvas.getContext('2d')
    ctx.scale(dpr, dpr)
    ctx.fillStyle = overview ? '#97aeb8' : '#aecbd6'
    const { length, peaks } = audio
    if (!length) return
    function sample(x) {
      const val = start + (x / w) * (end - start)
      return Math.floor(((overview ? val : map.seconds(val)) / length) * peaks.length)
    }
    for (let x = 0; x < w; x += 2) {
      let level = 0
      const left = sample(x),
        right = sample(x + 2)
      for (let k = Math.max(0, left); k < Math.min(peaks.length, Math.max(left + 1, right)); k++)
        level = Math.max(level, peaks[k])
      const height = Math.max(1, Math.pow(level, 0.76) * (h - 6))
      ctx.fillRect(x, (h - height) / 2, 1.4, height)
    }
  }, [audio, start, end, width, map, overview])
  return <canvas ref={ref} />
}
const colors = ['#58d69c', '#ff697f', '#f5cd64', '#619dfb', '#ff985a', '#bce7f7']
export function Timeline({
  song,
  track,
  notes,
  drums,
  map,
  audio,
  pos,
  duration,
  playing,
  seek,
  edit,
  techniques,
  markNote,
  div,
  setDiv,
  loop,
  goTo,
  tool,
  setTool,
  zoom,
  setZoom,
}) {
  const r = song.resolution,
    span = zoom * r
  const board = useRef(),
    [width, resize] = useState(800)
  const [from, scroll] = useState(0),
    [drag, setDrag] = useState(),
    [ghost, setGhost] = useState()
  const cursor = map.tick(pos)
  const lanes = drums
    ? [
        0,
        1,
        2,
        3,
        4,
        ...(Object.entries(song.notes).some(([k, v]) => k.endsWith('Drums') && v.some((n) => n.lane === 5)) ||
        song.meta.five_lane_drums === '1'
          ? [5]
          : []),
      ]
    : [0, 1, 2, 3, 4, 7]
  const laneColors = drums ? [colors[4], colors[1], colors[2], colors[3], colors[0], colors[5]] : colors
  const labels = drums
    ? ['Kick', 'Red', 'Yellow', 'Blue', 'Green', '5th']
    : ['Green', 'Red', 'Yellow', 'Blue', 'Orange', 'Open']
  const frets = useMemo(() => drums ? null : previewFrets(song, track), [song, track, drums])
  const laneOf = (n) => n.lane === 0 && frets?.get(n)?.open ? 7 : n.lane
  const start = Math.max(0, Math.min(Math.max(map.tick(duration) - span, 0), from)),
    end = start + span
  const pct = (tick) => ((tick - start) / span) * 100 + '%'
  const tickOf = (e) => start + ((e.clientX - board.current.getBoundingClientRect().left) / width) * span
  const timeOf = (e) => Math.max(0, map.seconds(tickOf(e)))
  const show = (t) => scroll(Math.max(0, t - span * 0.22))
  useEffect(() => {
    const observer = new ResizeObserver(() => resize(board.current.clientWidth))
    observer.observe(board.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (playing && (cursor > end || (cursor < start && cursor >= 0))) show(cursor)
  }, [playing, cursor, start, end])
  useEffect(() => {
    if (cursor < start || cursor > end) show(cursor)
  }, [goTo, zoom])
  const visible = useMemo(
    () => notes.filter((n) => n.tick + n.len >= start && n.tick <= end),
    [notes, start, end],
  )
  const divisions = useMemo(() => {
    const lines = []
    for (const bar of bars(song, start, end)) {
      const step = div ? (4 * r) / div : bar.beat
      if ((width * step) / span > 7)
        for (let t = bar.start + step; t < bar.end; t += step)
          if (t >= start && t <= end) lines.push(<i className="sub" key={'s' + t} style={{ left: pct(t) }} />)
      for (let t = bar.start; t < bar.end; t += bar.beat)
        if (t >= start && t <= end)
          lines.push(
            <i className={t === bar.start ? 'major' : 'beat'} key={'b' + t} style={{ left: pct(t) }}>
              {t === bar.start && <b>{bar.index}</b>}
            </i>,
          )
    }
    return lines
  }, [start, end, width, div, song.signatures])
  function hover(e, lane) {
    const t = tickOf(e)
    if (drag) {
      setDrag({ ...drag, len: Math.max(0, snap(song, t, div) - drag.tick) })
      return
    }
    setGhost(e.target.closest('.gem') ? null : { tick: snap(song, t, div), lane, len: 0 })
  }
  function down(e, lane) {
    e.preventDefault()
    const t = tickOf(e)
    let hit
    for (const n of visible) {
      if (laneOf(n) !== lane || Math.abs(n.tick - t) > (span * 11) / width) continue
      if (!hit || Math.abs(n.tick - t) < Math.abs(hit.tick - t)) hit = n
    }
    if (tool === 'seek' && e.button !== 2) {
      seek(timeOf(e), false)
      return
    }
    if (e.button === 2 || tool === 'erase') {
      const n = hit ?? visible.find((n) => laneOf(n) === lane && n.tick <= t && n.tick + n.len >= t)
      if (n) edit(changeNote(notes, n, true))
      return
    }
    if (tool === 'tap' || tool === 'flip' || tool === 'cymbal') {
      if (hit) markNote(hit, tool === 'tap' ? 6 : 5)
      return
    }
    if (hit && !e.shiftKey) {
      edit(changeNote(notes, hit, true))
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ ...hit, tick: hit?.tick ?? snap(song, t, div), lane, len: 0 })
  }
  function finish() {
    if (drag) {
      edit(changeNote(notes, drag))
      setDrag(null)
    }
  }
  const marker = drag ?? (tool === 'draw' ? ghost : null)
  function gem(n, i, preview = false) {
    const style = frets?.get(n)?.style
    const name = fretNames[style]
    const cymbal = drums && (n.cymbal || techniques?.some((e) => e.tick === n.tick && e.value === 64 + n.lane))
    return (
      <div
        className={'gem' + (preview ? ' ghost' : '') + (cymbal ? ' cymbal' : '')}
        key={i}
        data-technique={name}
        style={{ left: pct(n.tick), width: (n.len / span) * 100 + '%' }}
      >
        <span title={name} aria-label={name} />
      </div>
    )
  }
  return (
    <main className="editor">
      <div className="toolbar">
        <div className="group">
          {[
            [MousePointer2, 'seek', 'Seek'],
            [Pencil, 'draw', 'Draw'],
            [Eraser, 'erase', 'Erase'],
            ...(!techniques
              ? []
              : drums
                ? [[Disc, 'cymbal', 'Toggle cymbal']]
                : [
                    [FlipHorizontal2, 'flip', 'Flip HOPO / strum', 'Flip HOPO'],
                    [Hand, 'tap', 'Toggle tap', 'Tap'],
                  ]),
          ].map(([Icon, key, label, text]) => (
            <button
              title={label}
              aria-label={label}
              aria-pressed={key === tool}
              key={key}
              className={key === tool ? 'on' : ''}
              onClick={() => setTool(key)}
            >
              <Icon />
              {text && <span>{text}</span>}
            </button>
          ))}
        </div>
        <span className="line" />
        <Magnet size={16} />
        <select aria-label="Snap" title="Grid snap" value={div} onChange={(e) => setDiv(+e.target.value)}>
          {[0, 4, 8, 12, 16, 24, 32, 48, 64].map((v) => (
            <option value={v} key={v}>
              {v ? '1/' + v : 'Free'}
            </option>
          ))}
        </select>
        <div className="grow" />
        {!drums && (
          <div className="fretLegend" aria-label="Note types">
            {fretNames.map((name) => (
              <span key={name}><i data-technique={name} />{name}</span>
            ))}
          </div>
        )}
        <div className="grow" />
        <button title="Zoom out" disabled={zoom >= 64} onClick={() => setZoom(zoom * 2)}>
          <Minus />
        </button>
        <span className="mono zoom">{16 / zoom}×</span>
        <button title="Zoom in" disabled={zoom <= 2} onClick={() => setZoom(zoom / 2)}>
          <Plus />
        </button>
      </div>
      <div
        className="score"
        onContextMenu={(e) => e.preventDefault()}
        onWheel={(e) => {
          if (e.ctrlKey) {
            setZoom(Math.max(2, Math.min(64, zoom * (e.deltaY > 0 ? 2 : 0.5))))
            return
          }
          scroll(
            Math.min(
              Math.max(0, map.tick(duration) - span),
              Math.max(0, start + (Math.sign(e.deltaY || e.deltaX) * r * zoom) / 8),
            ),
          )
        }}
      >
        <div className="laneHead">
          <div className="rulerLabel">
            <Grid2x2 size={16} />
          </div>
          {labels.slice(0, lanes.length).map((name, i) => (
            <div key={name} style={{ '--lane': laneColors[i] }} title={name}>
              <kbd>{i === 5 && !drums ? 'O' : i + 1}</kbd>
            </div>
          ))}
        </div>
        <div className="board" ref={board}>
          {techniques
            ?.filter((e) => e.value === 2 && e.tick + e.len >= start && e.tick < end)
            .map((e, i) => (
              <div
                className="powerBand"
                key={i}
                style={{ left: pct(e.tick), width: (e.len / span) * 100 + '%' }}
              />
            ))}
          <div
            className="ruler"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              seek(timeOf(e), false)
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1) seek(timeOf(e), false)
            }}
          >
            <div className="markers">
              {song.sections.map((s, i) =>
                s.tick < end && (song.sections[i + 1]?.tick ?? Infinity) > start ? (
                  <span
                    key={i}
                    style={{
                      left: pct(Math.max(start, s.tick)),
                      width:
                        (Math.min(
                          end - Math.max(start, s.tick),
                          (song.sections[i + 1]?.tick ?? end) - Math.max(start, s.tick),
                        ) /
                          span) *
                          100 +
                        '%',
                    }}
                  >
                    {s.name}
                  </span>
                ) : null,
              )}
            </div>
            <Wave {...{ audio, start, end, width, map }} />
          </div>
          <div className="grid">{divisions}</div>
          {loop && (
            <div
              className="range"
              style={{
                left: pct(map.tick(loop[0])),
                width: ((map.tick(loop[1]) - map.tick(loop[0])) / span) * 100 + '%',
              }}
            />
          )}
          {lanes.map((lane, i) => (
            <div
              className={'lane ' + tool}
              data-lane={lane}
              key={lane}
              style={{ '--lane': laneColors[i] }}
              onPointerDown={(e) => down(e, lane)}
              onPointerMove={(e) => hover(e, lane)}
              onPointerLeave={() => setGhost(null)}
              onPointerUp={finish}
              onPointerCancel={() => setDrag(null)}
            >
              {visible.filter((n) => n.lane === lane).map((n, j) => gem(n, j))}
              {marker?.lane === lane && gem(marker, 'm', true)}
            </div>
          ))}
          <div className="needle" style={{ left: pct(cursor) }} />
        </div>
      </div>
      <div
        className="navigator"
        title="Click or drag to seek"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          seek((duration * e.nativeEvent.offsetX) / e.currentTarget.clientWidth)
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) seek((duration * e.nativeEvent.offsetX) / e.currentTarget.clientWidth)
        }}
      >
        <Wave {...{ audio, width, map, overview: true, start: 0, end: duration }} />
        <div
          className="viewport"
          style={{
            left: (map.seconds(start) / duration) * 100 + '%',
            width: ((map.seconds(end) - map.seconds(start)) / duration) * 100 + '%',
          }}
        />
        <i style={{ left: (pos / duration) * 100 + '%' }} />
      </div>
      <div className="times">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <span key={f}>{stamp(f * duration)}</span>
        ))}
      </div>
    </main>
  )
}
