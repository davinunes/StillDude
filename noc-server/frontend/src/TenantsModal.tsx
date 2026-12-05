import { useEffect, useState } from 'react'
import { TenantItem } from './Sidebar'

interface MapRef {
  id: number
  name: string
  tenant_id?: number | null
}

interface Props {
  tenants: TenantItem[]
  maps: MapRef[]
  onChanged: () => void
  onClose: () => void
}

export function TenantsModal({ tenants, maps, onChanged, onClose }: Props) {
  const [selectedId, setSelectedId] = useState<number | null>(tenants[0]?.id ?? null)
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState('#a855f7')
  const [mapFilter, setMapFilter] = useState('')
  const [checkedMaps, setCheckedMaps] = useState<Set<number>>(new Set())
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    if (selectedId == null && tenants[0]) {
      setSelectedId(tenants[0].id)
    }
  }, [tenants])

  useEffect(() => {
    const s = new Set<number>()
    for (const m of maps) {
      if (m.tenant_id === selectedId) s.add(m.id)
    }
    setCheckedMaps(s)
  }, [selectedId, maps])

  const createTenant = () => {
    if (!newName.trim()) return
    fetch('/api/tenants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newName.trim(), color: newColor })
    })
      .then((r) => r.json())
      .then((created) => {
        setNewName('')
        if (created?.id) setSelectedId(created.id)
        setMsg('Tenant criado!')
        onChanged()
      })
      .catch(() => setMsg('Erro ao criar tenant'))
  }

  const deleteTenant = (id: number) => {
    if (!window.confirm('Remover este Tenant? Os mapas voltarão para Geral.')) return
    fetch(`/api/tenants/${id}`, { method: 'DELETE' }).then(() => {
      if (selectedId === id) setSelectedId(null)
      onChanged()
    })
  }

  const toggleMap = (mapId: number) => {
    const next = new Set(checkedMaps)
    if (next.has(mapId)) next.delete(mapId)
    else next.add(mapId)
    setCheckedMaps(next)
  }

  const saveMaps = () => {
    if (selectedId == null) return
    fetch(`/api/tenants/${selectedId}/maps`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ map_ids: Array.from(checkedMaps) })
    })
      .then((r) => {
        if (!r.ok) throw new Error()
        setMsg('Mapas associados com sucesso!')
        onChanged()
      })
      .catch(() => setMsg('Erro ao associar mapas'))
  }

  const filteredMaps = mapFilter.trim()
    ? maps.filter((m) => m.name.toLowerCase().includes(mapFilter.trim().toLowerCase()))
    : maps

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 85 }}
      onClick={onClose}
    >
      <div
        style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 12, padding: 18, width: 660, maxWidth: '95vw', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <strong style={{ fontSize: 15, color: '#c084fc' }}>🏢 Gerenciar Tenants & Mapas</strong>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '230px 1fr', gap: 14 }}>
          <div style={{ borderRight: '1px solid var(--noc-border, #1e293b)', paddingRight: 10 }}>
            <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Novo Tenant..."
                style={{ flex: 1, background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 8px', fontSize: 12 }}
              />
              <input type="color" value={newColor} onChange={(e) => setNewColor(e.target.value)} style={{ width: 30, height: 28, border: 'none', background: 'none', cursor: 'pointer' }} />
              <button onClick={createTenant} style={{ background: '#7e22ce', color: '#fff', border: 'none', borderRadius: 6, padding: '0 10px', fontWeight: 600, cursor: 'pointer' }}>+</button>
            </div>

            <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {tenants.map((ten) => (
                <div
                  key={ten.id}
                  onClick={() => { setSelectedId(ten.id); setMsg(null) }}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '6px 8px',
                    borderRadius: 6,
                    cursor: 'pointer',
                    background: selectedId === ten.id ? 'rgba(168, 85, 247, 0.16)' : 'transparent',
                    border: selectedId === ten.id ? '1px solid #a855f7' : '1px solid transparent'
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <span style={{ width: 9, height: 9, borderRadius: '50%', background: ten.color || '#a855f7', flexShrink: 0 }} />
                    {ten.name}
                  </span>
                  <button
                    onClick={(e) => { e.stopPropagation(); deleteTenant(ten.id) }}
                    style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 11 }}
                  >
                    ✕
                  </button>
                </div>
              ))}
              {tenants.length === 0 && (
                <div style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)', padding: 6 }}>Crie seu primeiro Tenant acima.</div>
              )}
            </div>
          </div>

          <div>
            {selectedId != null ? (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: 12, color: '#38bdf8' }}>
                    Mapas vinculados ({checkedMaps.size}/{maps.length})
                  </strong>
                  <input
                    value={mapFilter}
                    onChange={(e) => setMapFilter(e.target.value)}
                    placeholder="Filtrar mapas..."
                    style={{ width: 170, background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 5, padding: '4px 7px', fontSize: 11 }}
                  />
                </div>
                <div style={{ maxHeight: 245, overflowY: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, padding: 6, marginBottom: 10 }}>
                  {filteredMaps.map((m) => (
                    <label
                      key={m.id}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 6px', cursor: 'pointer', borderRadius: 5 }}
                    >
                      <input type="checkbox" checked={checkedMaps.has(m.id)} onChange={() => toggleMap(m.id)} />
                      <span>{m.name}</span>
                    </label>
                  ))}
                </div>
                {msg && <div style={{ fontSize: 11, color: msg.includes('Erro') ? '#f87171' : '#34d399', marginBottom: 8 }}>{msg}</div>}
                <button
                  onClick={saveMaps}
                  style={{ width: '100%', background: '#7e22ce', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 12px', fontWeight: 600, cursor: 'pointer' }}
                >
                  Salvar Associação de Mapas
                </button>
              </>
            ) : (
              <div style={{ padding: 20, color: 'var(--noc-muted, #94a3b8)' }}>Selecione ou crie um Tenant ao lado para associar mapas.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
