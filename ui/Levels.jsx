import React from 'react'
import { difficulties } from '../core/song.mjs'

export function Levels({ value, onChange, counts, available }) {
  return (
    <div className="levels" role="group" aria-label="Difficulty">
      {difficulties
        .filter((d) => !available || available.includes(d.toLowerCase()))
        .map((d) => {
          const active = d === value
          return (
            <button
              key={d}
              aria-pressed={active}
              className={active ? 'on' : ''}
              data-level={d}
              title={
                counts ? d + ' · ' + (counts[d] ? counts[d].toLocaleString() + ' notes' : 'Empty chart') : d
              }
              onClick={() => onChange(d)}
            >
              {d}
              {counts && <small>{counts[d]?.toLocaleString() || '+'}</small>}
            </button>
          )
        })}
    </div>
  )
}
