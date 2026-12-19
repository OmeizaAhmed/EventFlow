/* Each pair draws the two shades of one geometric tile on a 24-unit grid. */
const patterns = [
  ['M0 0 12 12 0 8ZM24 0 12 12 16 0ZM24 24 12 12 24 16ZM0 24 12 12 8 24Z',
   'M0 0 12 12 8 0ZM24 0 12 12 24 8ZM24 24 12 12 16 24ZM0 24 12 12 0 16Z'],
  ['M0 12 12 0V12ZM12 0H24L12 12ZM0 24 12 12V24ZM12 12H24L18 18Z',
   'M0 12H12L0 24ZM12 0 18 0 12 12ZM12 12H24L18 16Z'],
  ['M0 0H8V8H0ZM16 0H24V8H16ZM8 8H16V16H8ZM0 16H8V24H0ZM16 16H24V24H16Z',
   'M8 0H16V8H8ZM0 8H8V16H0ZM16 8H24V16H16ZM8 16H16V24H8Z'],
  ['M0 0 12 12 0 24ZM24 0 12 12 24 24Z', 'M0 0H24L12 12ZM0 24H24L12 12Z'],
  ['M0 16H8V24H0ZM8 8H16V16H8ZM16 0H24V8H16Z', 'M0 8H8V16H0ZM8 0H16V8H8ZM8 16H16V24H8ZM16 8H24V16H16Z'],
  ['M0 0H12V12ZM24 0V12H12ZM24 24H12V12ZM0 24V12H12Z',
   'M0 0V12H12ZM24 0H12V12ZM24 24V12H12ZM0 24H12V12Z'],
]

export function ProjectTile({ id }: { id: string }) {
  const [solid, tint] = patterns[parseInt(id.slice(0, 2), 16) % patterns.length]
  const angle = (parseInt(id.slice(2, 4), 16) % 4) * 90
  return <svg viewBox="-2 -2 28 28" aria-hidden="true" className="project-tile">
    <g transform={`rotate(${angle} 12 12)`}>
      <path d={tint} fill="var(--steel)" opacity=".45" />
      <path d={solid} fill="currentColor" />
    </g>
  </svg>
}
