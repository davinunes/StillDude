import { useEffect, useState } from 'react'

interface Pt {
  ts: number
  val: number
}

interface ChildTarget {
  id: number
  label: string
}

interface Props {
  type: 'link' | 'lag' | 'device'
  id: number
  title: string
  childrenLinks?: ChildTarget[]
  onClose: () => void
}

const WINDOWS = [
  { label: '1h', hours: 1 },
  { label: '3h', hours: 3 },
  { label: '6h', hours: 6 },
  { label: '12h', hours: 12 },
  { label: '24h', hours: 24 },
  { label: '48h', hours: 48 },
  { label: '7d', hours: 168 },
  { label: '30d', hours: 720 }
]

function fmtVal(type: 'link' | 'lag' | 'device', v: number, mode: 'traffic' | 'ddm' = 'traffic'): string {
  if (mode === 'ddm') return `${v.toFixed(2)} dBm`
  if (type === 'device') return `${v.toFixed(1)} ms`
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)} Gbps`
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)} Mbps`
  if (v >= 1_000) return `${Math.round(v / 1_000)} Kbps`
  return `${Math.round(v)} bps`
}

function fmtTs(ts: number): string {
  if (!ts) return ''
  return new Date(ts * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function buildPoints(pts: Pt[], w: number, h: number, minV: number, maxV: number): string {
  if (pts.length === 0) return ''
  if (pts.length === 1) return `0,${h / 2} ${w},${h / 2}`
  const span = maxV - minV
  return pts
    .map((p, i) => {
      const px = (i / (pts.length - 1)) * w
      const norm = span > 0 ? (p.val - minV) / span : 0.5
      const py = h - Math.min(1, Math.max(0, norm)) * (h - 16) - 8
      return `${px.toFixed(1)},${py.toFixed(1)}`
    })
    .join(' ')
}

function stats(pts: Pt[]) {
  if (pts.length === 0) return { min: 0, avg: 0, max: 0, cur: 0 }
  const vals = pts.map((p) => p.val)
  const sum = vals.reduce((a, b) => a + b, 0)
  return { min: Math.min(...vals), avg: sum / vals.length, max: Math.max(...vals), cur: vals[vals.length - 1] }
}

export function ChartModal({ type, id, title, childrenLinks, onClose }: Props) {
  const [winIdx, setWinIdx] = useState(2) // padrão 6h
  const [activeTarget, setActiveTarget] = useState<{ type: 'link' | 'lag' | 'device'; id: number; title: string }>({ type, id, title })
  const [chartMode, setChartMode] = useState<'traffic' | 'ddm'>('traffic')
  const [rx, setRx] = useState<Pt[]>([])
  const [tx, setTx] = useState<Pt[]>([])
  const [rxDbm, setRxDbm] = useState<Pt[]>([])
  const [txDbm, setTxDbm] = useState<Pt[]>([])
  const [dstRxDbm, setDstRxDbm] = useState<Pt[]>([])
  const [dstTxDbm, setDstTxDbm] = useState<Pt[]>([])
  const [rtt, setRtt] = useState<Pt[]>([])
  const win = WINDOWS[winIdx]

  useEffect(() => {
    setActiveTarget({ type, id, title })
    setChartMode('traffic')
  }, [type, id, title])

  useEffect(() => {
    let cancel = false
    const loadSeries = () => {
      fetch(`/api/metrics/series?type=${activeTarget.type}&id=${activeTarget.id}&hours=${win.hours}`)
        .then((r) => r.json())
        .then(async (d) => {
          if (cancel) return
          const baseRx: Pt[] = d.rx || []
          const baseTx: Pt[] = d.tx || []
          // Para ECMP (ou LAG sem série própria), empilha/soma as séries individuais dos cabos membros
          if (
            activeTarget.type === 'lag' &&
            childrenLinks &&
            childrenLinks.length > 0 &&
            baseRx.length === 0 &&
            baseTx.length === 0
          ) {
            const memberSeries = await Promise.all(
              childrenLinks.map((cl) =>
                fetch(`/api/metrics/series?type=link&id=${cl.id}&hours=${win.hours}`)
                  .then((r) => r.json())
                  .catch(() => ({ rx: [], tx: [] }))
              )
            )
            if (cancel) return
            const rxBuckets = new Map<number, number>()
            const txBuckets = new Map<number, number>()
            for (const ms of memberSeries) {
              for (const p of (ms.rx || []) as Pt[]) {
                const bk = Math.floor(p.ts / 60) * 60
                rxBuckets.set(bk, (rxBuckets.get(bk) || 0) + p.val)
              }
              for (const p of (ms.tx || []) as Pt[]) {
                const bk = Math.floor(p.ts / 60) * 60
                txBuckets.set(bk, (txBuckets.get(bk) || 0) + p.val)
              }
            }
            const stackedRx = Array.from(rxBuckets.entries())
              .sort((a, b) => a[0] - b[0])
              .map(([ts, val]) => ({ ts, val }))
            const stackedTx = Array.from(txBuckets.entries())
              .sort((a, b) => a[0] - b[0])
              .map(([ts, val]) => ({ ts, val }))
            setRx(stackedRx)
            setTx(stackedTx)
          } else {
            setRx(baseRx)
            setTx(baseTx)
          }
          setRxDbm(d.rx_dbm || [])
          setTxDbm(d.tx_dbm || [])
          setDstRxDbm(d.dst_rx_dbm || [])
          setDstTxDbm(d.dst_tx_dbm || [])
          setRtt(d.rtt || [])
        })
        .catch(() => {})
    }
    loadSeries()
    const timer = window.setInterval(loadSeries, 5000)
    return () => {
      cancel = true
      window.clearInterval(timer)
    }
  }, [activeTarget.type, activeTarget.id, win.hours, childrenLinks])

  const hasDdmSeries = activeTarget.type === 'link' && (rxDbm.length > 0 || txDbm.length > 0 || dstRxDbm.length > 0 || dstTxDbm.length > 0)
  const effectiveMode: 'traffic' | 'ddm' = hasDdmSeries && chartMode === 'ddm' ? 'ddm' : 'traffic'

  const w = 680
  const h = 230
  const allVals =
    activeTarget.type === 'device'
      ? rtt.map((p) => p.val)
      : effectiveMode === 'ddm'
        ? [...rxDbm, ...txDbm, ...dstRxDbm, ...dstTxDbm].map((p) => p.val)
        : [...rx, ...tx].map((p) => p.val)
  const minV = allVals.length > 0 ? Math.min(...allVals) : 0
  const maxV = allVals.length > 0 ? Math.max(...allVals) : 1

  const refPts =
    activeTarget.type === 'device'
      ? rtt
      : effectiveMode === 'ddm'
        ? (rxDbm.length > 0 ? rxDbm : txDbm.length > 0 ? txDbm : dstRxDbm.length > 0 ? dstRxDbm : dstTxDbm)
        : rx.length > 0 ? rx : tx
  const tStart = refPts[0]?.ts || 0
  const tEnd = refPts[refPts.length - 1]?.ts || 0

  const rxSt = stats(rx)
  const txSt = stats(tx)
  const rttSt = stats(rtt)
  const rxDbmSt = stats(rxDbm)
  const txDbmSt = stats(txDbm)
  const dstRxDbmSt = stats(dstRxDbm)
  const dstTxDbmSt = stats(dstTxDbm)

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 80 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 12, padding: 18, width: 740, maxWidth: '95vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div>
            <strong style={{ fontSize: 15, color: '#38bdf8' }}>{activeTarget.title}</strong>
            <span style={{ marginLeft: 10, fontSize: 11, color: 'var(--noc-muted, #94a3b8)' }}>Janela: {win.label}</span>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
        </div>

        {childrenLinks && childrenLinks.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            <button
              onClick={() => setActiveTarget({ type, id, title })}
              style={{
                background: activeTarget.type === type && activeTarget.id === id ? '#7e22ce' : 'var(--noc-input, #0f172a)',
                color: activeTarget.type === type && activeTarget.id === id ? '#fff' : 'var(--noc-text, #e2e8f0)',
                border: '1px solid var(--noc-border, #334155)',
                borderRadius: 6,
                padding: '4px 10px',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Agregado (LAG)
            </button>
            {childrenLinks.map((cl) => {
              const isSel = activeTarget.type === 'link' && activeTarget.id === cl.id
              return (
                <button
                  key={cl.id}
                  onClick={() => setActiveTarget({ type: 'link', id: cl.id, title: cl.label })}
                  style={{
                    background: isSel ? '#1d4ed8' : 'var(--noc-input, #0f172a)',
                    color: isSel ? '#fff' : 'var(--noc-text, #e2e8f0)',
                    border: '1px solid var(--noc-border, #334155)',
                    borderRadius: 6,
                    padding: '4px 10px',
                    fontSize: 11,
                    cursor: 'pointer'
                  }}
                >
                  {cl.label}
                </button>
              )
            })}
          </div>
        )}

        {hasDdmSeries && (
          <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
            <button
              type="button"
              onClick={() => setChartMode('traffic')}
              style={{
                background: effectiveMode === 'traffic' ? '#1d4ed8' : 'var(--noc-input, #0f172a)',
                color: effectiveMode === 'traffic' ? '#fff' : 'var(--noc-text, #e2e8f0)',
                border: '1px solid var(--noc-border, #334155)',
                borderRadius: 6,
                padding: '4px 10px',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              📊 Tráfego (bps)
            </button>
            <button
              type="button"
              onClick={() => setChartMode('ddm')}
              style={{
                background: effectiveMode === 'ddm' ? '#0e7490' : 'var(--noc-input, #0f172a)',
                color: effectiveMode === 'ddm' ? '#fff' : 'var(--noc-text, #e2e8f0)',
                border: '1px solid var(--noc-border, #334155)',
                borderRadius: 6,
                padding: '4px 10px',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              🔦 Sinal Óptico (dBm)
            </button>
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <span style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)' }}>1h</span>
          <input
            type="range"
            min={0}
            max={WINDOWS.length - 1}
            step={1}
            value={winIdx}
            onChange={(e) => setWinIdx(Number(e.target.value))}
            style={{ flex: 1, cursor: 'pointer' }}
          />
          <span style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)' }}>30d</span>
          <strong style={{ minWidth: 36, textAlign: 'right', color: '#38bdf8' }}>{win.label}</strong>
        </div>

        <svg width="100%" viewBox={`0 0 ${w} ${h}`} style={{ background: '#020617', borderRadius: 8, border: '1px solid #1e293b', display: 'block' }}>
          {(() => {
            const padL = 68
            const plotW = w - padL
            const ticks = [0, 0.25, 0.5, 0.75, 1]
            return (
              <>
                {ticks.map((f) => {
                  const y = 8 + f * (h - 16)
                  const val = maxV - f * (maxV - minV)
                  return (
                    <g key={f}>
                      <line x1={padL} y1={y} x2={w} y2={y} stroke="#1e293b" strokeDasharray={f === 0 || f === 1 ? undefined : '4 4'} />
                      <text x={padL - 6} y={y + 3} textAnchor="end" fontSize={10} fill="#94a3b8">
                        {fmtVal(activeTarget.type, val, effectiveMode)}
                      </text>
                    </g>
                  )
                })}
                <line x1={padL} y1={8} x2={padL} y2={h - 8} stroke="#334155" />
                <g transform={`translate(${padL}, 0)`}>
                  {activeTarget.type === 'device' ? (
                    <polyline fill="none" stroke="#22c55e" strokeWidth={2} points={buildPoints(rtt, plotW, h, minV, maxV)} />
                  ) : effectiveMode === 'ddm' ? (
                    <>
                      <polyline fill="none" stroke="#38bdf8" strokeWidth={2} points={buildPoints(rxDbm, plotW, h, minV, maxV)} />
                      <polyline fill="none" stroke="#34d399" strokeWidth={2} points={buildPoints(txDbm, plotW, h, minV, maxV)} />
                      <polyline fill="none" stroke="#c084fc" strokeWidth={2} points={buildPoints(dstRxDbm, plotW, h, minV, maxV)} />
                      <polyline fill="none" stroke="#f59e0b" strokeWidth={2} points={buildPoints(dstTxDbm, plotW, h, minV, maxV)} />
                    </>
                  ) : (
                    <>
                      <polyline fill="none" stroke="#38bdf8" strokeWidth={2} points={buildPoints(rx, plotW, h, minV, maxV)} />
                      <polyline fill="none" stroke="#34d399" strokeWidth={2} points={buildPoints(tx, plotW, h, minV, maxV)} />
                    </>
                  )}
                </g>
              </>
            )
          })()}
        </svg>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)', marginTop: 6 }}>
          <span>{fmtTs(tStart)}</span>
          <span>Mín: {fmtVal(activeTarget.type, minV, effectiveMode)} • Máx: {fmtVal(activeTarget.type, maxV, effectiveMode)}</span>
          <span>{fmtTs(tEnd)}</span>
        </div>

        {activeTarget.type === 'device' ? (
          <div style={{ marginTop: 10, padding: '8px 10px', background: 'var(--noc-input, #0f172a)', borderRadius: 6, display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
            <span style={{ color: '#22c55e' }}>RTT Atual: <strong>{fmtVal(activeTarget.type, rttSt.cur)}</strong></span>
            <span>Mín: {fmtVal(activeTarget.type, rttSt.min)}</span>
            <span>Méd: {fmtVal(activeTarget.type, rttSt.avg)}</span>
            <span>Máx: {fmtVal(activeTarget.type, rttSt.max)}</span>
          </div>
        ) : effectiveMode === 'ddm' ? (
          <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 11 }}>
            {rxDbm.length > 0 && (
              <div style={{ padding: '7px 10px', background: 'var(--noc-input, #0f172a)', borderRadius: 6 }}>
                <div style={{ color: '#38bdf8', fontWeight: 600 }}>Master RX: {rxDbmSt.cur.toFixed(2)} dBm</div>
                <div style={{ color: 'var(--noc-muted, #94a3b8)' }}>Mín: {rxDbmSt.min.toFixed(2)} • Méd: {rxDbmSt.avg.toFixed(2)} • Máx: {rxDbmSt.max.toFixed(2)}</div>
              </div>
            )}
            {txDbm.length > 0 && (
              <div style={{ padding: '7px 10px', background: 'var(--noc-input, #0f172a)', borderRadius: 6 }}>
                <div style={{ color: '#34d399', fontWeight: 600 }}>Master TX: {txDbmSt.cur.toFixed(2)} dBm</div>
                <div style={{ color: 'var(--noc-muted, #94a3b8)' }}>Mín: {txDbmSt.min.toFixed(2)} • Méd: {txDbmSt.avg.toFixed(2)} • Máx: {txDbmSt.max.toFixed(2)}</div>
              </div>
            )}
            {dstRxDbm.length > 0 && (
              <div style={{ padding: '7px 10px', background: 'var(--noc-input, #0f172a)', borderRadius: 6 }}>
                <div style={{ color: '#c084fc', fontWeight: 600 }}>Slave RX: {dstRxDbmSt.cur.toFixed(2)} dBm</div>
                <div style={{ color: 'var(--noc-muted, #94a3b8)' }}>Mín: {dstRxDbmSt.min.toFixed(2)} • Méd: {dstRxDbmSt.avg.toFixed(2)} • Máx: {dstRxDbmSt.max.toFixed(2)}</div>
              </div>
            )}
            {dstTxDbm.length > 0 && (
              <div style={{ padding: '7px 10px', background: 'var(--noc-input, #0f172a)', borderRadius: 6 }}>
                <div style={{ color: '#f59e0b', fontWeight: 600 }}>Slave TX: {dstTxDbmSt.cur.toFixed(2)} dBm</div>
                <div style={{ color: 'var(--noc-muted, #94a3b8)' }}>Mín: {dstTxDbmSt.min.toFixed(2)} • Méd: {dstTxDbmSt.avg.toFixed(2)} • Máx: {dstTxDbmSt.max.toFixed(2)}</div>
              </div>
            )}
          </div>
        ) : (
          <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 11 }}>
            <div style={{ padding: '8px 10px', background: 'var(--noc-input, #0f172a)', borderRadius: 6 }}>
              <div style={{ color: '#38bdf8', fontWeight: 600, marginBottom: 4 }}>↓ RX (Download): {fmtVal(activeTarget.type, rxSt.cur)}</div>
              <div style={{ color: 'var(--noc-muted, #94a3b8)' }}>Mín: {fmtVal(activeTarget.type, rxSt.min)} • Méd: {fmtVal(activeTarget.type, rxSt.avg)} • Máx: {fmtVal(activeTarget.type, rxSt.max)}</div>
            </div>
            <div style={{ padding: '8px 10px', background: 'var(--noc-input, #0f172a)', borderRadius: 6 }}>
              <div style={{ color: '#34d399', fontWeight: 600, marginBottom: 4 }}>↑ TX (Upload): {fmtVal(activeTarget.type, txSt.cur)}</div>
              <div style={{ color: 'var(--noc-muted, #94a3b8)' }}>Mín: {fmtVal(activeTarget.type, txSt.min)} • Méd: {fmtVal(activeTarget.type, txSt.avg)} • Máx: {fmtVal(activeTarget.type, txSt.max)}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
