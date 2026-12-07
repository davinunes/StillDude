import { useState } from 'react'

export interface TenantItem {
  id: number
  name: string
  description: string
  color: string
  parent_id?: number | null
}

interface MapRef {
  id: number
  name: string
  tenant_id?: number | null
  latitude?: number | null
  longitude?: number | null
  device_count?: number
  down_count?: number
  alert_mode?: 'inherit' | 'custom' | 'disabled'
}

interface Props {
  collapsed: boolean
  onToggleCollapse: () => void
  isMobile?: boolean
  mobileOpen?: boolean
  onCloseMobile?: () => void
  maps: MapRef[]
  tenants: TenantItem[]
  activeMapId: number | null
  onSelectMap: (id: number) => void
  onCreateMap: () => void
  onRenameMap: (map: MapRef) => void
  onDeleteMap: (map: MapRef) => void
  onOpenTenants: () => void
  onAssignMapTenant: (mapId: number, tenantId: number | null) => void
  onEditMapCoords: (map: MapRef) => void
  onEditMapAlerts: (map: MapRef) => void
  onOpenAlerts: () => void
  onOpenDevices: () => void
  onOpenOutages: () => void
  onOpenDeviceTypes: () => void
  onOpenTools: () => void
  onOpenProbes: () => void
  onOpenSettings: () => void
  onHoverMap?: (info: { mapId: number; title: string; x: number; y: number } | null) => void
  stats?: { nodes: number; links: number; lags: number; down: number }
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  isMobile,
  mobileOpen,
  onCloseMobile,
  maps,
  tenants,
  activeMapId,
  onSelectMap,
  onCreateMap,
  onRenameMap,
  onDeleteMap,
  onOpenTenants,
  onAssignMapTenant,
  onEditMapCoords,
  onEditMapAlerts,
  onOpenAlerts,
  onOpenDevices,
  onOpenOutages,
  onOpenDeviceTypes,
  onOpenTools,
  onOpenProbes,
  onOpenSettings,
  onHoverMap,
  stats
}: Props) {
  const [filter, setFilter] = useState('')
  const [collapsedTenants, setCollapsedTenants] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem('noc_collapsed_tenants') || '{}') || {}
    } catch {
      return {}
    }
  })

  const toggleTenantGroup = (key: string) => {
    setCollapsedTenants((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      try {
        localStorage.setItem('noc_collapsed_tenants', JSON.stringify(next))
      } catch {
        // ignore storage errors
      }
      return next
    })
  }

  const filteredMaps = filter.trim()
    ? maps.filter((m) => m.name.toLowerCase().includes(filter.trim().toLowerCase()))
    : maps

  const activeMap = maps.find((m) => m.id === activeMapId)

  if (isMobile) {
    if (!mobileOpen) return null
  } else if (collapsed) {
    return (
      <aside
        style={{
          width: 42,
          background: 'var(--noc-panel, #0b1220)',
          borderRight: '1px solid var(--noc-border, #1e293b)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          paddingTop: 10,
          gap: 10,
          flexShrink: 0
        }}
      >
        <button
          onClick={onToggleCollapse}
          title="Expandir barra lateral"
          style={{
            background: 'var(--noc-input, #0f172a)',
            color: 'var(--noc-text, #e2e8f0)',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 6,
            width: 28,
            height: 28,
            cursor: 'pointer',
            fontSize: 12
          }}
        >
          ▶
        </button>
        <button
          onClick={onOpenDevices}
          title="Inventário de Dispositivos"
          style={{ background: 'none', border: 'none', color: '#93c5fd', cursor: 'pointer', fontSize: 16 }}
        >
          🖥
        </button>
        <button
          onClick={onOpenOutages}
          title="Histórico de Quedas (Outages)"
          style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 16 }}
        >
          📉
        </button>
        <button
          onClick={onOpenAlerts}
          title="Alertas e Canais"
          style={{ background: 'none', border: 'none', color: '#fbbf24', cursor: 'pointer', fontSize: 16 }}
        >
          🔔
        </button>
        <button
          onClick={onOpenDeviceTypes}
          title="Tipos de Dispositivos & Ícones"
          style={{ background: 'none', border: 'none', color: '#c084fc', cursor: 'pointer', fontSize: 16 }}
        >
          🧩
        </button>
        <button
          onClick={onOpenTools}
          title="Tools & Functions"
          style={{ background: 'none', border: 'none', color: '#34d399', cursor: 'pointer', fontSize: 16 }}
        >
          🛠
        </button>
        <button
          onClick={onOpenProbes}
          title="Serviços & Probes Personalizadas"
          style={{ background: 'none', border: 'none', color: '#a78bfa', cursor: 'pointer', fontSize: 16 }}
        >
          🧪
        </button>
        <button
          onClick={onOpenSettings}
          title="Configurações Globais"
          style={{ background: 'none', border: 'none', color: '#38bdf8', cursor: 'pointer', fontSize: 16 }}
        >
          ⚙
        </button>
      </aside>
    )
  }

  const renderMapRow = (m: MapRef) => {
    const active = m.id === activeMapId
    return (
      <div
        key={m.id}
        onClick={() => {
          onSelectMap(m.id)
          if (isMobile) onCloseMobile?.()
        }}
        onMouseEnter={(e) => !isMobile && onHoverMap?.({ mapId: m.id, title: m.name, x: e.clientX, y: e.clientY })}
        onMouseLeave={() => !isMobile && onHoverMap?.(null)}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 4,
          padding: '5px 8px',
          borderRadius: 6,
          fontSize: 12,
          cursor: 'pointer',
          marginBottom: 2,
          background: active ? 'rgba(56, 189, 248, 0.14)' : 'transparent',
          color: active ? '#38bdf8' : 'var(--noc-text, #e2e8f0)',
          fontWeight: active ? 600 : 400
        }}
        title={m.name}
      >
        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: (m.down_count || 0) > 0 ? '#fca5a5' : undefined }}>
          🗺 {m.name}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          {(m.down_count || 0) > 0 && (
            <span
              title={`${m.down_count} dispositivo(s) DOWN neste mapa`}
              style={{ background: '#ef4444', color: '#fff', borderRadius: 10, padding: '0 5px', fontSize: 9.5, fontWeight: 700, lineHeight: '15px' }}
            >
              {m.down_count}
            </span>
          )}
          {active && (
            <>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  onRenameMap(m)
                }}
                title="Renomear mapa"
                style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 11, padding: '0 2px', flexShrink: 0 }}
              >
                ✎
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  onDeleteMap(m)
                }}
                title="Excluir mapa"
                style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 11, padding: '0 2px', flexShrink: 0 }}
              >
                🗑
              </button>
            </>
          )}
        </span>
      </div>
    )
  }

  const generalMaps = filteredMaps.filter((m) => !m.tenant_id)

  const asideEl = (
    <aside
      onClick={(e) => e.stopPropagation()}
      style={{
        width: isMobile ? 270 : 242,
        maxWidth: isMobile ? '84vw' : undefined,
        height: isMobile ? '100%' : undefined,
        background: 'var(--noc-panel, #0b1220)',
        borderRight: '1px solid var(--noc-border, #1e293b)',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        overflow: 'hidden'
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 12px',
          borderBottom: '1px solid var(--noc-border, #1e293b)'
        }}
      >
        <strong style={{ fontSize: 12, color: '#38bdf8', letterSpacing: 0.3 }}>EXPLORADOR</strong>
        <button
          onClick={isMobile ? onCloseMobile : onToggleCollapse}
          title={isMobile ? 'Fechar menu' : 'Recolher barra lateral'}
          style={{
            background: 'var(--noc-input, #0f172a)',
            color: 'var(--noc-muted, #94a3b8)',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 5,
            padding: '2px 7px',
            cursor: 'pointer',
            fontSize: 11
          }}
        >
          {isMobile ? '✕' : '◀'}
        </button>
      </div>

      <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--noc-muted, #94a3b8)' }}>
            MAPAS ({maps.length})
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              onClick={onOpenTenants}
              style={{ background: 'none', border: 'none', color: '#c084fc', cursor: 'pointer', fontSize: 11, fontWeight: 600 }}
            >
              🏢 Tenants
            </button>
            <button
              onClick={onCreateMap}
              style={{ background: 'none', border: 'none', color: '#60a5fa', cursor: 'pointer', fontSize: 11, fontWeight: 600 }}
            >
              + Mapa
            </button>
          </div>
        </div>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filtrar mapas..."
          style={{
            width: '100%',
            background: 'var(--noc-input, #0f172a)',
            color: 'var(--noc-text, #e2e8f0)',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 5,
            padding: '4px 7px',
            fontSize: 11,
            boxSizing: 'border-box'
          }}
        />
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '6px 8px' }}>
        {(() => {
          const visited = new Set<number>()
          const countDownRec = (tid: number, seen = new Set<number>()): number => {
            if (seen.has(tid)) return 0
            seen.add(tid)
            const direct = filteredMaps.filter((m) => m.tenant_id === tid).reduce((acc, m) => acc + (m.down_count || 0), 0)
            const children = tenants.filter((t) => t.parent_id === tid)
            return direct + children.reduce((acc, ch) => acc + countDownRec(ch.id, seen), 0)
          }
          const countMapsRec = (tid: number, seen = new Set<number>()): number => {
            if (seen.has(tid)) return 0
            seen.add(tid)
            const direct = filteredMaps.filter((m) => m.tenant_id === tid).length
            const children = tenants.filter((t) => t.parent_id === tid)
            return direct + children.reduce((acc, ch) => acc + countMapsRec(ch.id, seen), 0)
          }
          const renderTenantNode = (ten: TenantItem, depth: number): React.ReactNode => {
            if (visited.has(ten.id)) return null
            visited.add(ten.id)
            const tMaps = filteredMaps.filter((m) => m.tenant_id === ten.id)
            const childTenants = tenants.filter((t) => t.parent_id === ten.id)
            const key = `t_${ten.id}`
            const isCollapsed = !filter.trim() && Boolean(collapsedTenants[key])
            const tDown = countDownRec(ten.id)
            const totalMaps = countMapsRec(ten.id)
            return (
              <div key={ten.id} style={{ marginBottom: 4, paddingLeft: depth > 0 ? 10 : 0 }}>
                <button
                  type="button"
                  onClick={() => toggleTenantGroup(key)}
                  style={{
                    width: '100%',
                    background: 'transparent',
                    border: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: ten.color || '#38bdf8',
                    padding: '4px 4px',
                    textTransform: 'uppercase',
                    cursor: 'pointer',
                    borderRadius: 5,
                    textAlign: 'left'
                  }}
                  title={isCollapsed ? 'Expandir tenant' : 'Recolher tenant'}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}>
                    <span style={{ fontSize: 9, opacity: 0.8 }}>{isCollapsed ? '▸' : '▾'}</span>
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: ten.color || '#38bdf8', flexShrink: 0 }} />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {ten.name} ({totalMaps})
                    </span>
                  </span>
                  {tDown > 0 && (
                    <span style={{ background: '#ef4444', color: '#fff', borderRadius: 10, padding: '0 5px', fontSize: 9, fontWeight: 700, lineHeight: '14px', flexShrink: 0 }}>
                      {tDown}
                    </span>
                  )}
                </button>
                {!isCollapsed && (
                  <>
                    {tMaps.map(renderMapRow)}
                    {childTenants.map((ch) => renderTenantNode(ch, depth + 1))}
                  </>
                )}
              </div>
            )
          }
          const roots = tenants.filter((t) => !t.parent_id || !tenants.some((p) => p.id === t.parent_id))
          return roots.map((r) => renderTenantNode(r, 0))
        })()}

        {tenants.length > 0 && generalMaps.length > 0 ? (() => {
          const isCollapsed = !filter.trim() && Boolean(collapsedTenants['general'])
          const gDown = generalMaps.reduce((acc, m) => acc + (m.down_count || 0), 0)
          return (
            <div style={{ marginBottom: 6 }}>
              <button
                type="button"
                onClick={() => toggleTenantGroup('general')}
                style={{
                  width: '100%',
                  background: 'transparent',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: 'var(--noc-muted, #94a3b8)',
                  padding: '4px 4px',
                  textTransform: 'uppercase',
                  cursor: 'pointer',
                  borderRadius: 5,
                  textAlign: 'left'
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 9, opacity: 0.8 }}>{isCollapsed ? '▸' : '▾'}</span>
                  <span>Geral ({generalMaps.length})</span>
                </span>
                {gDown > 0 && (
                  <span style={{ background: '#ef4444', color: '#fff', borderRadius: 10, padding: '0 5px', fontSize: 9, fontWeight: 700, lineHeight: '14px' }}>
                    {gDown}
                  </span>
                )}
              </button>
              {!isCollapsed && generalMaps.map(renderMapRow)}
            </div>
          )
        })() : generalMaps.map(renderMapRow)}
      </div>

      {activeMap && (
        <div style={{ padding: '6px 10px', borderTop: '1px solid var(--noc-border, #1e293b)', fontSize: 11 }}>
          {tenants.length > 0 && (
            <>
              <div style={{ color: 'var(--noc-muted, #94a3b8)', marginBottom: 3 }}>Tenant do mapa atual:</div>
              <select
                value={activeMap.tenant_id ?? ''}
                onChange={(e) => onAssignMapTenant(activeMap.id, e.target.value ? Number(e.target.value) : null)}
                style={{
                  width: '100%',
                  background: 'var(--noc-input, #0f172a)',
                  color: 'var(--noc-text, #e2e8f0)',
                  border: '1px solid var(--noc-border, #334155)',
                  borderRadius: 5,
                  padding: '3px 6px',
                  fontSize: 11,
                  marginBottom: 6
                }}
              >
                <option value="">Geral (Sem Tenant)</option>
                {tenants.map((ten) => (
                  <option key={ten.id} value={ten.id}>{ten.name}</option>
                ))}
              </select>
            </>
          )}
          <button
            onClick={() => onEditMapCoords(activeMap)}
            style={{
              width: '100%',
              textAlign: 'left',
              background: 'var(--noc-input, #0f172a)',
              color: activeMap.latitude != null ? '#38bdf8' : 'var(--noc-muted, #94a3b8)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 5,
              padding: '4px 6px',
              fontSize: 10.5,
              cursor: 'pointer'
            }}
          >
            📍 {activeMap.latitude != null && activeMap.longitude != null
              ? `${activeMap.latitude.toFixed(4)}, ${activeMap.longitude.toFixed(4)}`
              : 'Definir Lat/Lng do Mapa'}
          </button>
          <button
            onClick={() => onEditMapAlerts(activeMap)}
            style={{
              width: '100%',
              marginTop: 5,
              textAlign: 'left',
              background: 'var(--noc-input, #0f172a)',
              color: activeMap.alert_mode === 'disabled' ? '#fca5a5' : activeMap.alert_mode === 'custom' ? '#d8b4fe' : 'var(--noc-muted, #94a3b8)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 5,
              padding: '4px 6px',
              fontSize: 10.5,
              cursor: 'pointer'
            }}
          >
            🔔 Alertas: {activeMap.alert_mode === 'disabled' ? 'Desativado' : activeMap.alert_mode === 'custom' ? 'Personalizado' : 'Herdar Global'}
          </button>
        </div>
      )}

      {stats && (
        <div
          style={{
            padding: '8px 10px',
            borderTop: '1px solid var(--noc-border, #1e293b)',
            fontSize: 11,
            color: 'var(--noc-muted, #94a3b8)',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 4
          }}
        >
          <span>Nós: <strong style={{ color: 'var(--noc-text, #e2e8f0)' }}>{stats.nodes}</strong></span>
          <span>Links: <strong style={{ color: 'var(--noc-text, #e2e8f0)' }}>{stats.links}</strong></span>
          <span>LAGs: <strong style={{ color: '#c084fc' }}>{stats.lags}</strong></span>
          <span>Down: <strong style={{ color: stats.down > 0 ? '#ef4444' : '#22c55e' }}>{stats.down}</strong></span>
        </div>
      )}

      <div
        style={{
          padding: '8px 10px',
          borderTop: '1px solid var(--noc-border, #1e293b)',
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 6
        }}
      >
        <button
          onClick={() => {
            onOpenDevices()
            if (isMobile) onCloseMobile?.()
          }}
          title="Inventário de Dispositivos"
          style={{
            textAlign: 'left',
            background: 'var(--noc-input, #0f172a)',
            color: '#93c5fd',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 6,
            padding: '6px 8px',
            fontSize: 11.5,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis'
          }}
        >
          🖥 Devices
        </button>
        <button
          onClick={() => {
            onOpenOutages()
            if (isMobile) onCloseMobile?.()
          }}
          title="Histórico de Quedas (Outages)"
          style={{
            textAlign: 'left',
            background: 'var(--noc-input, #0f172a)',
            color: '#fca5a5',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 6,
            padding: '6px 8px',
            fontSize: 11.5,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis'
          }}
        >
          📉 Quedas
        </button>
        <button
          onClick={() => {
            onOpenAlerts()
            if (isMobile) onCloseMobile?.()
          }}
          title="Alertas e Canais"
          style={{
            textAlign: 'left',
            background: 'var(--noc-input, #0f172a)',
            color: '#fde68a',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 6,
            padding: '6px 8px',
            fontSize: 11.5,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis'
          }}
        >
          🔔 Alertas
        </button>
        <button
          onClick={() => {
            onOpenDeviceTypes()
            if (isMobile) onCloseMobile?.()
          }}
          title="Tipos de Dispositivos & Ícones"
          style={{
            textAlign: 'left',
            background: 'var(--noc-input, #0f172a)',
            color: '#d8b4fe',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 6,
            padding: '6px 8px',
            fontSize: 11.5,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis'
          }}
        >
          🧩 Tipos
        </button>
        <button
          onClick={() => {
            onOpenTools()
            if (isMobile) onCloseMobile?.()
          }}
          title="Tools & Templates"
          style={{
            textAlign: 'left',
            background: 'var(--noc-input, #0f172a)',
            color: '#86efac',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 6,
            padding: '6px 8px',
            fontSize: 11.5,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis'
          }}
        >
          🛠 Tools
        </button>
        <button
          onClick={() => {
            onOpenProbes()
            if (isMobile) onCloseMobile?.()
          }}
          title="Serviços & Probes Personalizadas (ICMP/TCP/HTTP/SNMP)"
          style={{
            textAlign: 'left',
            background: 'var(--noc-input, #0f172a)',
            color: '#c4b5fd',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 6,
            padding: '6px 8px',
            fontSize: 11.5,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis'
          }}
        >
          🧪 Serviços
        </button>
        <button
          onClick={() => {
            onOpenSettings()
            if (isMobile) onCloseMobile?.()
          }}
          title="Configurações Globais"
          style={{
            textAlign: 'left',
            background: 'var(--noc-input, #0f172a)',
            color: '#38bdf8',
            border: '1px solid var(--noc-border, #334155)',
            borderRadius: 6,
            padding: '6px 8px',
            fontSize: 11.5,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis'
          }}
        >
          ⚙ Config
        </button>
      </div>
    </aside>
  )

  if (isMobile) {
    return (
      <div
        onClick={onCloseMobile}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 140,
          background: 'rgba(2, 6, 23, 0.65)',
          display: 'flex'
        }}
      >
        {asideEl}
      </div>
    )
  }

  return asideEl
}
