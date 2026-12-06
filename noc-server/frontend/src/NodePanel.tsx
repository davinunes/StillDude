import { useEffect, useState } from 'react'
import { parseCoordPair, parseSingleCoord } from './coordParser'

interface NodeItem {
  id: number
  node_kind: 'device' | 'submap' | 'static' | 'network'
  target_map_id?: number | null
  target_map_name?: string
  x: number
  y: number
  custom_label: string
  badge: string
  device_type?: string
}

interface MapOpt {
  id: number
  name: string
  latitude?: number | null
  longitude?: number | null
}

interface Props {
  node: NodeItem
  maps: MapOpt[]
  onClose: () => void
  onChanged: () => void
  onOpenMap: (mapId: number) => void
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: 'var(--noc-input, #0f172a)',
  color: 'var(--noc-text, #e2e8f0)',
  border: '1px solid var(--noc-border, #334155)',
  borderRadius: 6,
  padding: '6px 8px',
  fontSize: 12,
  boxSizing: 'border-box'
}

export function NodePanel({ node, maps, onClose, onChanged, onOpenMap }: Props) {
  const [label, setLabel] = useState(node.custom_label || '')
  const [targetMapId, setTargetMapId] = useState<number | ''>(node.target_map_id ?? '')
  const [badge, setBadge] = useState(node.badge || '')
  const [deviceType, setDeviceType] = useState(node.device_type || '')
  const [deviceTypes, setDeviceTypes] = useState<{ slug: string; label: string }[]>([])
  const [mapLat, setMapLat] = useState<string>('')
  const [mapLng, setMapLng] = useState<string>('')
  const [savedMsg, setSavedMsg] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/device-types')
      .then((r) => r.json())
      .then((list) => {
        if (Array.isArray(list)) setDeviceTypes(list)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    setLabel(node.custom_label || '')
    setTargetMapId(node.target_map_id ?? '')
    setBadge(node.badge || '')
    setDeviceType(node.device_type || '')
    setSavedMsg(null)
    const tm = maps.find((m) => m.id === node.target_map_id)
    setMapLat(tm?.latitude != null ? String(tm.latitude) : '')
    setMapLng(tm?.longitude != null ? String(tm.longitude) : '')
  }, [node.id, node.custom_label, node.target_map_id, node.badge, node.device_type, maps])

  const save = () => {
    setSavedMsg(null)
    const reqs: Promise<unknown>[] = [
      fetch(`/api/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          custom_label: label,
          target_map_id: node.node_kind === 'submap' && targetMapId ? Number(targetMapId) : null,
          badge,
          device_type: node.node_kind === 'static' ? deviceType : ''
        })
      })
    ]
    if (node.node_kind === 'submap' && targetMapId && mapLat.trim() !== '' && mapLng.trim() !== '') {
      const latN = Number(mapLat.trim().replace(',', '.'))
      const lngN = Number(mapLng.trim().replace(',', '.'))
      if (!Number.isNaN(latN) && !Number.isNaN(lngN)) {
        reqs.push(
          fetch(`/api/maps/${targetMapId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ latitude: latN, longitude: lngN })
          })
        )
      }
    }
    Promise.all(reqs).then(() => {
      setSavedMsg('✓ Salvo!')
      onChanged()
    })
  }

  const remove = () => {
    if (!window.confirm('Remover este elemento do mapa?')) return
    fetch(`/api/nodes/${node.id}`, { method: 'DELETE' }).then(() => {
      onClose()
      onChanged()
    })
  }

  const title =
    node.node_kind === 'submap'
      ? 'Atalho de Submapa (Nuvem)'
      : node.node_kind === 'network'
      ? 'Network / Subnet'
      : 'Elemento Estático'

  return (
    <aside style={{ width: '100%', boxSizing: 'border-box', userSelect: 'text', background: 'var(--noc-panel, #0b1220)', borderLeft: '1px solid var(--noc-border, #1e293b)', padding: 14, fontSize: 12, color: 'var(--noc-text, #e2e8f0)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <strong style={{ fontSize: 14, color: '#818cf8' }}>{title}</strong>
        <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
      </div>

      <div style={{ fontSize: 11, color: '#64748b', marginBottom: 10 }}>
        Posição: X={Math.round(node.x)} • Y={Math.round(node.y)}
      </div>

      {node.node_kind === 'submap' && (
        <>
          <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>Mapa de Destino</label>
          <select
            style={{ ...inputStyle, marginBottom: 10 }}
            value={targetMapId}
            onChange={(e) => {
              const mid = e.target.value ? Number(e.target.value) : ''
              setTargetMapId(mid)
              const tm = mid ? maps.find((m) => m.id === mid) : undefined
              setMapLat(tm?.latitude != null ? String(tm.latitude) : '')
              setMapLng(tm?.longitude != null ? String(tm.longitude) : '')
            }}
          >
            <option value="">Selecione...</option>
            {maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          {targetMapId && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 8 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Latitude Mapa</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    style={inputStyle}
                    value={mapLat}
                    onPaste={(e) => {
                      const txt = e.clipboardData.getData('text')
                      const pair = parseCoordPair(txt)
                      if (pair) {
                        e.preventDefault()
                        setMapLat(String(pair.lat))
                        setMapLng(String(pair.lng))
                      } else {
                        const single = parseSingleCoord(txt)
                        if (single != null) {
                          e.preventDefault()
                          setMapLat(String(single))
                        }
                      }
                    }}
                    onChange={(e) => {
                      const v = e.target.value
                      const pair = parseCoordPair(v)
                      if (pair) {
                        setMapLat(String(pair.lat))
                        setMapLng(String(pair.lng))
                      } else {
                        setMapLat(v)
                      }
                    }}
                    onBlur={() => {
                      const single = parseSingleCoord(mapLat)
                      if (single != null) setMapLat(String(single))
                    }}
                    placeholder="-15.79 ou cole o par"
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Longitude Mapa</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    style={inputStyle}
                    value={mapLng}
                    onPaste={(e) => {
                      const txt = e.clipboardData.getData('text')
                      const pair = parseCoordPair(txt)
                      if (pair) {
                        e.preventDefault()
                        setMapLat(String(pair.lat))
                        setMapLng(String(pair.lng))
                      } else {
                        const single = parseSingleCoord(txt)
                        if (single != null) {
                          e.preventDefault()
                          setMapLng(String(single))
                        }
                      }
                    }}
                    onChange={(e) => {
                      const v = e.target.value
                      const pair = parseCoordPair(v)
                      if (pair) {
                        setMapLat(String(pair.lat))
                        setMapLng(String(pair.lng))
                      } else {
                        setMapLng(v)
                      }
                    }}
                    onBlur={() => {
                      const single = parseSingleCoord(mapLng)
                      if (single != null) setMapLng(String(single))
                    }}
                    placeholder="-47.88 ou cole o par"
                  />
                </div>
              </div>
              <button
                onClick={() => onOpenMap(Number(targetMapId))}
                style={{ width: '100%', background: '#312e81', color: '#c7d2fe', border: '1px solid #4f46e5', borderRadius: 6, padding: '6px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer', marginBottom: 10 }}
              >
                Abrir Submapa →
              </button>
            </>
          )}
        </>
      )}

      <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>Rótulo / Texto</label>
      <textarea rows={3} style={inputStyle} value={label} onChange={(e) => setLabel(e.target.value)} />

      <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginTop: 10, marginBottom: 4 }}>Badge (opcional)</label>
      <input style={inputStyle} value={badge} onChange={(e) => setBadge(e.target.value)} placeholder="ex: NET, CORE, VIP" />

      {node.node_kind === 'static' && (
        <>
          <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginTop: 10, marginBottom: 4 }}>Tipo / Formato Visual (opcional)</label>
          <select style={inputStyle} value={deviceType} onChange={(e) => setDeviceType(e.target.value)}>
            <option value="">Padrão (Caixa de Texto)</option>
            {deviceTypes.map((dt) => (
              <option key={dt.slug} value={dt.slug}>
                {dt.label}
              </option>
            ))}
          </select>
        </>
      )}

      {savedMsg && <div style={{ marginTop: 8, fontSize: 11, color: '#34d399', fontWeight: 600 }}>{savedMsg}</div>}
      <button onClick={save} style={{ marginTop: 14, width: '100%', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
        Salvar Alterações
      </button>
      <button onClick={remove} style={{ marginTop: 8, width: '100%', background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 6, padding: '7px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
        Remover do Mapa
      </button>
    </aside>
  )
}
