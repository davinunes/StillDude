import { useEffect, useState } from 'react'

interface Props {
  type: 'link' | 'device' | 'lag'
  id: number
  title: string
  x: number
  y: number
  childrenLinks?: { label: string; rx: number; tx: number }[]
  probeLabels?: { name: string; value: string; status: string }[]
}

function buildPoints(vals: number[], w: number, h: number, minVal: number, maxVal: number): string {
  if (vals.length === 0) return ''
  if (vals.length === 1) return `0,${h / 2} ${w},${h / 2}`
  const span = maxVal - minVal
  return vals
    .map((v, i) => {
      const px = (i / (vals.length - 1)) * w
      const norm = span > 0 ? (v - minVal) / span : 0.5
      const py = h - Math.min(1, Math.max(0, norm)) * (h - 8) - 4
      return `${px.toFixed(1)},${py.toFixed(1)}`
    })
    .join(' ')
}

function fmtVal(type: 'link' | 'device' | 'lag', v: number): string {
  if (type === 'device') return `${v.toFixed(1)} ms`
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)} Gbps`
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)} Mbps`
  if (v >= 1_000) return `${Math.round(v / 1_000)} Kbps`
  return `${Math.round(v)} bps`
}

export function SparklineTooltip({ type, id, title, x, y, childrenLinks, probeLabels }: Props) {
  const [rx, setRx] = useState<number[]>([])
  const [tx, setTx] = useState<number[]>([])
  const [rtt, setRtt] = useState<number[]>([])

  useEffect(() => {
    let cancel = false
    const load = () => {
      fetch(`/api/metrics/sparkline?type=${type}&id=${id}`)
        .then((r) => r.json())
        .then((d) => {
          if (cancel) return
          setRx(d.rx || [])
          setTx(d.tx || [])
          setRtt(d.rtt || [])
        })
        .catch(() => {})
    }
    load()
    const tm = window.setInterval(load, 5000)
    return () => {
      cancel = true
      window.clearInterval(tm)
    }
  }, [type, id])

  const w = 270
  const h = 74
  const allLink = [...rx, ...tx]
  const minLink = allLink.length > 0 ? Math.min(...allLink) : 0
  const maxLink = allLink.length > 0 ? Math.max(...allLink) : 1000
  const minRtt = rtt.length > 0 ? Math.min(...rtt) : 0
  const maxRtt = rtt.length > 0 ? Math.max(...rtt) : 1

  return (
    <div
      style={{
        position: 'fixed',
        left: Math.min(window.innerWidth - 310, x + 14),
        top: Math.min(window.innerHeight - 150, y + 14),
        background: 'var(--noc-panel, rgba(9, 17, 34, 0.96))',
        border: '1px solid var(--noc-border, #334155)',
        borderRadius: 8,
        padding: '10px 12px',
        pointerEvents: 'none',
        zIndex: 45,
        boxShadow: '0 8px 20px rgba(0,0,0,0.28)',
        fontSize: 11,
        color: 'var(--noc-text, #e2e8f0)',
        minWidth: 290
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <span style={{ fontWeight: 600 }}>{title}</span>
        <span style={{ fontSize: 10, color: 'var(--noc-muted, #94a3b8)' }}>Últimas 6h</span>
      </div>
      {type === 'link' || type === 'lag' ? (
        rx.length === 0 && tx.length === 0 ? (
          childrenLinks && childrenLinks.length > 0 ? (
            <div style={{ padding: '6px 8px', background: '#020617', borderRadius: 6, fontSize: 11 }}>
              <div style={{ color: '#94a3b8', fontSize: 10, marginBottom: 3 }}>Total Agregado (Soma dos Cabos)</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                <span style={{ color: '#38bdf8' }}>↓ {fmtVal('link', childrenLinks.reduce((s, c) => s + (c.rx || 0), 0))}</span>
                <span style={{ color: '#34d399' }}>↑ {fmtVal('link', childrenLinks.reduce((s, c) => s + (c.tx || 0), 0))}</span>
              </div>
            </div>
          ) : (
            <div style={{ color: '#64748b', fontSize: 10 }}>Sem histórico ainda</div>
          )
        ) : (
          <>
            <svg width={w} height={h} style={{ display: 'block', background: '#020617', borderRadius: 4 }}>
              <polyline fill="none" stroke="#38bdf8" strokeWidth={1.6} points={buildPoints(rx, w, h, minLink, maxLink)} />
              <polyline fill="none" stroke="#34d399" strokeWidth={1.6} points={buildPoints(tx, w, h, minLink, maxLink)} />
            </svg>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: 10 }}>
              <span style={{ color: '#38bdf8' }}>↓ {fmtVal(type, rx[rx.length - 1] ?? 0)}</span>
              <span style={{ color: '#34d399' }}>↑ {fmtVal(type, tx[tx.length - 1] ?? 0)}</span>
            </div>
          </>
        )
      ) : rtt.length === 0 ? (
        <div style={{ color: '#64748b', fontSize: 10 }}>Sem histórico de RTT ainda</div>
      ) : (
        <>
          <svg width={w} height={h} style={{ display: 'block', background: '#020617', borderRadius: 4 }}>
            <polyline fill="none" stroke="#22c55e" strokeWidth={1.6} points={buildPoints(rtt, w, h, minRtt, maxRtt)} />
          </svg>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: 10 }}>
            <span style={{ color: '#22c55e' }}>Atual: {fmtVal('device', rtt[rtt.length - 1] ?? 0)}</span>
            <span style={{ color: '#94a3b8' }}>Max: {fmtVal('device', Math.max(...rtt))}</span>
          </div>
        </>
      )}
      {childrenLinks && childrenLinks.length > 0 && (
        <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--noc-border, #334155)', fontSize: 10 }}>
          {childrenLinks.map((cl, idx) => (
            <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 2 }}>
              <span style={{ color: 'var(--noc-muted, #94a3b8)' }}>{cl.label}</span>
              <span style={{ color: '#38bdf8' }}>↓{fmtVal('link', cl.rx)} ↑{fmtVal('link', cl.tx)}</span>
            </div>
          ))}
        </div>
      )}
      {type === 'device' && probeLabels && probeLabels.length > 0 && (
        <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--noc-border, #334155)', fontSize: 10 }}>
          <div style={{ color: 'var(--noc-muted, #94a3b8)', fontSize: 9.5, marginBottom: 3, fontWeight: 600 }}>Serviços / Probes SNMP</div>
          {probeLabels.map((pl, idx) => (
            <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 2 }}>
              <span style={{ color: 'var(--noc-text, #e2e8f0)', display: 'flex', alignItems: 'center', gap: 4 }}>
                <span style={{ color: pl.status === 'down' ? '#ef4444' : '#22c55e', fontSize: 8 }}>●</span>
                {pl.name}
              </span>
              <span style={{ color: pl.status === 'down' ? '#fca5a5' : '#38bdf8', fontFamily: 'monospace', fontWeight: 600 }}>{pl.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
