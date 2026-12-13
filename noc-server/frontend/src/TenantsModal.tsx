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

const inputStyle: React.CSSProperties = {
  background: 'var(--noc-input, #0f172a)',
  color: 'var(--noc-text, #e2e8f0)',
  border: '1px solid var(--noc-border, #334155)',
  borderRadius: 6,
  padding: '5px 8px',
  fontSize: 12,
  boxSizing: 'border-box'
}

export function TenantsModal({ tenants, maps, onChanged, onClose }: Props) {
  const [selectedId, setSelectedId] = useState<number | null>(tenants[0]?.id ?? null)
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState('#a855f7')
  const [newParentId, setNewParentId] = useState<number | ''>('')

  const [editName, setEditName] = useState('')
  const [editDesc, setEditDesc] = useState('')
  const [editColor, setEditColor] = useState('#38bdf8')
  const [editParentId, setEditParentId] = useState<number | ''>('')

  const [mapFilter, setMapFilter] = useState('')
  const [checkedMaps, setCheckedMaps] = useState<Set<number>>(new Set())
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    if (selectedId == null && tenants[0]) {
      setSelectedId(tenants[0].id)
    }
  }, [tenants, selectedId])

  useEffect(() => {
    const s = new Set<number>()
    for (const m of maps) {
      if (m.tenant_id === selectedId) s.add(m.id)
    }
    setCheckedMaps(s)
    const cur = tenants.find((t) => t.id === selectedId)
    if (cur) {
      setEditName(cur.name)
      setEditDesc(cur.description || '')
      setEditColor(cur.color || '#38bdf8')
      setEditParentId(cur.parent_id ?? '')
    }
  }, [selectedId, maps, tenants])

  const createTenant = () => {
    if (!newName.trim()) return
    fetch('/api/tenants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newName.trim(),
        color: newColor,
        parent_id: newParentId ? Number(newParentId) : null
      })
    })
      .then((r) => r.json())
      .then((created) => {
        setNewName('')
        setNewParentId('')
        if (created?.id) setSelectedId(created.id)
        setMsg('Tenant criado!')
        onChanged()
      })
      .catch(() => setMsg('Erro ao criar tenant'))
  }

  const updateTenant = () => {
    if (selectedId == null || !editName.trim()) return
    fetch(`/api/tenants/${selectedId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: editName.trim(),
        description: editDesc,
        color: editColor,
        parent_id: editParentId ? Number(editParentId) : null
      })
    })
      .then(async (r) => {
        if (!r.ok) {
          const d = await r.json().catch(() => ({}))
          throw new Error(d.error || 'Erro ao atualizar tenant')
        }
        setMsg('Tenant atualizado!')
        onChanged()
      })
      .catch((e: Error) => setMsg(`Erro: ${e.message}`))
  }

  const deleteTenant = (id: number) => {
    if (!window.confirm('Remover este Tenant? Os mapas e sub-tenants voltarão para o nível raiz/Geral.')) return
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

  const orderedTree: { item: TenantItem; depth: number }[] = []
  const visited = new Set<number>()
  const walkTenants = (parentId: number | null, depth: number) => {
    const children = tenants.filter((t) => (parentId == null ? !t.parent_id || !tenants.some((p) => p.id === t.parent_id) : t.parent_id === parentId))
    for (const c of children) {
      if (visited.has(c.id)) continue
      visited.add(c.id)
      orderedTree.push({ item: c, depth })
      walkTenants(c.id, depth + 1)
    }
  }
  walkTenants(null, 0)

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 85 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        style={{ background: 'var(--noc-panel, #0b1220)', border: '1px solid var(--noc-border, #334155)', borderRadius: 12, padding: 18, width: 720, maxWidth: '95vw', maxHeight: '90vh', overflowY: 'auto', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <strong style={{ fontSize: 15, color: '#c084fc' }}>🏢 Gerenciar Tenants & Mapas</strong>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '250px 1fr', gap: 14 }}>
          <div style={{ borderRight: '1px solid var(--noc-border, #1e293b)', paddingRight: 10 }}>
            <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Novo Tenant..."
                style={{ ...inputStyle, flex: 1 }}
              />
              <input type="color" value={newColor} onChange={(e) => setNewColor(e.target.value)} title="Cor do Tenant" style={{ width: 30, height: 28, border: 'none', background: 'none', cursor: 'pointer' }} />
              <button onClick={createTenant} style={{ background: '#7e22ce', color: '#fff', border: 'none', borderRadius: 6, padding: '0 10px', fontWeight: 600, cursor: 'pointer' }}>+</button>
            </div>
            <select
              value={newParentId}
              onChange={(e) => setNewParentId(e.target.value ? Number(e.target.value) : '')}
              style={{ ...inputStyle, width: '100%', marginBottom: 8, fontSize: 11 }}
              title="Tenant Pai (Opcional)"
            >
              <option value="">Sem Tenant Pai (Raiz)</option>
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>Dentro de: {t.name}</option>
              ))}
            </select>

            <div style={{ maxHeight: 330, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
              {orderedTree.map(({ item: ten, depth }) => (
                <div
                  key={ten.id}
                  onClick={() => { setSelectedId(ten.id); setMsg(null) }}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '6px 8px',
                    paddingLeft: 8 + depth * 14,
                    borderRadius: 6,
                    cursor: 'pointer',
                    background: selectedId === ten.id ? 'rgba(168, 85, 247, 0.16)' : 'transparent',
                    border: selectedId === ten.id ? '1px solid #a855f7' : '1px solid transparent'
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {depth > 0 && <span style={{ color: '#64748b', fontSize: 10 }}>└</span>}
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
                <div style={{ padding: 10, borderRadius: 8, border: '1px solid var(--noc-border, #1e293b)', background: 'rgba(15, 23, 42, 0.45)', marginBottom: 12 }}>
                  <strong style={{ display: 'block', fontSize: 12, color: '#c084fc', marginBottom: 6 }}>Editar Tenant</strong>
                  <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Nome do Tenant"
                      style={{ ...inputStyle, flex: 1 }}
                    />
                    <input
                      type="color"
                      value={editColor}
                      onChange={(e) => setEditColor(e.target.value)}
                      title="Cor do Tenant"
                      style={{ width: 34, height: 28, border: 'none', background: 'none', cursor: 'pointer' }}
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 8 }}>
                    <input
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder="Descrição (opcional)"
                      style={inputStyle}
                    />
                    <select
                      value={editParentId}
                      onChange={(e) => setEditParentId(e.target.value ? Number(e.target.value) : '')}
                      style={inputStyle}
                    >
                      <option value="">Raiz (Sem Tenant Pai)</option>
                      {tenants
                        .filter((t) => t.id !== selectedId)
                        .map((t) => (
                          <option key={t.id} value={t.id}>Dentro de: {t.name}</option>
                        ))}
                    </select>
                  </div>
                  <button
                    onClick={updateTenant}
                    style={{ width: '100%', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 10px', fontWeight: 600, fontSize: 11.5, cursor: 'pointer' }}
                  >
                    Salvar Alterações do Tenant
                  </button>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong style={{ fontSize: 12, color: '#38bdf8' }}>
                    Mapas vinculados ({checkedMaps.size}/{maps.length})
                  </strong>
                  <input
                    value={mapFilter}
                    onChange={(e) => setMapFilter(e.target.value)}
                    placeholder="Filtrar mapas..."
                    style={{ ...inputStyle, width: 170, padding: '4px 7px', fontSize: 11 }}
                  />
                </div>
                <div style={{ maxHeight: 190, overflowY: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, padding: 6, marginBottom: 10 }}>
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
              <div style={{ padding: 20, color: 'var(--noc-muted, #94a3b8)' }}>Selecione ou crie um Tenant ao lado para editar e associar mapas.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
