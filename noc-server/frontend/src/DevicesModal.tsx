import { useEffect, useState } from 'react'

export interface InventoryDevice {
  id: number
  name: string
  primary_ip: string
  device_type: string
  vendor: string
  model: string
  serial_number: string
  location: string
  poll_interval_s: number
  fail_threshold: number
  enabled: boolean
  ssh_port: number
  winbox_port: number
  web_port: number
  web_https: boolean
  status: string
  latency_ms: number
  packet_loss: number
  has_creds: boolean
  probe_count?: number
  map_names?: string[]
}

interface Props {
  canWrite: boolean
  canAccessVault: boolean
  onClose: () => void
  onEditDevice: (deviceId: number) => void
  onOpenMerge: () => void
  onOpenSSH: (devId: number, devName: string) => void
  onOpenWinbox?: (devId: number, devName: string, ip: string) => void
  onOpenBrowser?: (devId: number, devName: string, ip: string) => void
  onChanged: () => void
}

export function DevicesModal({
  canWrite,
  canAccessVault,
  onClose,
  onEditDevice,
  onOpenMerge,
  onOpenSSH,
  onOpenWinbox,
  onOpenBrowser,
  onChanged
}: Props) {
  const [devices, setDevices] = useState<InventoryDevice[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'up' | 'down' | 'disabled'>('all')
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [mapFilter, setMapFilter] = useState<string>('all')

  const loadDevices = () => {
    setLoading(true)
    fetch('/api/devices')
      .then((r) => r.json())
      .then((list: InventoryDevice[]) => setDevices(Array.isArray(list) ? list : []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadDevices()
  }, [])

  const toggleEnabled = (d: InventoryDevice) => {
    fetch(`/api/devices/${d.id}/toggle`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !d.enabled })
    }).then(() => {
      loadDevices()
      onChanged()
    })
  }

  const removeDevice = (d: InventoryDevice) => {
    if (!window.confirm(`Excluir permanentemente o dispositivo "${d.name}" (${d.primary_ip}) de todos os mapas?`)) return
    fetch(`/api/devices/${d.id}`, { method: 'DELETE' }).then(() => {
      loadDevices()
      onChanged()
    })
  }

  const distinctTypes = Array.from(new Set(devices.map((d) => d.device_type).filter(Boolean))).sort()
  const distinctMaps = Array.from(new Set(devices.flatMap((d) => d.map_names || []).filter(Boolean))).sort((a, b) => a.localeCompare(b))
  const noMapCount = devices.filter((d) => !d.map_names || d.map_names.length === 0).length

  const q = search.trim().toLowerCase()
  const filtered = devices.filter((d) => {
    if (statusFilter === 'up' && (!d.enabled || d.status !== 'up')) return false
    if (statusFilter === 'down' && (!d.enabled || d.status !== 'down')) return false
    if (statusFilter === 'disabled' && d.enabled) return false
    if (typeFilter !== 'all' && d.device_type !== typeFilter) return false
    if (mapFilter === '__none__' && d.map_names && d.map_names.length > 0) return false
    if (mapFilter !== 'all' && mapFilter !== '__none__' && !(d.map_names || []).includes(mapFilter)) return false
    if (!q) return true
    const haystack = [
      d.name,
      d.primary_ip,
      d.device_type,
      d.vendor,
      d.model,
      d.serial_number,
      d.location,
      ...(d.map_names || [])
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(q)
  })

  const upCount = devices.filter((d) => d.enabled && d.status === 'up').length
  const downCount = devices.filter((d) => d.enabled && d.status === 'down').length
  const offCount = devices.filter((d) => !d.enabled).length

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 130
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: 'var(--noc-panel, #0b1220)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 12,
          padding: 18,
          width: 1120,
          maxWidth: '96vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          color: 'var(--noc-text, #e2e8f0)',
          fontSize: 12
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15, color: '#38bdf8' }}>🖥 Inventário de Dispositivos ({devices.length})</strong>
            <span style={{ fontSize: 11, color: '#4ade80', background: 'rgba(34,197,94,0.12)', padding: '2px 8px', borderRadius: 12 }}>
              ● UP: {upCount}
            </span>
            <span style={{ fontSize: 11, color: '#f87171', background: 'rgba(239,68,68,0.12)', padding: '2px 8px', borderRadius: 12 }}>
              ● DOWN: {downCount}
            </span>
            {offCount > 0 && (
              <span style={{ fontSize: 11, color: '#94a3b8', background: 'rgba(148,163,184,0.12)', padding: '2px 8px', borderRadius: 12 }}>
                ○ Desativados: {offCount}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {canWrite && (
              <button
                onClick={() => {
                  onClose()
                  onOpenMerge()
                }}
                style={{ background: '#1e293b', color: '#fde047', border: '1px solid #475569', borderRadius: 6, padding: '5px 10px', fontSize: 11.5, cursor: 'pointer', fontWeight: 600 }}
              >
                🔀 Mesclar Duplicados
              </button>
            )}
            <button
              onClick={loadDevices}
              style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 6, padding: '5px 10px', fontSize: 11.5, cursor: 'pointer' }}
            >
              ↻ Atualizar
            </button>
            <button
              onClick={onClose}
              style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 18 }}
            >
              ✕
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por nome, IP, fabricante, modelo, série, local ou mapa..."
            style={{
              flex: '1 1 240px',
              background: 'var(--noc-input, #0f172a)',
              color: 'var(--noc-text, #e2e8f0)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 6,
              padding: '6px 10px',
              fontSize: 12
            }}
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'up' | 'down' | 'disabled')}
            style={{
              background: 'var(--noc-input, #0f172a)',
              color: 'var(--noc-text, #e2e8f0)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 6,
              padding: '6px 8px',
              fontSize: 12
            }}
          >
            <option value="all">Todos os Status</option>
            <option value="up">Somente UP</option>
            <option value="down">Somente DOWN</option>
            <option value="disabled">Desativados</option>
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            style={{
              background: 'var(--noc-input, #0f172a)',
              color: 'var(--noc-text, #e2e8f0)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 6,
              padding: '6px 8px',
              fontSize: 12
            }}
          >
            <option value="all">Todos os Tipos</option>
            {distinctTypes.map((tp) => (
              <option key={tp} value={tp}>{tp}</option>
            ))}
          </select>
          <select
            value={mapFilter}
            onChange={(e) => setMapFilter(e.target.value)}
            style={{
              background: 'var(--noc-input, #0f172a)',
              color: 'var(--noc-text, #e2e8f0)',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 6,
              padding: '6px 8px',
              fontSize: 12
            }}
          >
            <option value="all">Todos os Mapas</option>
            <option value="__none__">Sem mapa ({noMapCount})</option>
            {distinctMaps.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>

        <div style={{ flex: 1, overflow: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8 }}>
          {loading ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Carregando inventário...</div>
          ) : filtered.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Nenhum dispositivo encontrado com os filtros atuais.</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
              <thead>
                <tr style={{ background: 'rgba(15, 23, 42, 0.9)', color: '#94a3b8', textAlign: 'left', position: 'sticky', top: 0 }}>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Status</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Nome / IP</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Tipo</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Hardware / Local</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Mapas</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Polling / Probes</th>
                  <th style={{ padding: '8px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)', textAlign: 'right' }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => {
                  const stColor = !d.enabled ? '#64748b' : d.status === 'up' ? '#22c55e' : d.status === 'down' ? '#ef4444' : '#38bdf8'
                  return (
                    <tr key={d.id} style={{ borderBottom: '1px solid var(--noc-border, #1e293b)', opacity: d.enabled ? 1 : 0.65 }}>
                      <td style={{ padding: '7px 10px', whiteSpace: 'nowrap' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: stColor, fontWeight: 600 }}>
                          <span style={{ width: 8, height: 8, borderRadius: '50%', background: stColor }} />
                          {!d.enabled ? 'OFF' : d.status.toUpperCase()}
                        </span>
                        {d.enabled && d.status === 'up' && (
                          <div style={{ fontSize: 10, color: '#94a3b8' }}>{d.latency_ms.toFixed(1)} ms</div>
                        )}
                      </td>
                      <td style={{ padding: '7px 10px' }}>
                        <div style={{ fontWeight: 600 }}>{d.name}</div>
                        <div style={{ fontSize: 10.5, color: '#38bdf8', fontFamily: 'JetBrains Mono, monospace' }}>{d.primary_ip}</div>
                      </td>
                      <td style={{ padding: '7px 10px', color: '#cbd5e1' }}>{d.device_type}</td>
                      <td style={{ padding: '7px 10px' }}>
                        <div>{[d.vendor, d.model].filter(Boolean).join(' • ') || '—'}</div>
                        {(d.serial_number || d.location) && (
                          <div style={{ fontSize: 10, color: '#94a3b8' }}>
                            {[d.serial_number ? `SN: ${d.serial_number}` : '', d.location].filter(Boolean).join(' | ')}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '7px 10px', maxWidth: 210 }}>
                        {d.map_names && d.map_names.length > 0 ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                            {d.map_names.map((mn) => (
                              <span key={mn} style={{ fontSize: 10, background: '#1e293b', color: '#cbd5e1', padding: '1px 6px', borderRadius: 4 }}>
                                {mn}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span style={{ color: '#64748b', fontSize: 10 }}>Sem mapa</span>
                        )}
                      </td>
                      <td style={{ padding: '7px 10px', whiteSpace: 'nowrap', fontSize: 10.5, color: '#94a3b8' }}>
                        <div>Ping: {d.poll_interval_s}s ({d.fail_threshold || 3}x)</div>
                        <div>Probes: <strong style={{ color: '#e2e8f0' }}>{d.probe_count || 0}</strong></div>
                      </td>
                      <td style={{ padding: '7px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 4 }}>
                          <button
                            onClick={() => {
                              onClose()
                              onEditDevice(d.id)
                            }}
                            title="Editar dispositivo e gerenciar serviços/probes"
                            style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 5, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
                          >
                            ✏️ Editar
                          </button>
                          {canAccessVault && (
                            <>
                              <button
                                onClick={() => onOpenSSH(d.id, d.name)}
                                title="Abrir Terminal SSH"
                                style={{ background: '#0f172a', color: '#86efac', border: '1px solid #334155', borderRadius: 5, padding: '4px 6px', fontSize: 11, cursor: 'pointer' }}
                              >
                                💻
                              </button>
                              {onOpenWinbox && (
                                <button
                                  onClick={() => onOpenWinbox(d.id, d.name, d.primary_ip)}
                                  title="Abrir WinBox Web"
                                  style={{ background: '#0f172a', color: '#93c5fd', border: '1px solid #334155', borderRadius: 5, padding: '4px 6px', fontSize: 11, cursor: 'pointer' }}
                                >
                                  🟦
                                </button>
                              )}
                            </>
                          )}
                          {onOpenBrowser && (
                            <button
                              onClick={() => onOpenBrowser(d.id, d.name, d.primary_ip)}
                              title="Abrir Navegador Web"
                              style={{ background: '#0f172a', color: '#fde68a', border: '1px solid #334155', borderRadius: 5, padding: '4px 6px', fontSize: 11, cursor: 'pointer' }}
                            >
                              🌐
                            </button>
                          )}
                          {canWrite && (
                            <>
                              <button
                                onClick={() => toggleEnabled(d)}
                                title={d.enabled ? 'Desativar monitoramento' : 'Ativar monitoramento'}
                                style={{
                                  background: d.enabled ? '#422006' : '#064e3b',
                                  color: d.enabled ? '#fde047' : '#6ee7b7',
                                  border: '1px solid #334155',
                                  borderRadius: 5,
                                  padding: '4px 6px',
                                  fontSize: 11,
                                  cursor: 'pointer'
                                }}
                              >
                                {d.enabled ? '⏸' : '▶'}
                              </button>
                              <button
                                onClick={() => removeDevice(d)}
                                title="Excluir dispositivo"
                                style={{ background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 5, padding: '4px 6px', fontSize: 11, cursor: 'pointer' }}
                              >
                                🗑
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
