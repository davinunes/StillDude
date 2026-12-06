import { useEffect, useState } from 'react'

interface MiniNode {
  id: number
  node_kind: string
  x: number
  y: number
  device?: { status: string }
}

interface MiniLink {
  id: number
  src_node_id: number
  dst_node_id: number
  oper_status?: string
  rx_bps: number
  tx_bps: number
}

interface MiniTopo {
  nodes: MiniNode[]
  links: MiniLink[]
}

const previewCache = new Map<number, { ts: number; data: MiniTopo }>()

export function SubmapPreviewTooltip({
  mapId,
  title,
  x,
  y,
}: {
  mapId: number
  title: string
  x: number
  y: number
}) {
  const [topo, setTopo] = useState<MiniTopo | null>(() => {
    const c = previewCache.get(mapId)
    return c && Date.now() - c.ts < 15000 ? c.data : null
  })

  useEffect(() => {
    const cached = previewCache.get(mapId)
    if (cached && Date.now() - cached.ts < 15000) {
      setTopo(cached.data)
      return
    }
    let cancel = false
    fetch(`/api/maps/${mapId}/topology`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: MiniTopo | null) => {
        if (cancel || !d) return
        previewCache.set(mapId, { ts: Date.now(), data: d })
        setTopo(d)
      })
      .catch(() => {})
    return () => {
      cancel = true
    }
  }, [mapId])

  const w = 270
  const h = 155
  const pad = 16
  const nodes = topo?.nodes || []
  const links = topo?.links || []

  const nodeMap = new Map<number, { px: number; py: number; col: string }>()
  if (nodes.length > 0) {
    const xs = nodes.map((n) => n.x)
    const ys = nodes.map((n) => n.y)
    const minX = Math.min(...xs)
    const maxX = Math.max(...xs)
    const minY = Math.min(...ys)
    const maxY = Math.max(...ys)
    const spanX = maxX - minX || 1
    const spanY = maxY - minY || 1
    for (const n of nodes) {
      const px = nodes.length === 1 ? w / 2 : pad + ((n.x - minX) / spanX) * (w - pad * 2)
      const py = nodes.length === 1 ? h / 2 : pad + ((n.y - minY) / spanY) * (h - pad * 2)
      const col =
        n.node_kind === 'submap'
          ? '#818cf8'
          : n.device?.status === 'down'
            ? '#ef4444'
            : n.device?.status === 'up'
              ? '#22c55e'
              : '#64748b'
      nodeMap.set(n.id, { px, py, col })
    }
  }

  const downCount = nodes.filter((n) => n.device?.status === 'down').length
  const left = Math.min(window.innerWidth - 305, Math.max(10, x + 16))
  const top = Math.min(window.innerHeight - 235, Math.max(10, y + 16))

  return (
    <div
      style={{
        position: 'fixed',
        left,
        top,
        width: 290,
        background: '#090d1a',
        border: '1px solid #334155',
        borderRadius: 9,
        padding: 10,
        zIndex: 1100,
        pointerEvents: 'none',
        boxShadow: '0 14px 36px rgba(0,0,0,0.65)',
        color: '#e2e8f0',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, fontSize: 11.5 }}>
        <strong style={{ color: '#c7d2fe', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          🗺️ {title}
        </strong>
        {downCount > 0 && (
          <span style={{ fontSize: 10, background: '#7f1d1d', color: '#fecaca', padding: '1px 5px', borderRadius: 4, fontWeight: 700 }}>
            {downCount} down
          </span>
        )}
      </div>

      <svg width={w} height={h} style={{ background: '#020617', borderRadius: 6, border: '1px solid #1e293b', display: 'block' }}>
        {links.map((l) => {
          const a = nodeMap.get(l.src_node_id)
          const b = nodeMap.get(l.dst_node_id)
          if (!a || !b) return null
          const col = l.oper_status === 'down' ? '#ef4444' : l.rx_bps > 0 || l.tx_bps > 0 ? '#38bdf8' : '#334155'
          return <line key={l.id} x1={a.px} y1={a.py} x2={b.px} y2={b.py} stroke={col} strokeWidth={1.3} strokeOpacity={0.8} />
        })}
        {Array.from(nodeMap.entries()).map(([nid, pt]) => (
          <circle key={nid} cx={pt.px} cy={pt.py} r={3.5} fill={pt.col} stroke="#020617" strokeWidth={0.8} />
        ))}
        {!topo && (
          <text x={w / 2} y={h / 2} textAnchor="middle" fill="#64748b" fontSize={11}>
            Carregando preview...
          </text>
        )}
      </svg>

      <div style={{ marginTop: 5, fontSize: 10.5, color: '#94a3b8', display: 'flex', justifyContent: 'space-between' }}>
        <span>{nodes.length} nós • {links.length} links</span>
        <span>Duplo clique para abrir</span>
      </div>
    </div>
  )
}
