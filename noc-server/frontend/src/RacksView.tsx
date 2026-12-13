import { useEffect, useState } from 'react'
import { SearchSelect } from './SearchSelect'

interface RackItem {
  id: number
  map_id?: number | null
  name: string
  u_height: number
  width_inches: number
  numbering_dir: 'asc' | 'desc'
  manufacturer_id?: number | null
  manufacturer_name: string
  model_name: string
  location: string
  notes: string
  used_units: number
}

interface RackUnitItem {
  id: number
  rack_id: number
  face: 'front' | 'rear'
  u_start: number
  u_height: number
  device_id?: number | null
  device_name: string
  device_ip: string
  device_status: string
  model_name: string
  custom_label: string
  color: string
}

interface DeviceOpt {
  id: number
  name: string
  primary_ip: string
  model_id?: number | null
  u_height?: number
}

interface ModelOpt {
  id: number
  manufacturer_name: string
  name: string
  u_height: number
}

interface Props {
  activeMapId: number | null
  canWrite: boolean
  onSelectDevice: (deviceId: number) => void
  onOpenCatalog: () => void
}

const inp: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  background: 'var(--noc-input, #0f172a)',
  color: 'var(--noc-text, #e2e8f0)',
  border: '1px solid var(--noc-border, #334155)',
  borderRadius: 6,
  padding: '6px 8px',
  fontSize: 12
}

