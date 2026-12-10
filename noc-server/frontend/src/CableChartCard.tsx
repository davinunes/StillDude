import { useEffect, useState } from 'react'

interface Pt {
  ts: number
  val: number
}

interface Props {
  linkId?: number | null
  lagId?: number | null
  childrenLinkIds?: number[]
  title: string
  hours: number
  width: number
  height: number
  curRxBps?: number
  curTxBps?: number
  panelBg: string
  borderColor: string
  textColor: string
  mutedColor: string
  rxColor: string
}

function fmtBps(bps: number): string {
  if (!bps || bps < 0) return '0 bps'
  if (bps >= 1e9) return `${(bps / 1e9).toFixed(2)} Gbps`
  if (bps >= 1e6) return `${(bps / 1e6).toFixed(2)} Mbps`
  if (bps >= 1e3) return `${(bps / 1e3).toFixed(1)} Kbps`
  return `${bps.toFixed(0)} bps`
}

export function CableChartCard({
  linkId,
  lagId,
  childrenLinkIds,
  title,
  hours,
  width,
  height,
  curRxBps,
  curTxBps,
  panelBg,
  borderColor,
  textColor,
  mutedColor,
  rxColor
}: Props) {
  const [rx, setRx] = useState<Pt[]>([])
  const [tx, setTx] = useState<Pt[]>([])

  useEffect(() => {
    let cancel = false
    const targetType = lagId && lagId > 0 ? 'lag' : 'link'
    const targetId = lagId && lagId > 0 ? lagId : linkId || 0
    if (!targetId) return

    const load = async () => {
      try {
        const res = await fetch(`/api/metrics/series?type=${targetType}&id=${targetId}&hours=${hours}`)
        const d = await res.json()
        if (cancel) return
        const baseRx: Pt[] = d.rx || []
        const baseTx: Pt[] = d.tx || []
        if (targetType === 'lag' && childrenLinkIds && childrenLinkIds.length > 0 && baseRx.length === 0 && baseTx.length === 0) {
          const all = await Promise.all(
            childrenLinkIds.map((cid) =>
              fetch(`/api/metrics/series?type=link&id=${cid}&hours=${hours}`)
                .then((r) => r.json())
                .catch(() => ({ rx: [], tx: [] }))
            )
          )
          if (cancel) return
          const rxMap = new Map<number, number>()
          const txMap = new Map<number, number>()
          for (const m of all) {
            for (const p of (m.rx || []) as Pt[]) {
              const bk = Math.floor(p.ts / 60) * 60
              rxMap.set(bk, (rxMap.get(bk) || 0) + p.val)
            }
            for (const p of (m.tx || []) as Pt[]) {
              const bk = Math.floor(p.ts / 60) * 60
              txMap.set(bk, (txMap.get(bk) || 0) + p.val)
            }
          }
          setRx(Array.from(rxMap.entries()).sort((a, b) => a[0] - b[0]).map(([ts, val]) => ({ ts, val })))
          setTx(Array.from(txMap.entries()).sort((a, b) => a[0] - b[0]).map(([ts, val]) => ({ ts, val })))
        } else {
          setRx(baseRx)
          setTx(baseTx)
        }
      } catch {
        // ignore
      }
    }

    void load()
    const timer = window.setInterval(() => void load(), 15000)
    return () => {
      cancel = true
      window.clearInterval(timer)
    }
  }, [linkId, lagId, hours, childrenLinkIds?.join(',')])

  const pad = 8
  const cw = Math.max(80, width - pad * 2)
  const ch = Math.max(40, height - 52)
  const allVals = [...rx, ...tx].map((p) => p.val)
  const maxV = Math.max(1, ...(allVals.length > 0 ? allVals : [1]))
  const refPts = rx.length > 0 ? rx : tx
  const tStart = refPts[0]?.ts || 0
  const tEnd = refPts[refPts.length - 1]?.ts || 0
  const tSpan = Math.max(1, tEnd - tStart)

  const toPoints = (pts: Pt[]) =>
    pts
      .map((p) => {
        const px = ((p.ts - tStart) / tSpan) * cw
        const py = ch - (p.val / maxV) * (ch - 6) - 2
        return `${px.toFixed(1)},${py.toFixed(1)}`
      })
      .join(' ')

  const latestRx = curRxBps != null ? curRxBps : rx[rx.length - 1]?.val || 0
  const latestTx = curTxBps != null ? curTxBps : tx[tx.length - 1]?.val || 0

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        background: panelBg,
        border: `1.5px solid ${borderColor}`,
        borderRadius: 8,
        padding: '6px 8px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        color: textColor,
        fontFamily: 'Inter, system-ui, sans-serif',
        overflow: 'hidden',
        userSelect: 'none'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
        <span style={{ fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          📈 {title}
        </span>
        <span style={{ fontSize: 9.5, color: mutedColor, flexShrink: 0 }}>{hours}h</span>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, fontWeight: 600, marginTop: 2 }}>
        <span style={{ color: rxColor }}>▼ {fmtBps(latestRx)}</span>
        <span style={{ color: '#22c55e' }}>▲ {fmtBps(latestTx)}</span>
      </div>

      <svg width={cw} height={ch} style={{ display: 'block', marginTop: 2, overflow: 'visible' }}>
        <line x1={0} y1={ch - 2} x2={cw} y2={ch - 2} stroke={borderColor} strokeOpacity={0.35} strokeWidth={1} />
        <line x1={0} y1={ch / 2} x2={cw} y2={ch / 2} stroke={borderColor} strokeOpacity={0.2} strokeDasharray="3 3" strokeWidth={1} />
        <text x={2} y={9} fontSize={8.5} fill={mutedColor}>
          {fmtBps(maxV)}
        </text>
        {rx.length > 1 && (
          <polyline fill="none" stroke={rxColor} strokeWidth={1.6} points={toPoints(rx)} />
        )}
        {tx.length > 1 && (
          <polyline fill="none" stroke="#22c55e" strokeWidth={1.6} points={toPoints(tx)} />
        )}
      </svg>
    </div>
  )
}
