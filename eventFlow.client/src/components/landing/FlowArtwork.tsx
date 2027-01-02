// The central illustration uses the same mark as the wordmark, masked in CSS.
function Layer({ y, depth, tone }: { y: number, depth: number, tone: 'top' | 'middle' | 'base' }) {
  return <g className={'flow-layer flow-layer-' + tone} transform={'translate(0 ' + y + ')'}>
    <g transform={'translate(0 ' + depth + ')'}>
      <path className="flow-left" d="M-104 -16V0 Q-104 5 -94 10L-19 48Q0 58 19 48L94 10Q104 5 104 0V-16Z" />
      <path className="flow-right" d="M0 -16V53 Q10 53 19 48L94 10 Q104 5 104 0V-16Z" />
      {tone === 'middle' && <g fill="var(--ice)" stroke="none">
        <circle cx="-84" cy="7" r="1.8" /><circle cx="-76" cy="11" r="1.8" /><circle cx="-68" cy="15" r="1.8" />
      </g>}
    </g>
    <path className="flow-lid" d="M-94 -10L-19 -48Q0 -58 19 -48L94 -10Q114 0 94 10L19 48Q0 58 -19 48L-94 10Q-114 0 -94 -10Z" />
  </g>
}

function FlowHub() {
  return <div className="flow-hub" aria-hidden="true">
    <svg viewBox="-106 -92 212 184">
      <Layer y={20} depth={12} tone="base" />
      <Layer y={0} depth={15} tone="middle" />
      <Layer y={-21} depth={13} tone="top" />
    </svg>
  </div>
}

const lanes = [-3, -2, -1, 0, 1, 2, 3]
const ends = [-1, 0, 1]

function Cable({ branch, active }: { branch: number, active: boolean }) {
  // The start of each outgoing path sits under the hub. Its end lines up with a destination.
  const path = (offset: number) => {
    const start = 192 + 35 * branch + offset * 6
    const end = 192 + 114 * branch + offset * 5
    return `M292 192 Q310 ${start} 330 ${start} C480 ${start} 444 ${end} 594 ${end}`
  }
  const [x, y] = [[497, 98], [486, 192], [452, 260]][branch + 1]
  return <>
    {lanes.map(offset => <path key={offset} d={path(offset)}
      className={!offset ? 'flow-wire' : undefined} opacity={offset ? .82 - Math.abs(offset) * .15 : 1} />)}
    <path className="flow-point" d={`M${x} ${y}h0`} />
    {active && <path className="flow-pulse" pathLength="100" d={path(0)} />}
  </>
}

export function FlowCables({ replayed }: { replayed: boolean }) {
  return <div className="flow-cables" aria-hidden="true">
    <svg className="flow-routes" viewBox="0 0 594 384" preserveAspectRatio="none">
      {[-4, ...lanes, 4].map(offset => <path key={offset} className={!offset ? 'flow-wire' : undefined}
        opacity={offset ? .82 - Math.abs(offset) * .15 : 1}
        d={`M0 ${192 + offset * 8} Q180 ${192 + offset * 8} 290 ${192 + offset * 3}`} />)}
      <path className="flow-point" d="M127 192h0" />
      <path className="flow-point flow-hollow" d="M127 192h0" />
      {ends.map(branch => <Cable key={branch} branch={branch} active={!branch && replayed} />)}
    </svg>
    <FlowHub />
  </div>
}

export function OuterCables({ side }: { side: 'in' | 'out' }) {
  return <svg className={'flow-outer flow-outer-' + side} aria-hidden="true"
    viewBox="0 0 160 384" preserveAspectRatio="none">
    {side === 'in' ? Array.from({ length: 13 }, (_, i) => {
      const j = i - 6
      const y = 192 + 31 * j
      const to = 192 + 7 * j
      return <path key={j} opacity={.68 - .08 * Math.abs(j)} d={`M-64 ${y} C96 ${y} 56 ${to} 160 ${to}`} />
    }) : ends.map(branch => <g key={branch}>
      {lanes.map(offset => {
        const y = 192 + branch * 114 + offset * 6
        const to = 192 + branch * 150 + offset * 12
        return <path key={offset} opacity={.42 - Math.abs(offset) * .08}
          d={`M0 ${y} C86 ${y} 96 ${to} 180 ${to}`} />
      })}
    </g>)}
  </svg>
}

export function MobileCables({ replayed }: { replayed: boolean }) {
  // A 70px lead-in followed by three 60px rows separated by 13px gaps.
  return <svg className="flow-mobile-cables" viewBox="0 0 70 276" aria-hidden="true" preserveAspectRatio="none">
    {[18, 28, 38].map((x, i) => {
      const y = 100 + 73 * i
      const path = `M-14 0 Q${x} 3 ${x} 49 V${y - 17} Q${x} ${y} ${x - 17} ${y} H0`
      return <g key={i}>
        <path d={path} className="flow-wire" />
        <circle className={i === 1 ? 'flow-dot' : 'flow-ring'} cx={x} cy={y - 37} r="4" />
        {i === 1 && replayed && <path className="flow-pulse" pathLength="100" d={path} />}
      </g>
    })}
  </svg>
}

export function DeliveryPaths() {
  return <svg className="closing-paths" aria-hidden="true" viewBox="0 -155 820 310" preserveAspectRatio="none" fill="none">
    {Array.from({ length: 15 }, (_, i) => {
      const j = i - 7
      const a = j * 5.6
      const b = j * 21
      return <path key={j} d={`M0 ${a}H154 C340 ${a} 254 ${b} 452 ${b}H820`}
        stroke="currentColor" strokeWidth={j % 3 === 0 ? 2 : 1.4} opacity={.97 - Math.abs(j) * .065} />
    })}
    <g fill="var(--ice)" stroke="var(--ice)" strokeWidth="2">
      <circle cx="598" cy="-84" r="6.5" /><circle cx="480" cy="-42" r="6.5" fill="var(--navy)" />
      <circle cx="674" cy="0" r="6.5" /><circle cx="535" cy="63" r="6.5" />
      <circle cx="635" cy="105" r="6.5" fill="var(--navy)" />
    </g>
  </svg>
}
