import { useEffect, useState } from 'react'
import { parseCoordPair, parseSingleCoord } from './coordParser'
import { GalleryImage, ImageGalleryPicker } from './ImageGalleryPicker'
import { CoordPickerModal } from './CoordPickerModal'

interface NodeItem {
  id: number
  node_kind: 'device' | 'submap' | 'static' | 'network' | 'hub' | 'image' | 'cable_chart'
  target_map_id?: number | null
  target_map_name?: string
  x: number
  y: number
  custom_label: string
  badge: string
  device_type?: string
  vendor?: string
  model?: string
  serial_number?: string
  notes?: string
  latitude?: number | null
  longitude?: number | null
  image_id?: number | null
  image_url?: string
  width?: number
  height?: number
  show_border?: boolean
  lock_aspect?: boolean
  cable_id?: number | null
  lag_id?: number | null
  chart_hours?: number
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
  connectedLinksCount?: number
  onClose: () => void
  onChanged: () => void
  onOpenMap: (mapId: number) => void
  canWrite?: boolean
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

export function NodePanel({ node, maps, connectedLinksCount = 0, onClose, onChanged, onOpenMap, canWrite = true }: Props) {
  const [coordsOpen, setCoordsOpen] = useState(() => localStorage.getItem('noc_sec_node_coords') === '1')
  const [coordPickerKind, setCoordPickerKind] = useState<'submap' | 'hub' | null>(null)
  const [hubInvOpen, setHubInvOpen] = useState(() => localStorage.getItem('noc_sec_node_hub_inv') === '1')
  const [label, setLabel] = useState(node.custom_label || '')
  const [targetMapId, setTargetMapId] = useState<number | ''>(node.target_map_id ?? '')
  const [badge, setBadge] = useState(node.badge || '')
  const [deviceType, setDeviceType] = useState(node.device_type || '')
  const [vendor, setVendor] = useState(node.vendor || '')
  const [model, setModel] = useState(node.model || '')
  const [serialNumber, setSerialNumber] = useState(node.serial_number || '')
  const [notes, setNotes] = useState(node.notes || '')
  const [newSubnet, setNewSubnet] = useState('')
  const [nodeLat, setNodeLat] = useState<string>(node.latitude != null ? String(node.latitude) : '')
  const [nodeLng, setNodeLng] = useState<string>(node.longitude != null ? String(node.longitude) : '')
  const [deviceTypes, setDeviceTypes] = useState<{ slug: string; label: string }[]>([])
  const [mapLat, setMapLat] = useState<string>('')
  const [mapLng, setMapLng] = useState<string>('')
  const [imageId, setImageId] = useState<number | null>(node.image_id ?? null)
  const [imgWidth, setImgWidth] = useState<number>(node.width || 160)
  const [imgHeight, setImgHeight] = useState<number>(node.height || 120)
  const [showBorder, setShowBorder] = useState<boolean>(node.show_border !== false)
  const [lockAspect, setLockAspect] = useState<boolean>(node.lock_aspect !== false)
  const [chartHours, setChartHours] = useState<number>(node.chart_hours || 6)
  const [selectedGalleryMeta, setSelectedGalleryMeta] = useState<GalleryImage | null>(null)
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
    setVendor(node.vendor || '')
    setModel(node.model || '')
    setSerialNumber(node.serial_number || '')
    setNotes(node.notes || '')
    setNodeLat(node.latitude != null ? String(node.latitude) : '')
    setNodeLng(node.longitude != null ? String(node.longitude) : '')
    setImageId(node.image_id ?? null)
    setImgWidth(node.width || 160)
    setImgHeight(node.height || 120)
    setShowBorder(node.show_border !== false)
    setLockAspect(node.lock_aspect !== false)
    setChartHours(node.chart_hours || 6)
    setSelectedGalleryMeta(null)
    setSavedMsg(null)
    const tm = maps.find((m) => m.id === node.target_map_id)
    setMapLat(tm?.latitude != null ? String(tm.latitude) : '')
    setMapLng(tm?.longitude != null ? String(tm.longitude) : '')
  }, [node.id, node.custom_label, node.target_map_id, node.badge, node.device_type, node.vendor, node.model, node.serial_number, node.notes, node.latitude, node.longitude, node.image_id, node.width, node.height, node.show_border, node.lock_aspect, maps])

  const save = () => {
    setSavedMsg(null)
    const nLatVal = nodeLat.trim() === '' ? null : Number(nodeLat.trim().replace(',', '.'))
    const nLngVal = nodeLng.trim() === '' ? null : Number(nodeLng.trim().replace(',', '.'))
    const reqs: Promise<unknown>[] = [
      fetch(`/api/nodes/${node.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          custom_label: label,
          target_map_id: node.node_kind === 'submap' && targetMapId ? Number(targetMapId) : null,
          badge,
          device_type: node.node_kind === 'static' || node.node_kind === 'hub' ? deviceType : '',
          vendor: node.node_kind === 'hub' ? vendor : '',
          model: node.node_kind === 'hub' ? model : '',
          serial_number: node.node_kind === 'hub' ? serialNumber : '',
          notes: node.node_kind === 'hub' || node.node_kind === 'network' ? notes : '',
          latitude: (node.node_kind === 'hub' || node.node_kind === 'static') && nLatVal != null && !Number.isNaN(nLatVal) ? nLatVal : null,
          longitude: (node.node_kind === 'hub' || node.node_kind === 'static') && nLngVal != null && !Number.isNaN(nLngVal) ? nLngVal : null,
          ...(node.node_kind === 'image'
            ? {
                image_id: imageId,
                width: Math.max(16, Number(imgWidth) || 160),
                height: Math.max(16, Number(imgHeight) || 120),
                show_border: showBorder,
                lock_aspect: lockAspect
              }
            : node.node_kind === 'cable_chart'
            ? {
                width: Math.max(160, Number(imgWidth) || 290),
                height: Math.max(90, Number(imgHeight) || 150),
                chart_hours: Number(chartHours) || 6
              }
            : {})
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
    let confirmMsg = 'Remover este elemento do mapa?'
    if (node.node_kind === 'hub') {
      if (connectedLinksCount === 2) {
        confirmMsg = 'Este Hub conecta 2 cabos (Ponto-a-Ponto). Ao removê-lo, os 2 trechos serão fundidos em um único cabo contínuo. Continuar?'
      } else if (connectedLinksCount > 0) {
        confirmMsg = `Este Hub possui ${connectedLinksCount} cabo(s) conectado(s) (PTMP/ponta solta). Ao removê-lo, todos os cabos ligados a ele serão removidos. Continuar?`
      }
    }
    if (!window.confirm(confirmMsg)) return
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
      : node.node_kind === 'hub'
      ? 'Hub / Bridge Burro (Sem IP)'
      : node.node_kind === 'image'
      ? 'Imagem no Mapa'
      : node.node_kind === 'cable_chart'
      ? 'Card Gráfico de Cabo'
      : 'Elemento Estático'

  return (
    <aside style={{ width: '100%', boxSizing: 'border-box', userSelect: 'text', background: 'var(--noc-panel, #0b1220)', borderLeft: '1px solid var(--noc-border, #1e293b)', padding: 14, fontSize: 12, color: 'var(--noc-text, #e2e8f0)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <strong style={{ fontSize: 14, color: '#818cf8' }}>{title}</strong>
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
              <button
                onClick={() => onOpenMap(Number(targetMapId))}
                style={{ width: '100%', background: '#312e81', color: '#c7d2fe', border: '1px solid #4f46e5', borderRadius: 6, padding: '6px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer', marginBottom: 8 }}
              >
                Abrir Submapa →
              </button>
              <div style={{ marginBottom: 10, border: '1px solid var(--noc-border, #1e293b)', borderRadius: 6, background: 'rgba(15, 23, 42, 0.35)' }}>
                <button
                  type="button"
                  onClick={() => setCoordsOpen((v) => { const n = !v; localStorage.setItem('noc_sec_node_coords', n ? '1' : '0'); return n })}
                  style={{ width: '100%', background: 'transparent', border: 'none', padding: '6px 8px', display: 'flex', alignItems: 'center', gap: 6, color: '#94a3b8', fontSize: 11, fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}
                >
                  <span style={{ fontSize: 9 }}>{coordsOpen ? '▾' : '▸'}</span>
                  📍 Coordenadas do Submapa
                </button>
                {coordsOpen && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6, alignItems: 'end', padding: '4px 8px 8px 8px', borderTop: '1px solid var(--noc-border, #1e293b)' }}>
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
                    <button
                      type="button"
                      title="Posicionar no Google Maps"
                      onClick={() => setCoordPickerKind('submap')}
                      style={{
                        background: 'var(--noc-input, #0f172a)',
                        color: '#38bdf8',
                        border: '1px solid var(--noc-border, #334155)',
                        borderRadius: 6,
                        padding: '6px 8px',
                        fontSize: 12,
                        cursor: 'pointer',
                        height: 30
                      }}
                    >
                      🗺️
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}

      <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>Rótulo / Texto</label>
      <textarea rows={3} style={inputStyle} value={label} onChange={(e) => setLabel(e.target.value)} />

      <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginTop: 10, marginBottom: 4 }}>Badge (opcional)</label>
      <input style={inputStyle} value={badge} onChange={(e) => setBadge(e.target.value)} placeholder="ex: NET, CORE, VIP" />

      {node.node_kind === 'network' && (() => {
        const subnets = notes.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
        const addSubnet = () => {
          const val = newSubnet.trim()
          if (!val) return
          const next = [...subnets, val].join('\n')
          setNotes(next)
          setNewSubnet('')
        }
        return (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 7, border: '1px solid var(--noc-border, #1e293b)', background: 'rgba(15, 23, 42, 0.45)' }}>
            <strong style={{ display: 'block', fontSize: 11.5, color: '#22d3ee', marginBottom: 6 }}>
              🌐 Redes / Sub-redes ({subnets.length})
            </strong>
            <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
              <input
                style={{ ...inputStyle, flex: 1, fontFamily: 'JetBrains Mono, monospace' }}
                value={newSubnet}
                onChange={(e) => setNewSubnet(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addSubnet()
                  }
                }}
                placeholder="ex: 10.0.0.0/24 ou 192.168.10.0/24"
              />
              <button
                type="button"
                onClick={addSubnet}
                style={{ background: '#0891b2', color: '#fff', border: 'none', borderRadius: 6, padding: '0 10px', cursor: 'pointer', fontWeight: 600 }}
              >
                +
              </button>
            </div>
            {subnets.length === 0 ? (
              <div style={{ fontSize: 10.5, color: '#64748b' }}>Nenhuma sub-rede cadastrada ainda.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 150, overflowY: 'auto' }}>
                {subnets.map((sn, idx) => (
                  <div
                    key={`${sn}-${idx}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 6,
                      padding: '4px 8px',
                      borderRadius: 5,
                      background: 'var(--noc-input, #0f172a)',
                      border: '1px solid var(--noc-border, #334155)',
                      fontFamily: 'JetBrains Mono, monospace',
                      fontSize: 11,
                      color: '#67e8f9'
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sn}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = subnets.filter((_, i) => i !== idx).join('\n')
                        setNotes(next)
                      }}
                      title="Remover sub-rede"
                      style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 12 }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })()}

      {node.node_kind === 'cable_chart' && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8, padding: 8, borderRadius: 6, border: '1px solid var(--noc-border, #334155)', background: 'rgba(15, 23, 42, 0.35)' }}>
          <div>
            <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Janela do Gráfico</label>
            <select style={inputStyle} value={chartHours} onChange={(e) => setChartHours(Number(e.target.value) || 6)}>
              <option value={1}>1 hora</option>
              <option value={6}>6 horas</option>
              <option value={24}>24 horas</option>
              <option value={168}>7 dias</option>
            </select>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <div>
              <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Largura (px)</label>
              <input type="number" min={160} style={inputStyle} value={Math.round(imgWidth)} onChange={(e) => setImgWidth(Math.max(160, Number(e.target.value) || 290))} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Altura (px)</label>
              <input type="number" min={90} style={inputStyle} value={Math.round(imgHeight)} onChange={(e) => setImgHeight(Math.max(90, Number(e.target.value) || 150))} />
            </div>
          </div>
        </div>
      )}

      {(node.node_kind === 'static' || node.node_kind === 'hub') && (
        <>
          <label style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginTop: 10, marginBottom: 4 }}>Tipo / Formato Visual (opcional)</label>
          <select style={inputStyle} value={deviceType} onChange={(e) => setDeviceType(e.target.value)}>
            <option value="">{node.node_kind === 'hub' ? 'Padrão (Ícone Hub / Bridge)' : 'Padrão (Caixa de Texto)'}</option>
            {deviceTypes.map((dt) => (
              <option key={dt.slug} value={dt.slug}>
                {dt.label}
              </option>
            ))}
          </select>
        </>
      )}

      {node.node_kind === 'image' && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 8, borderRadius: 6, border: '1px solid var(--noc-border, #334155)', background: 'rgba(15, 23, 42, 0.35)' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
              <input type="checkbox" checked={showBorder} onChange={(e) => setShowBorder(e.target.checked)} />
              <span>Exibir borda / moldura</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
              <input type="checkbox" checked={lockAspect} onChange={(e) => setLockAspect(e.target.checked)} />
              <span>Manter proporção ao redimensionar</span>
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 2 }}>
              <div>
                <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Largura (px)</label>
                <input
                  type="number"
                  min={16}
                  style={inputStyle}
                  value={Math.round(imgWidth)}
                  onChange={(e) => {
                    const nw = Math.max(16, Number(e.target.value) || 16)
                    if (lockAspect && imgWidth > 0) {
                      setImgHeight(Math.max(16, Math.round((nw * imgHeight) / imgWidth)))
                    }
                    setImgWidth(nw)
                  }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Altura (px)</label>
                <input
                  type="number"
                  min={16}
                  style={inputStyle}
                  value={Math.round(imgHeight)}
                  onChange={(e) => {
                    const nh = Math.max(16, Number(e.target.value) || 16)
                    if (lockAspect && imgHeight > 0) {
                      setImgWidth(Math.max(16, Math.round((nh * imgWidth) / imgHeight)))
                    }
                    setImgHeight(nh)
                  }}
                />
              </div>
            </div>
            {selectedGalleryMeta && selectedGalleryMeta.width > 0 && selectedGalleryMeta.height > 0 && (
              <button
                type="button"
                onClick={() => {
                  const w = Math.max(16, Math.round(imgWidth || 160))
                  const h = Math.max(16, Math.round((w * selectedGalleryMeta.height) / selectedGalleryMeta.width))
                  setImgWidth(w)
                  setImgHeight(h)
                }}
                style={{ background: 'transparent', border: '1px solid var(--noc-border, #334155)', borderRadius: 5, color: '#38bdf8', fontSize: 11, padding: '4px 8px', cursor: 'pointer' }}
              >
                Ajustar para proporção original ({selectedGalleryMeta.width}×{selectedGalleryMeta.height})
              </button>
            )}
          </div>

          <ImageGalleryPicker
            compact
            selectedImageId={imageId}
            onSelect={(img) => {
              setImageId(img.id)
              setSelectedGalleryMeta(img)
              if (img.width > 0 && img.height > 0) {
                const targetW = Math.min(320, Math.max(80, imgWidth || 160))
                setImgWidth(targetW)
                setImgHeight(Math.max(24, Math.round((targetW * img.height) / img.width)))
              }
            }}
          />
        </div>
      )}

      {node.node_kind === 'static' && (
        <div style={{ marginTop: 10, padding: '8px', borderRadius: 6, border: '1px solid var(--noc-border, #1e293b)', background: 'rgba(15, 23, 42, 0.35)' }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: '#38bdf8', marginBottom: 6 }}>📍 Coordenadas Geográficas</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6, alignItems: 'end' }}>
            <div>
              <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Latitude</label>
              <input
                type="text"
                inputMode="decimal"
                style={inputStyle}
                value={nodeLat}
                onPaste={(e) => {
                  const txt = e.clipboardData.getData('text')
                  const pair = parseCoordPair(txt)
                  if (pair) {
                    e.preventDefault()
                    setNodeLat(String(pair.lat))
                    setNodeLng(String(pair.lng))
                  } else {
                    const single = parseSingleCoord(txt)
                    if (single != null) {
                      e.preventDefault()
                      setNodeLat(String(single))
                    }
                  }
                }}
                onChange={(e) => {
                  const v = e.target.value
                  const pair = parseCoordPair(v)
                  if (pair) {
                    setNodeLat(String(pair.lat))
                    setNodeLng(String(pair.lng))
                  } else {
                    setNodeLat(v)
                  }
                }}
                onBlur={() => {
                  const single = parseSingleCoord(nodeLat)
                  if (single != null) setNodeLat(String(single))
                }}
                placeholder="-15.79 ou cole o par"
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Longitude</label>
              <input
                type="text"
                inputMode="decimal"
                style={inputStyle}
                value={nodeLng}
                onPaste={(e) => {
                  const txt = e.clipboardData.getData('text')
                  const pair = parseCoordPair(txt)
                  if (pair) {
                    e.preventDefault()
                    setNodeLat(String(pair.lat))
                    setNodeLng(String(pair.lng))
                  } else {
                    const single = parseSingleCoord(txt)
                    if (single != null) {
                      e.preventDefault()
                      setNodeLng(String(single))
                    }
                  }
                }}
                onChange={(e) => {
                  const v = e.target.value
                  const pair = parseCoordPair(v)
                  if (pair) {
                    setNodeLat(String(pair.lat))
                    setNodeLng(String(pair.lng))
                  } else {
                    setNodeLng(v)
                  }
                }}
                onBlur={() => {
                  const single = parseSingleCoord(nodeLng)
                  if (single != null) setNodeLng(String(single))
                }}
                placeholder="-47.88 ou cole o par"
              />
            </div>
            <button
              type="button"
              title="Posicionar no Google Maps"
              onClick={() => setCoordPickerKind('hub')}
              style={{
                background: 'var(--noc-input, #0f172a)',
                color: '#38bdf8',
                border: '1px solid var(--noc-border, #334155)',
                borderRadius: 6,
                padding: '6px 8px',
                fontSize: 12,
                cursor: 'pointer',
                height: 30
              }}
            >
              🗺️
            </button>
          </div>
        </div>
      )}

      {node.node_kind === 'hub' && (
        <div style={{ marginTop: 10, border: '1px solid var(--noc-border, #1e293b)', borderRadius: 6, background: 'rgba(15, 23, 42, 0.35)' }}>
          <button
            type="button"
            onClick={() => setHubInvOpen((v) => { const n = !v; localStorage.setItem('noc_sec_node_hub_inv', n ? '1' : '0'); return n })}
            style={{ width: '100%', background: 'transparent', border: 'none', padding: '7px 8px', display: 'flex', alignItems: 'center', gap: 6, color: '#38bdf8', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}
          >
            <span style={{ fontSize: 9, color: '#94a3b8' }}>{hubInvOpen ? '▾' : '▸'}</span>
            🏷 Inventário & Anotações (Passivo)
          </button>
          {hubInvOpen && (
            <div style={{ padding: '4px 8px 8px 8px', borderTop: '1px solid var(--noc-border, #1e293b)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 4 }}>
            <div>
              <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Marca / Fabricante</label>
              <input style={inputStyle} value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="ex: TP-Link, Furukawa" />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Modelo</label>
              <input style={inputStyle} value={model} onChange={(e) => setModel(e.target.value)} placeholder="ex: Splitter 1x8, Switch" />
            </div>
          </div>
          <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginTop: 8, marginBottom: 3 }}>Nº de Série (SN)</label>
          <input style={inputStyle} value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} placeholder="Opcional..." />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6, alignItems: 'end', marginTop: 8 }}>
            <div>
              <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Latitude</label>
              <input
                type="text"
                inputMode="decimal"
                style={inputStyle}
                value={nodeLat}
                onPaste={(e) => {
                  const txt = e.clipboardData.getData('text')
                  const pair = parseCoordPair(txt)
                  if (pair) {
                    e.preventDefault()
                    setNodeLat(String(pair.lat))
                    setNodeLng(String(pair.lng))
                  } else {
                    const single = parseSingleCoord(txt)
                    if (single != null) {
                      e.preventDefault()
                      setNodeLat(String(single))
                    }
                  }
                }}
                onChange={(e) => {
                  const v = e.target.value
                  const pair = parseCoordPair(v)
                  if (pair) {
                    setNodeLat(String(pair.lat))
                    setNodeLng(String(pair.lng))
                  } else {
                    setNodeLat(v)
                  }
                }}
                onBlur={() => {
                  const single = parseSingleCoord(nodeLat)
                  if (single != null) setNodeLat(String(single))
                }}
                placeholder="-15.79 ou cole o par"
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginBottom: 3 }}>Longitude</label>
              <input
                type="text"
                inputMode="decimal"
                style={inputStyle}
                value={nodeLng}
                onPaste={(e) => {
                  const txt = e.clipboardData.getData('text')
                  const pair = parseCoordPair(txt)
                  if (pair) {
                    e.preventDefault()
                    setNodeLat(String(pair.lat))
                    setNodeLng(String(pair.lng))
                  } else {
                    const single = parseSingleCoord(txt)
                    if (single != null) {
                      e.preventDefault()
                      setNodeLng(String(single))
                    }
                  }
                }}
                onChange={(e) => {
                  const v = e.target.value
                  const pair = parseCoordPair(v)
                  if (pair) {
                    setNodeLat(String(pair.lat))
                    setNodeLng(String(pair.lng))
                  } else {
                    setNodeLng(v)
                  }
                }}
                onBlur={() => {
                  const single = parseSingleCoord(nodeLng)
                  if (single != null) setNodeLng(String(single))
                }}
                placeholder="-47.88 ou cole o par"
              />
            </div>
            <button
              type="button"
              title="Posicionar no Google Maps"
              onClick={() => setCoordPickerKind('hub')}
              style={{
                background: 'var(--noc-input, #0f172a)',
                color: '#38bdf8',
                border: '1px solid var(--noc-border, #334155)',
                borderRadius: 6,
                padding: '6px 8px',
                fontSize: 12,
                cursor: 'pointer',
                height: 30
              }}
            >
              🗺️
            </button>
          </div>
          <label style={{ display: 'block', fontSize: 10.5, color: '#94a3b8', marginTop: 8, marginBottom: 3 }}>Anotações</label>
          <textarea rows={3} style={inputStyle} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Observações de campo, caixa, poste, porta..." />
          <div style={{ marginTop: 6, fontSize: 10.5, color: '#94a3b8' }}>
            Cabos conectados: <strong style={{ color: '#e2e8f0' }}>{connectedLinksCount}</strong>{' '}
            {connectedLinksCount === 2 ? '(P2P — funde ao remover)' : connectedLinksCount > 2 ? '(PTMP — remove cabos ao excluir)' : ''}
          </div>
            </div>
          )}
        </div>
      )}

      {savedMsg && <div style={{ marginTop: 8, fontSize: 11, color: '#34d399', fontWeight: 600 }}>{savedMsg}</div>}
      {canWrite && (
        <>
          <button onClick={save} style={{ marginTop: 14, width: '100%', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            Salvar Alterações
          </button>
          <button onClick={remove} style={{ marginTop: 8, width: '100%', background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 6, padding: '7px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            Remover do Mapa
          </button>
        </>
      )}
      {coordPickerKind && (
        <CoordPickerModal
          title={label || 'Elemento'}
          initialLat={(() => {
            const raw = coordPickerKind === 'submap' ? mapLat : nodeLat
            const n = Number(String(raw).replace(',', '.'))
            return raw.trim() !== '' && !Number.isNaN(n) ? n : null
          })()}
          initialLng={(() => {
            const raw = coordPickerKind === 'submap' ? mapLng : nodeLng
            const n = Number(String(raw).replace(',', '.'))
            return raw.trim() !== '' && !Number.isNaN(n) ? n : null
          })()}
          onPick={(lat, lng) => {
            if (coordPickerKind === 'submap') {
              setMapLat(String(lat))
              setMapLng(String(lng))
            } else {
              setNodeLat(String(lat))
              setNodeLng(String(lng))
            }
          }}
          onClose={() => setCoordPickerKind(null)}
        />
      )}
    </aside>
  )
}