export function RacksView({ activeMapId, canWrite, onSelectDevice, onOpenCatalog }: Props) {
  const [racks, setRacks] = useState<RackItem[]>([])
  const [selectedRackId, setSelectedRackId] = useState<number | null>(null)
  const [units, setUnits] = useState<RackUnitItem[]>([])
  const [manufacturers, setManufacturers] = useState<{ id: number; name: string }[]>([])
  const [devices, setDevices] = useState<DeviceOpt[]>([])
  const [models, setModels] = useState<ModelOpt[]>([])

  const [showForm, setShowForm] = useState(false)
  const [rkName, setRkName] = useState('')
  const [rkU, setRkU] = useState(42)
  const [rkWidth, setRkWidth] = useState<19 | 10>(19)
  const [rkDir, setRkDir] = useState<'asc' | 'desc'>('asc')
  const [rkMfgId, setRkMfgId] = useState<number | ''>('')
  const [rkModel, setRkModel] = useState('')
  const [rkLoc, setRkLoc] = useState('')

  const [slotModal, setSlotModal] = useState<{ face: 'front' | 'rear'; uStart: number } | null>(null)
  const [dragUnit, setDragUnit] = useState<RackUnitItem | null>(null)
  const [dragOverTarget, setDragOverTarget] = useState<{ face: 'front' | 'rear'; uStart: number } | null>(null)
  const [slotDevId, setSlotDevId] = useState<number | ''>('')
  const [slotCustomLabel, setSlotCustomLabel] = useState('')
  const [slotUHeight, setSlotUHeight] = useState<number>(0)
  const [slotColor, setSlotColor] = useState('#1e3a8a')
  const [slotErr, setSlotErr] = useState<string | null>(null)
  const [rackScope, setRackScope] = useState<'map' | 'all'>('map')
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 768)
  const [mobileShowSidebar, setMobileShowSidebar] = useState(false)
  const [winH, setWinH] = useState(() => window.innerHeight)

  useEffect(() => {
    const onResize = () => {
      setIsMobile(window.innerWidth <= 768)
      setWinH(window.innerHeight)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const loadRacks = () => {
    fetch('/api/racks')
      .then((r) => r.json())
      .then((list: RackItem[]) => {
        const arr = Array.isArray(list) ? list : []
        setRacks(arr)
        if (arr.length > 0 && (selectedRackId == null || !arr.some((r) => r.id === selectedRackId))) {
          setSelectedRackId(arr[0].id)
        } else if (arr.length === 0) {
          setSelectedRackId(null)
        }
      })
      .catch(() => {})
  }

  const loadUnits = (rackId: number) => {
    fetch(`/api/racks/${rackId}/units`)
      .then((r) => r.json())
      .then((list) => setUnits(Array.isArray(list) ? list : []))
      .catch(() => {})
  }

  useEffect(() => {
    loadRacks()
    fetch('/api/manufacturers').then((r) => r.json()).then((d) => setManufacturers(Array.isArray(d) ? d : [])).catch(() => {})
    fetch('/api/devices').then((r) => r.json()).then((d) => setDevices(Array.isArray(d) ? d : [])).catch(() => {})
    fetch('/api/device-models').then((r) => r.json()).then((d) => setModels(Array.isArray(d) ? d : [])).catch(() => {})
  }, [])

  useEffect(() => {
    if (selectedRackId != null) loadUnits(selectedRackId)
    else setUnits([])
  }, [selectedRackId])

  const selectedRack = racks.find((r) => r.id === selectedRackId) || null

  const createRack = () => {
    if (!rkName.trim()) return
    fetch('/api/racks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        map_id: activeMapId,
        name: rkName.trim(),
        u_height: Math.max(1, Math.min(80, rkU)),
        width_inches: rkWidth,
        numbering_dir: rkDir,
        manufacturer_id: rkMfgId ? Number(rkMfgId) : null,
        model_name: rkModel.trim(),
        location: rkLoc.trim()
      })
    })
      .then((r) => r.json())
      .then((created) => {
        setShowForm(false)
        setRkName('')
        setRkModel('')
        setRkLoc('')
        loadRacks()
        if (created?.id) setSelectedRackId(created.id)
      })
  }

  const removeRack = (rk: RackItem) => {
    if (!window.confirm(`Excluir o rack "${rk.name}" e todas as suas alocações?`)) return
    fetch(`/api/racks/${rk.id}`, { method: 'DELETE' }).then(() => loadRacks())
  }

  const addUnit = () => {
    if (!selectedRack || !slotModal) return
    if (!slotDevId && !slotCustomLabel.trim()) {
      setSlotErr('Selecione um dispositivo ou informe um rótulo.')
      return
    }
    setSlotErr(null)
    fetch(`/api/racks/${selectedRack.id}/units`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        face: slotModal.face,
        u_start: slotModal.uStart,
        u_height: slotUHeight > 0 ? slotUHeight : 0,
        device_id: slotDevId ? Number(slotDevId) : null,
        custom_label: slotCustomLabel.trim(),
        color: slotColor
      })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Erro ao alocar no rack')
        setSlotModal(null)
        loadUnits(selectedRack.id)
        loadRacks()
      })
      .catch((e) => setSlotErr(e instanceof Error ? e.message : 'Erro ao alocar'))
  }

  const moveUnitTo = (unit: RackUnitItem, face: 'front' | 'rear', uStart: number) => {
    if (!selectedRack || !canWrite) return
    if (unit.face === face && unit.u_start === uStart) return
    fetch(`/api/rack-units/${unit.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ face, u_start: uStart })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Erro ao mover equipamento')
        loadUnits(selectedRack.id)
        loadRacks()
      })
      .catch((e) => window.alert(e instanceof Error ? e.message : 'Erro ao mover equipamento'))
  }

  const renderFace = (face: 'front' | 'rear', title: string) => {
    if (!selectedRack) return null
    const faceUnits = units.filter((u) => u.face === face)
    const availH = Math.max(360, winH - (isMobile ? 210 : 155))
    const rowH = Math.max(13, Math.min(26, Math.floor(availH / Math.max(1, selectedRack.u_height))))
    const compact = rowH < 20
    const rackW = isMobile
      ? Math.min(selectedRack.width_inches === 10 ? 220 : 300, window.innerWidth - 76)
      : selectedRack.width_inches === 10 ? 235 : 390
    const uList: number[] = []
    if (selectedRack.numbering_dir === 'desc') {
      for (let u = 1; u <= selectedRack.u_height; u++) uList.push(u)
    } else {
      for (let u = selectedRack.u_height; u >= 1; u--) uList.push(u)
    }

    const findUnitAt = (uNum: number) =>
      faceUnits.find((ru) => uNum >= ru.u_start && uNum <= ru.u_start + ru.u_height - 1)

    const isTopOfUnit = (ru: RackUnitItem, uNum: number) =>
      selectedRack.numbering_dir === 'desc' ? uNum === ru.u_start : uNum === ru.u_start + ru.u_height - 1

    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div style={{ fontWeight: 700, fontSize: 12.5, color: face === 'front' ? '#38bdf8' : '#c084fc', marginBottom: 8 }}>
          {title} ({selectedRack.width_inches}")
        </div>
        <div
          style={{
            width: rackW + 56,
            border: '4px solid #334155',
            borderRadius: 6,
            background: '#020617',
            padding: 4,
            boxShadow: '0 14px 36px rgba(0,0,0,0.45)'
          }}
        >
          {uList.map((uNum) => {
            const occ = findUnitAt(uNum)
            if (occ && !isTopOfUnit(occ, uNum)) {
              return null
            }
            if (occ) {
              const spanH = occ.u_height * rowH
              const dotColor = occ.device_id
                ? occ.device_status === 'up'
                  ? '#22c55e'
                  : occ.device_status === 'down'
                    ? '#ef4444'
                    : '#94a3b8'
                : '#eab308'
              return (
                <div key={uNum} style={{ display: 'flex', alignItems: 'stretch', height: spanH, borderBottom: '1px solid #1e293b' }}>
                  <div style={{ width: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#64748b', fontFamily: 'JetBrains Mono, monospace', borderRight: '1px solid #1e293b' }}>
                    {uNum}
                  </div>
                  <div
                    draggable={canWrite}
                    onDragStart={(e) => {
                      if (!canWrite) return
                      setDragUnit(occ)
                      e.dataTransfer.effectAllowed = 'move'
                      e.dataTransfer.setData('text/plain', String(occ.id))
                    }}
                    onDragEnd={() => {
                      setDragUnit(null)
                      setDragOverTarget(null)
                    }}
                    onClick={() => { if (occ.device_id) onSelectDevice(occ.device_id) }}
                    title={canWrite ? 'Arraste para mover de U ou clique para abrir propriedades' : undefined}
                    style={{
                      flex: 1,
                      background: occ.color || '#1e3a8a',
                      border: '1px solid rgba(255,255,255,0.18)',
                      borderRadius: 4,
                      margin: 1,
                      padding: '0 8px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      cursor: canWrite ? 'grab' : occ.device_id ? 'pointer' : 'default',
                      opacity: dragUnit?.id === occ.id ? 0.5 : 1,
                      overflow: 'hidden'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: dotColor, flexShrink: 0 }} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: compact ? 9.5 : 11.5, fontWeight: 700, color: '#f8fafc', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.1 }}>
                          {occ.device_id ? occ.device_name : occ.custom_label}
                        </div>
                        {(!compact || occ.u_height > 1) && (
                          <div style={{ fontSize: 9.5, color: '#cbd5e1', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.1 }}>
                            {occ.device_id ? `${occ.device_ip} · ${occ.model_name || 'Genérico'} (${occ.u_height}U)` : `${occ.u_height}U`}
                          </div>
                        )}
                      </div>
                    </div>
                    {canWrite && (
                      <button
                        type="button"
                        title="Remover do rack"
                        onClick={(e) => {
                          e.stopPropagation()
                          const label = occ.device_id ? occ.device_name : occ.custom_label
                          if (!window.confirm(`Remover "${label}" (${occ.u_start}U) do rack?`)) return
                          fetch(`/api/rack-units/${occ.id}`, { method: 'DELETE' }).then(() => {
                            loadUnits(selectedRack.id)
                            loadRacks()
                          })
                        }}
                        style={{ background: 'rgba(0,0,0,0.35)', border: 'none', color: '#fca5a5', borderRadius: 4, padding: '2px 5px', cursor: 'pointer', fontSize: 11 }}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  <div style={{ width: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#64748b', fontFamily: 'JetBrains Mono, monospace', borderLeft: '1px solid #1e293b' }}>
                    {uNum}
                  </div>
                </div>
              )
            }

            return (
              <div key={uNum} style={{ display: 'flex', alignItems: 'center', height: rowH, borderBottom: '1px solid #0f172a' }}>
                <div style={{ width: 28, textAlign: 'center', fontSize: 10, color: '#64748b', fontFamily: 'JetBrains Mono, monospace' }}>
                  {uNum}
                </div>
                <div
                  onDragOver={(e) => {
                    if (!canWrite || !dragUnit) return
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'move'
                    if (dragOverTarget?.face !== face || dragOverTarget?.uStart !== uNum) {
                      setDragOverTarget({ face, uStart: uNum })
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverTarget?.face === face && dragOverTarget?.uStart === uNum) {
                      setDragOverTarget(null)
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (dragUnit) moveUnitTo(dragUnit, face, uNum)
                    setDragUnit(null)
                    setDragOverTarget(null)
                  }}
                  onClick={() => {
                    if (!canWrite) return
                    setSlotErr(null)
                    setSlotDevId('')
                    setSlotCustomLabel('')
                    setSlotUHeight(0)
                    setSlotModal({ face, uStart: uNum })
                  }}
                  style={{
                    flex: 1,
                    height: rowH - 4,
                    margin: '0 2px',
                    borderRadius: 3,
                    background: dragOverTarget?.face === face && dragOverTarget?.uStart === uNum ? 'rgba(56, 189, 248, 0.22)' : 'transparent',
                    border: dragOverTarget?.face === face && dragOverTarget?.uStart === uNum ? '1px solid #38bdf8' : '1px dashed rgba(51, 65, 85, 0.55)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 10,
                    color: '#475569',
                    cursor: canWrite ? 'pointer' : 'default'
                  }}
                  title={canWrite ? `Clique para adicionar equipamento em ${uNum}U (${face === 'front' ? 'Frente' : 'Verso'})` : undefined}
                >
                  {canWrite ? `+ ${uNum}U` : `${uNum}U`}
                </div>
                <div style={{ width: 28, textAlign: 'center', fontSize: 10, color: '#64748b', fontFamily: 'JetBrains Mono, monospace' }}>
                  {uNum}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: isMobile ? 'column' : 'row', background: 'var(--noc-bg, #070914)', color: 'var(--noc-text, #e2e8f0)', paddingTop: 42, boxSizing: 'border-box' }}>
      {isMobile && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)', background: 'var(--noc-panel, #0b1220)' }}>
          <button
            type="button"
            onClick={() => setMobileShowSidebar((v) => !v)}
            style={{ background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '4px 10px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
          >
            {mobileShowSidebar ? '✕ Fechar Lista de Racks' : `🗄️ Racks (${racks.length})`}
          </button>
          {selectedRack && <span style={{ fontSize: 11.5, fontWeight: 700, color: '#38bdf8' }}>{selectedRack.name} ({selectedRack.u_height}U)</span>}
        </div>
      )}
      <div style={{ width: isMobile ? '100%' : 270, maxHeight: isMobile ? '55vh' : undefined, display: isMobile && !mobileShowSidebar ? 'none' : 'flex', borderRight: isMobile ? 'none' : '1px solid var(--noc-border, #1e293b)', borderBottom: isMobile ? '1px solid var(--noc-border, #1e293b)' : 'none', background: 'var(--noc-panel, #0b1220)', padding: 12, flexDirection: 'column', gap: 8, overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: 13.5, color: '#38bdf8' }}>🗄️ Camada de Racks</strong>
          <button
            type="button"
            onClick={onOpenCatalog}
            style={{ background: '#1e293b', color: '#c4b5fd', border: '1px solid #334155', borderRadius: 5, padding: '3px 7px', fontSize: 10.5, cursor: 'pointer' }}
            title="Gerenciar Fabricantes, Modelos e Módulos"
          >
            🏭 Catálogo
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
          <button
            type="button"
            onClick={() => setRackScope('map')}
            style={{
              background: rackScope === 'map' ? 'rgba(56,189,248,0.18)' : 'var(--noc-input, #0f172a)',
              color: rackScope === 'map' ? '#38bdf8' : '#94a3b8',
              border: `1px solid ${rackScope === 'map' ? '#38bdf8' : '#334155'}`,
              borderRadius: 5,
              padding: '4px 6px',
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            Neste Mapa
          </button>
          <button
            type="button"
            onClick={() => setRackScope('all')}
            style={{
              background: rackScope === 'all' ? 'rgba(56,189,248,0.18)' : 'var(--noc-input, #0f172a)',
              color: rackScope === 'all' ? '#38bdf8' : '#94a3b8',
              border: `1px solid ${rackScope === 'all' ? '#38bdf8' : '#334155'}`,
              borderRadius: 5,
              padding: '4px 6px',
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            Todos ({racks.length})
          </button>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            style={{ width: '100%', background: '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
          >
            {showForm ? 'Cancelar' : '+ Novo Rack'}
          </button>
        )}

        {showForm && (
          <div style={{ padding: 10, borderRadius: 8, background: 'var(--noc-input, #0f172a)', border: '1px solid var(--noc-border, #334155)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <input style={inp} placeholder="Nome (ex: Rack Core 01)" value={rkName} onChange={(e) => setRkName(e.target.value)} />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <input type="number" min={1} max={80} style={inp} value={rkU} onChange={(e) => setRkU(Number(e.target.value) || 42)} title="Quantidade de Us" placeholder="Us (ex: 42)" />
              <select style={inp} value={rkWidth} onChange={(e) => setRkWidth(Number(e.target.value) === 10 ? 10 : 19)}>
                <option value={19}>19 polegadas</option>
                <option value={10}>10 polegadas</option>
              </select>
            </div>
            <select style={inp} value={rkDir} onChange={(e) => setRkDir(e.target.value === 'desc' ? 'desc' : 'asc')}>
              <option value="asc">Numeração ↑ (1U embaixo)</option>
              <option value="desc">Numeração ↓ (1U em cima)</option>
            </select>
            <select style={inp} value={rkMfgId} onChange={(e) => setRkMfgId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Fabricante (opcional)</option>
              {manufacturers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
            <input style={inp} placeholder="Modelo do rack (opcional)" value={rkModel} onChange={(e) => setRkModel(e.target.value)} />
            <input style={inp} placeholder="Localização / Sala (opcional)" value={rkLoc} onChange={(e) => setRkLoc(e.target.value)} />
            <button type="button" onClick={createRack} style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 6, padding: '6px', fontWeight: 600, cursor: 'pointer' }}>
              Criar Rack
            </button>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
          {racks
            .filter((rk) => rackScope === 'all' || activeMapId == null || rk.map_id == null || rk.map_id === activeMapId)
            .map((rk) => {
            const sel = rk.id === selectedRackId
            return (
              <div
                key={rk.id}
                onClick={() => { setSelectedRackId(rk.id); if (isMobile) setMobileShowSidebar(false) }}
                style={{
                  padding: '8px 10px',
                  borderRadius: 7,
                  cursor: 'pointer',
                  background: sel ? 'rgba(56, 189, 248, 0.14)' : 'var(--noc-input, #0f172a)',
                  border: `1px solid ${sel ? '#38bdf8' : 'var(--noc-border, #1e293b)'}`
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 12 }}>{rk.name}</strong>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); removeRack(rk) }}
                      style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 11 }}
                    >
                      🗑
                    </button>
                  )}
                </div>
                <div style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 2 }}>
                  {rk.u_height}U · {rk.width_inches}" · {rk.numbering_dir === 'asc' ? '1U↓' : '1U↑'} · Ocupado: {rk.used_units}U
                </div>
                {(rk.manufacturer_name || rk.model_name || rk.location) && (
                  <div style={{ fontSize: 10, color: '#64748b', marginTop: 1 }}>
                    {[rk.manufacturer_name, rk.model_name, rk.location].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>
            )
          })}
          {racks.length === 0 && (
            <div style={{ padding: 14, textAlign: 'center', fontSize: 11.5, color: '#64748b' }}>
              Nenhum rack cadastrado.
            </div>
          )}
        </div>
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: isMobile ? 10 : 14 }}>
        {selectedRack ? (
          <div>
            <div style={{ marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 16, color: 'var(--noc-text, #e2e8f0)' }}>{selectedRack.name}</h2>
                <div style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 2 }}>
                  {selectedRack.u_height}U · Padrão {selectedRack.width_inches} polegadas · Numeração {selectedRack.numbering_dir === 'asc' ? 'de baixo para cima (1U na base)' : 'de cima para baixo (1U no topo)'}
                  {selectedRack.location ? ` · 📍 ${selectedRack.location}` : ''}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap', alignItems: 'flex-start' }}>
              {renderFace('front', 'Frente (Front)')}
              {renderFace('rear', 'Verso (Rear)')}
            </div>
          </div>
        ) : (
          <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: 13 }}>
            Crie ou selecione um rack à esquerda para documentar Frente e Verso.
          </div>
        )}
      </div>

      {slotModal && selectedRack && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 140 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setSlotModal(null) }}
        >
          <div
            style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 10, padding: 16, width: 400, maxWidth: '94vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <strong style={{ fontSize: 14, color: '#38bdf8' }}>
              Alocar em {selectedRack.name} — {slotModal.uStart}U ({slotModal.face === 'front' ? 'Frente' : 'Verso'})
            </strong>
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label style={{ fontSize: 11, color: '#94a3b8' }}>Dispositivo do Inventário</label>
              <SearchSelect
                value={slotDevId}
                placeholder="Pesquisar dispositivo por nome ou IP..."
                options={[
                  { value: '', label: '-- Item avulso (sem device) --' },
                  ...devices.map((d) => ({ value: d.id, label: `${d.name} (${d.primary_ip})${d.u_height && d.u_height > 1 ? ` · ${d.u_height}U` : ''}` }))
                ]}
                onChange={(val) => {
                  const did = val ? Number(val) : ''
                  setSlotDevId(did)
                  if (did) {
                    const d = devices.find((x) => x.id === did)
                    const m = d?.model_id ? models.find((x) => x.id === d.model_id) : null
                    setSlotUHeight(m?.u_height || d?.u_height || 1)
                  }
                }}
              />

              {!slotDevId && (
                <>
                  <label style={{ fontSize: 11, color: '#94a3b8' }}>Rótulo do Item (ex: Patch Panel 24p, Régua AC)</label>
                  <input style={inp} value={slotCustomLabel} onChange={(e) => setSlotCustomLabel(e.target.value)} placeholder="Patch Panel..." />
                </>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, color: '#94a3b8', display: 'block', marginBottom: 3 }}>Altura (Us)</label>
                  <input type="number" min={1} max={selectedRack.u_height} style={inp} value={slotUHeight || 1} onChange={(e) => setSlotUHeight(Number(e.target.value) || 1)} />
                </div>
                <div>
                  <label style={{ fontSize: 11, color: '#94a3b8', display: 'block', marginBottom: 3 }}>Cor</label>
                  <input type="color" value={slotColor} onChange={(e) => setSlotColor(e.target.value)} style={{ width: '100%', height: 32, border: 'none', background: 'transparent', cursor: 'pointer' }} />
                </div>
              </div>
              {slotErr && <div style={{ color: '#f87171', fontSize: 11.5 }}>{slotErr}</div>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button type="button" onClick={() => setSlotModal(null)} style={{ background: 'transparent', color: '#94a3b8', border: '1px solid #334155', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>
                  Cancelar
                </button>
                <button type="button" onClick={addUnit} style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontWeight: 600, cursor: 'pointer' }}>
                  Alocar no Rack
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
