import { useEffect, useState } from 'react'

interface NocMap {
  id: number
  name: string
  description: string
}

interface Device {
  id: number
  name: string
  primary_ip: string
  device_type: string
  status: string
}

interface MapNode {
  id: number
  device_id: number
  x: number
  y: number
  custom_label: string
  badge: string
  device?: Device
}

interface MapGroup {
  id: number
  title: string
  x: number
  y: number
  width: number
  height: number
  color: string
}

interface Link {
  id: number
  src_node_id: number
  dst_node_id: number
  src_if_name: string
  dst_if_name: string
  curve_offset: number
  speed_mbps: number
  rx_bps: number
  tx_bps: number
  rx_dbm?: number | null
  tx_dbm?: number | null
}

interface Topology {
  map: NocMap
  groups: MapGroup[]
  nodes: MapNode[]
  links: Link[]
}

function statusColor(status?: string) {
  switch (status) {
    case 'up':
      return '#22c55e'
    case 'warning':
      return '#f59e0b'
    case 'down':
      return '#ef4444'
    default:
      return '#38bdf8'
  }
}

function bezierPath(x1: number, y1: number, x2: number, y2: number, offset: number) {
  if (offset === 0) return `M ${x1} ${y1} L ${x2} ${y2}`
  const mx = (x1 + x2) / 2
  const my = (y1 + y2) / 2
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  const cx = mx - (dy / len) * offset
  const cy = my + (dx / len) * offset
  return `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`
}

export default function App() {
  const [maps, setMaps] = useState<NocMap[]>([])
  const [activeMapId, setActiveMapId] = useState<number | null>(null)
  const [topo, setTopo] = useState<Topology | null>(null)

  useEffect(() => {
    fetch('/api/maps')
      .then((r) => r.json())
      .then((list: NocMap[]) => {
        setMaps(list)
        if (list.length > 0) setActiveMapId(list[0].id)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (activeMapId == null) return
    fetch(`/api/maps/${activeMapId}/topology`)
      .then((r) => r.json())
      .then(setTopo)
      .catch(() => {})
  }, [activeMapId])

  const nodeById = new Map<number, MapNode>()
  topo?.nodes.forEach((n) => nodeById.set(n.id, n))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: '#060b16' }}>
      <header
        style={{
          height: 48,
          borderBottom: '1px solid #1e293b',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 16px',
          background: '#091122'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <strong style={{ color: '#38bdf8', letterSpacing: 1 }}>NOC TOPOLOGY</strong>
          <select
            value={activeMapId ?? ''}
            onChange={(e) => setActiveMapId(Number(e.target.value))}
            style={{
              background: '#0f172a',
              color: '#e2e8f0',
              border: '1px solid #334155',
              borderRadius: 6,
              padding: '4px 10px'
            }}
          >
            {maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <span style={{ fontSize: 12, color: '#64748b' }}>
          Etapa 1 • Base Dark NOC (SVG + Curvas Bezier)
        </span>
      </header>

      <main
        style={{
          flex: 1,
          position: 'relative',
          overflow: 'hidden',
          backgroundImage: 'radial-gradient(#1e293b 1px, transparent 1px)',
          backgroundSize: '24px 24px'
        }}
      >
        <svg width="100%" height="100%">
          {topo?.groups.map((g) => (
            <g key={g.id}>
              <rect
                x={g.x}
                y={g.y}
                width={g.width}
                height={g.height}
                rx={10}
                fill="rgba(15, 23, 42, 0.35)"
                stroke={g.color}
                strokeDasharray="6 4"
                strokeWidth={1.2}
              />
              <text x={g.x + 12} y={g.y - 8} fill="#93c5fd" fontSize={12} fontWeight={600}>
                {g.title}
              </text>
            </g>
          ))}

          {topo?.links.map((l) => {
            const src = nodeById.get(l.src_node_id)
            const dst = nodeById.get(l.dst_node_id)
            if (!src || !dst) return null
            return (
              <path
                key={l.id}
                d={bezierPath(src.x, src.y, dst.x, dst.y, l.curve_offset)}
                fill="none"
                stroke="#475569"
                strokeWidth={2}
              />
            )
          })}

          {topo?.nodes.map((n) => {
            const color = statusColor(n.device?.status)
            return (
              <g key={n.id} transform={`translate(${n.x}, ${n.y})`}>
                <circle r={24} fill="#091122" stroke={color} strokeWidth={2.5} />
                <text y={40} textAnchor="middle" fill="#e2e8f0" fontSize={12} fontWeight={600}>
                  {n.custom_label || n.device?.name}
                </text>
                <text y={54} textAnchor="middle" fill="#38bdf8" fontSize={11}>
                  {n.device?.primary_ip}
                </text>
              </g>
            )
          })}
        </svg>
      </main>
    </div>
  )
}
