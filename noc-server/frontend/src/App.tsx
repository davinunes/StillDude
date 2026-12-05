import { useEffect, useRef, useState } from 'react'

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
  latency_ms?: number
}

interface MapNode {
  id: number
  node_kind: 'device' | 'submap' | 'static'
  device_id: number | null
  target_map_id?: number | null
  target_map_name?: string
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
  oper_status?: string
}

interface Topology {
  map: NocMap
  groups: MapGroup[]
  nodes: MapNode[]
  links: Link[]
}

const SPREAD = 1.65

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

function formatSpeed(mbps: number) {
  if (mbps >= 1000) return `${mbps / 1000}G`
  return `${mbps}M`
}

function formatBps(bps: number) {
  if (bps >= 1_000_000_000) return `${(bps / 1_000_000_000).toFixed(1)}G`
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(1)}M`
  if (bps >= 1_000) return `${Math.round(bps / 1_000)}K`
  return `${Math.round(bps)}`
}

function bezierGeometry(x1: number, y1: number, x2: number, y2: number, offset: number) {
  const mx = (x1 + x2) / 2
  const my = (y1 + y2) / 2
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  const cx = mx - (dy / len) * offset
  const cy = my + (dx / len) * offset
  const midX = 0.25 * x1 + 0.5 * cx + 0.25 * x2
  const midY = 0.25 * y1 + 0.5 * cy + 0.25 * y2
  const path = offset === 0 ? `M ${x1} ${y1} L ${x2} ${y2}` : `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`
  return { path, midX, midY }
}

export default function App() {
  const [maps, setMaps] = useState<NocMap[]>([])
  const [activeMapId, setActiveMapId] = useState<number | null>(null)
  const [topo, setTopo] = useState<Topology | null>(null)
  const [pan, setPan] = useState({ x: 80, y: 80 })
  const [zoom, setZoom] = useState(1)
  const [importing, setImporting] = useState(false)
  const [importMsg, setImportMsg] = useState<string | null>(null)
  const draggingCanvas = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)
  const draggingNode = useRef<{ nodeId: number; startX: number; startY: number; origX: number; origY: number } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const loadMaps = (selectLast = false) => {
    fetch('/api/maps')
      .then((r) => r.json())
      .then((list: NocMap[]) => {
        setMaps(list)
        if (list.length > 0 && (activeMapId == null || selectLast)) {
          setActiveMapId(selectLast ? list[list.length - 1].id : list[0].id)
        }
      })
      .catch(() => {})
  }

  useEffect(() => {
    loadMaps()
  }, [])

  useEffect(() => {
    if (activeMapId == null) return
    let cancelled = false
    const fetchTopo = (centerView: boolean) => {
      fetch(`/api/maps/${activeMapId}/topology`)
        .then((r) => r.json())
        .then((data: Topology) => {
          if (cancelled || draggingNode.current) return
          setTopo(data)
          if (centerView && data.nodes && data.nodes.length > 0) {
            const xs = data.nodes.map((n) => n.x)
            const ys = data.nodes.map((n) => n.y)
            const minX = Math.min(...xs) * SPREAD
            const minY = Math.min(...ys) * SPREAD
            setPan({ x: 120 - minX, y: 120 - minY })
            setZoom(1)
          }
        })
        .catch(() => {})
    }
    fetchTopo(true)
    const timer = window.setInterval(() => fetchTopo(false), 5000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [activeMapId])

  const handleImportFile = (file: File) => {
    setImporting(true)
    setImportMsg('Iniciando envio...')
    const fd = new FormData()
    fd.append('file', file)

    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/import/dude')

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        const pct = Math.round((ev.loaded / ev.total) * 100)
        const mbLoaded = (ev.loaded / (1024 * 1024)).toFixed(0)
        const mbTotal = (ev.total / (1024 * 1024)).toFixed(0)
        setImportMsg(pct < 100 ? `Enviando ${pct}% (${mbLoaded}/${mbTotal} MB)...` : 'Processando dude.db...')
      }
    }

    xhr.onload = () => {
      setImporting(false)
      try {
        const data = JSON.parse(xhr.responseText)
        if (xhr.status >= 200 && xhr.status < 300) {
          setImportMsg(
            `Importado: ${data.maps} mapas, ${data.devices_new} devices novos (${data.devices_reused} reutilizados), ${data.links} links`
          )
          loadMaps(true)
        } else {
          setImportMsg(`Erro: ${data.error || 'falha na importação'}`)
        }
      } catch {
        setImportMsg(`Erro HTTP ${xhr.status}`)
      }
    }

    xhr.onerror = () => {
      setImporting(false)
      setImportMsg('Erro de conexão durante o envio')
    }

    xhr.send(fd)
  }

  const nodeById = new Map<number, MapNode>()
  topo?.nodes.forEach((n) => nodeById.set(n.id, n))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: '#060b16', userSelect: 'none' }}>
      <header
        style={{
          height: 50,
          borderBottom: '1px solid #1e293b',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 16px',
          background: '#091122',
          gap: 12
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
              padding: '5px 10px',
              maxWidth: 280
            }}
          >
            {maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <span style={{ fontSize: 12, color: '#64748b' }}>
            {topo ? `${topo.nodes.length} nós • ${topo.links.length} links` : ''}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {importMsg && <span style={{ fontSize: 12, color: '#34d399' }}>{importMsg}</span>}
          <input
            ref={fileInputRef}
            type="file"
            accept=".db"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) handleImportFile(f)
              e.target.value = ''
            }}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            style={{
              background: '#1d4ed8',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              padding: '6px 12px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            {importing ? 'Importando...' : 'Importar dude.db'}
          </button>
          <button
            onClick={() => {
              if (!window.confirm('Tem certeza? Isso apagará todos os mapas, dispositivos, links e métricas para uma nova importação.')) return
              fetch('/api/admin/reset-db', { method: 'POST' })
                .then((r) => {
                  if (!r.ok) throw new Error('Falha ao limpar banco')
                  setMaps([])
                  setActiveMapId(null)
                  setTopo(null)
                  setImportMsg('Banco limpo. Pronto para importar.')
                })
                .catch(() => setImportMsg('Erro ao limpar o banco'))
            }}
            disabled={importing}
            style={{
              background: '#3f151d',
              color: '#fca5a5',
              border: '1px solid #7f1d1d',
              borderRadius: 6,
              padding: '6px 10px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            Limpar DB
          </button>
        </div>
      </header>

      <main
        style={{
          flex: 1,
          position: 'relative',
          overflow: 'hidden',
          cursor: draggingCanvas.current ? 'grabbing' : 'grab',
          backgroundImage: 'radial-gradient(#1e293b 1px, transparent 1px)',
          backgroundSize: `${24 * zoom}px ${24 * zoom}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`
        }}
        onWheel={(e) => {
          e.preventDefault()
          const factor = e.deltaY < 0 ? 1.1 : 0.9
          setZoom((z) => Math.min(3, Math.max(0.2, z * factor)))
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) return
          draggingCanvas.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y }
        }}
        onMouseMove={(e) => {
          if (draggingNode.current && topo) {
            const dx = (e.clientX - draggingNode.current.startX) / (zoom * SPREAD)
            const dy = (e.clientY - draggingNode.current.startY) / (zoom * SPREAD)
            const nx = Math.round(draggingNode.current.origX + dx)
            const ny = Math.round(draggingNode.current.origY + dy)
            const targetId = draggingNode.current.nodeId
            setTopo({
              ...topo,
              nodes: topo.nodes.map((n) => (n.id === targetId ? { ...n, x: nx, y: ny } : n))
            })
            return
          }
          if (draggingCanvas.current) {
            setPan({
              x: draggingCanvas.current.origX + (e.clientX - draggingCanvas.current.startX),
              y: draggingCanvas.current.origY + (e.clientY - draggingCanvas.current.startY)
            })
          }
        }}
        onMouseUp={() => {
          if (draggingNode.current && topo) {
            const moved = topo.nodes.find((n) => n.id === draggingNode.current?.nodeId)
            if (moved) {
              fetch(`/api/nodes/${moved.id}/position`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ x: moved.x, y: moved.y })
              }).catch(() => {})
            }
          }
          draggingNode.current = null
          draggingCanvas.current = null
        }}
      >
        <svg width="100%" height="100%">
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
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
              const { path, midX, midY } = bezierGeometry(src.x * SPREAD, src.y * SPREAD, dst.x * SPREAD, dst.y * SPREAD, l.curve_offset)
              const hasTraffic = l.rx_bps > 0 || l.tx_bps > 0
              const trafficStr = hasTraffic ? `↓${formatBps(l.rx_bps)} ↑${formatBps(l.tx_bps)}` : ''
              const topLabel = l.src_if_name ? `${l.src_if_name} • ${formatSpeed(l.speed_mbps)}` : formatSpeed(l.speed_mbps)
              const strokeCol = l.oper_status === 'down' ? '#ef4444' : hasTraffic ? '#38bdf8' : '#475569'
              const boxH = hasTraffic ? 28 : 19
              return (
                <g key={l.id}>
                  <path d={path} fill="none" stroke={strokeCol} strokeWidth={2} />
                  <rect
                    x={midX - 48}
                    y={midY - boxH / 2}
                    width={96}
                    height={boxH}
                    rx={4}
                    fill="rgba(15, 23, 42, 0.92)"
                    stroke="#334155"
                    strokeWidth={1}
                  />
                  <text x={midX} y={hasTraffic ? midY - 2 : midY + 3.5} textAnchor="middle" fill="#cbd5e1" fontSize={9.5}>
                    {topLabel.slice(0, 17)}
                  </text>
                  {hasTraffic && (
                    <text x={midX} y={midY + 9.5} textAnchor="middle" fill="#38bdf8" fontSize={9.5} fontWeight={600}>
                      {trafficStr}
                    </text>
                  )}
                </g>
              )
            })}

            {topo?.nodes.map((n) => {
              const handleDown = (e: React.MouseEvent) => {
                e.stopPropagation()
                draggingNode.current = { nodeId: n.id, startX: e.clientX, startY: e.clientY, origX: n.x, origY: n.y }
              }

              if (n.node_kind === 'submap') {
                const rawLabel = (n.custom_label || '').trim()
                const label = !rawLabel || rawLabel.includes('[NetMap.') ? (n.target_map_name || 'Submapa') : rawLabel
                return (
                  <g
                    key={n.id}
                    transform={`translate(${n.x * SPREAD}, ${n.y * SPREAD})`}
                    style={{ cursor: 'pointer' }}
                    onMouseDown={handleDown}
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      if (n.target_map_id) setActiveMapId(n.target_map_id)
                    }}
                  >
                    <title>Duplo clique para abrir: {label}</title>
                    <path
                      d="M -20 9 C -27 9 -30 2 -27 -4 C -24 -10 -18 -11 -13 -9 C -10 -18 3 -19 10 -12 C 17 -15 25 -10 25 -3 C 30 0 29 9 21 9 Z"
                      fill="#0f172a"
                      stroke="#818cf8"
                      strokeWidth={2}
                    />
                    <text y={24} textAnchor="middle" fill="#c7d2fe" fontSize={11} fontWeight={600}>
                      {label}
                    </text>
                  </g>
                )
              }

              if (n.node_kind === 'static') {
                const label = (n.custom_label || 'Static').split(/\r?\n/)[0].slice(0, 32)
                const boxW = Math.max(76, label.length * 6.8 + 16)
                return (
                  <g
                    key={n.id}
                    transform={`translate(${n.x * SPREAD}, ${n.y * SPREAD})`}
                    style={{ cursor: 'move' }}
                    onMouseDown={handleDown}
                  >
                    <rect
                      x={-boxW / 2}
                      y={-13}
                      width={boxW}
                      height={26}
                      rx={6}
                      fill="#0f172a"
                      stroke="#475569"
                      strokeDasharray="4 3"
                      strokeWidth={1.3}
                    />
                    <text y={4} textAnchor="middle" fill="#cbd5e1" fontSize={10.5} fontWeight={500}>
                      {label}
                    </text>
                  </g>
                )
              }

              const color = statusColor(n.device?.status)
              return (
                <g
                  key={n.id}
                  transform={`translate(${n.x * SPREAD}, ${n.y * SPREAD})`}
                  style={{ cursor: 'move' }}
                  onMouseDown={handleDown}
                >
                  <circle r={19} fill="#091122" stroke={color} strokeWidth={2.5} />
                  <text y={33} textAnchor="middle" fill="#e2e8f0" fontSize={11} fontWeight={600}>
                    {n.custom_label || n.device?.name}
                  </text>
                  <text y={46} textAnchor="middle" fill="#38bdf8" fontSize={10}>
                    {n.device?.primary_ip}
                  </text>
                  {n.device?.status === 'up' && (n.device?.latency_ms ?? 0) > 0 && (
                    <text y={58} textAnchor="middle" fill="#22c55e" fontSize={9.5}>
                      {n.device!.latency_ms!.toFixed(1)} ms
                    </text>
                  )}
                </g>
              )
            })}
          </g>
        </svg>
      </main>
    </div>
  )
}
