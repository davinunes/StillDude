import { useMemo, useState } from 'react'
import { FloatingModal } from './FloatingModal'

interface ExistingMatch {
  id: number
  name: string
  primary_ip: string
  vendor: string
  model: string
  location: string
  notes: string
}

interface ZbxHost {
  hostid: string
  technical_name: string
  name: string
  primary_ip: string
  interface_type: string
  enabled: boolean
  device_type: string
  groups: string[]
  vendor: string
  model: string
  serial_number: string
  location: string
  latitude?: number
  longitude?: number
  notes: string
  existing_device?: ExistingMatch | null
}

interface ZbxMap {
  sysmapid: string
  name: string
  width: string
  height: string
  selements: unknown[]
  links: unknown[]
}

interface MapOpt {
  id: number
  name: string
}

interface Props {
  maps: MapOpt[]
  onClose: () => void
  onCompleted: () => void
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

export function ZabbixImportModal({ maps, onClose, onCompleted }: Props) {
  const [url, setUrl] = useState(() => localStorage.getItem('noc_zabbix_url') || '')
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('noc_zabbix_key') || '')
  const [showKey, setShowKey] = useState(false)
  const [loading, setLoading] = useState(false)
  const [importing, setImporting] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const [zbxVersion, setZbxVersion] = useState<string | null>(null)
  const [hosts, setHosts] = useState<ZbxHost[]>([])
  const [zbxMaps, setZbxMaps] = useState<ZbxMap[]>([])
  const [tab, setTab] = useState<'hosts' | 'maps'>('hosts')

  const [search, setSearch] = useState('')
  const [groupFilter, setGroupFilter] = useState('')
  const [selectedHosts, setSelectedHosts] = useState<Record<string, boolean>>({})
  const [conflictAction, setConflictAction] = useState<Record<string, 'merge' | 'create'>>({})
  const [selectedMaps, setSelectedMaps] = useState<Record<string, boolean>>({})
  const [targetMapId, setTargetMapId] = useState<number>(0)

  const connectAndList = () => {
    if (!url.trim() || !apiKey.trim()) {
      setErr('Informe a URL/IP e a Chave API do Zabbix.')
      return
    }
    localStorage.setItem('noc_zabbix_url', url.trim())
    localStorage.setItem('noc_zabbix_key', apiKey.trim())
    setLoading(true)
    setErr(null)
    setMsg(null)
    fetch('/api/import/zabbix/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: url.trim(), api_key: apiKey.trim() })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Falha ao conectar na API do Zabbix')
        return d
      })
      .then((d) => {
        setZbxVersion(String(d.version || ''))
        const hList: ZbxHost[] = Array.isArray(d.hosts) ? d.hosts : []
        const mList: ZbxMap[] = Array.isArray(d.maps) ? d.maps : []
        setHosts(hList)
        setZbxMaps(mList)
        const defSel: Record<string, boolean> = {}
        const defAct: Record<string, 'merge' | 'create'> = {}
        for (const h of hList) {
          defSel[h.hostid] = !h.existing_device
          if (h.existing_device) defAct[h.hostid] = 'merge'
        }
        setSelectedHosts(defSel)
        setConflictAction(defAct)
        setSelectedMaps({})
      })
      .catch((e: Error) => setErr(e.message))
      .finally(() => setLoading(false))
  }

  const allGroups = useMemo(() => {
    const s = new Set<string>()
    for (const h of hosts) for (const g of h.groups) s.add(g)
    return Array.from(s).sort()
  }, [hosts])

  const filteredHosts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return hosts.filter((h) => {
      if (groupFilter && !h.groups.includes(groupFilter)) return false
      if (q && !`${h.name} ${h.technical_name} ${h.primary_ip} ${h.groups.join(' ')}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [hosts, search, groupFilter])

  const chosenHosts = hosts.filter((h) => selectedHosts[h.hostid])
  const chosenMaps = zbxMaps.filter((m) => selectedMaps[m.sysmapid])

  const runImport = () => {
    if (chosenHosts.length === 0 && chosenMaps.length === 0) return
    setImporting(true)
    setErr(null)
    setMsg(null)
    const payloadHosts = chosenHosts.map((h) => {
      const hasMatch = Boolean(h.existing_device)
      const act = hasMatch ? (conflictAction[h.hostid] || 'merge') : 'create'
      return {
        ...h,
        action: act,
        merge_device_id: act === 'merge' ? h.existing_device?.id : undefined
      }
    })
    fetch('/api/import/zabbix/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hosts: payloadHosts,
        target_map_id: targetMapId,
        maps: chosenMaps
      })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Erro ao importar do Zabbix')
        return d
      })
      .then((d) => {
        setMsg(
          `✓ Importado: ${d.created_devices || 0} novo(s), ${d.merged_devices || 0} mesclado(s), ${d.created_maps || 0} mapa(s), ${d.created_nodes || 0} nó(s), ${d.created_links || 0} link(s).`
        )
        onCompleted()
      })
      .catch((e: Error) => setErr(e.message))
      .finally(() => setImporting(false))
  }

  return (
    <FloatingModal
      title="🔌 Importar do Zabbix (JSON-RPC API)"
      titleColor="#38bdf8"
      initialWidth={1020}
      initialHeight={700}
      minWidth={620}
      minHeight={420}
      zIndex={145}
      onClose={onClose}
    >
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, gap: 10 }}>
        <div
          style={{
            padding: 10,
            borderRadius: 8,
            background: 'var(--noc-input, #0f172a)',
            border: '1px solid var(--noc-border, #334155)',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr auto',
            gap: 8,
            alignItems: 'end'
          }}
        >
          <div>
            <label style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)', display: 'block', marginBottom: 3 }}>
              URL / IP do Zabbix
            </label>
            <input
              style={inp}
              placeholder="Ex: http://172.24.101.15:8080"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <div>
            <label style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)', display: 'block', marginBottom: 3 }}>
              Chave API (Token Bearer)
            </label>
            <div style={{ display: 'flex', gap: 4 }}>
              <input
                type={showKey ? 'text' : 'password'}
                style={inp}
                placeholder="Cole o API Token do Zabbix..."
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                title="Mostrar/ocultar token"
                style={{ background: 'var(--noc-panel, #1e293b)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '0 8px', cursor: 'pointer' }}
              >
                {showKey ? '🙈' : '👁'}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={connectAndList}
            disabled={loading}
            style={{ background: '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 14px', fontWeight: 700, cursor: 'pointer', fontSize: 12 }}
          >
            {loading ? 'Conectando...' : '🔌 Conectar & Listar'}
          </button>
        </div>

        {zbxVersion && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, background: '#14532d', color: '#86efac', fontWeight: 700 }}>
                ✓ Zabbix v{zbxVersion}
              </span>
              <button
                type="button"
                onClick={() => setTab('hosts')}
                style={{
                  background: tab === 'hosts' ? '#0284c7' : 'var(--noc-input, #0f172a)',
                  color: tab === 'hosts' ? '#fff' : 'var(--noc-text, #e2e8f0)',
                  border: '1px solid var(--noc-border, #334155)',
                  borderRadius: 6,
                  padding: '4px 10px',
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                🖥️ Hosts ({hosts.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('maps')}
                style={{
                  background: tab === 'maps' ? '#7e22ce' : 'var(--noc-input, #0f172a)',
                  color: tab === 'maps' ? '#fff' : 'var(--noc-text, #e2e8f0)',
                  border: '1px solid var(--noc-border, #334155)',
                  borderRadius: 6,
                  padding: '4px 10px',
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                🗺️ Mapas ({zbxMaps.length})
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)' }}>Vincular hosts ao mapa:</span>
              <select
                style={{ ...inp, width: 220 }}
                value={targetMapId}
                onChange={(e) => setTargetMapId(Number(e.target.value))}
              >
                <option value={0}>Apenas Dispositivos Globais (sem mapa)</option>
                {maps.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>
          </div>
        )}

        {err && <div style={{ color: '#f87171', fontSize: 12 }}>{err}</div>}
        {msg && <div style={{ color: '#34d399', fontSize: 12, fontWeight: 600 }}>{msg}</div>}

        {tab === 'hosts' && hosts.length > 0 && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                style={{ ...inp, flex: '1 1 220px' }}
                placeholder="Filtrar hosts por nome, IP ou grupo..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select style={{ ...inp, width: 200 }} value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
                <option value="">Todos os grupos ({allGroups.length})</option>
                {allGroups.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const next = { ...selectedHosts }
                  for (const h of filteredHosts) next[h.hostid] = true
                  setSelectedHosts(next)
                }}
                style={{ background: 'var(--noc-input, #1e293b)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 10px', fontSize: 11, cursor: 'pointer' }}
              >
                Selecionar Filtrados
              </button>
              <button
                type="button"
                onClick={() => setSelectedHosts({})}
                style={{ background: 'var(--noc-input, #1e293b)', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 10px', fontSize: 11, cursor: 'pointer' }}
              >
                Limpar
              </button>
            </div>

            <div style={{ flex: 1, minHeight: 0, overflow: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                <thead>
                  <tr style={{ background: 'var(--noc-input, #0f172a)', color: 'var(--noc-muted, #94a3b8)', textAlign: 'left', position: 'sticky', top: 0, zIndex: 2 }}>
                    <th style={{ padding: '7px 8px', width: 28 }}></th>
                    <th style={{ padding: '7px 8px' }}>Host / Grupos</th>
                    <th style={{ padding: '7px 8px' }}>IP / Tipo</th>
                    <th style={{ padding: '7px 8px' }}>Inventário / Detalhes</th>
                    <th style={{ padding: '7px 8px' }}>Conflito / Ação no StillDude</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHosts.map((h) => (
                    <tr key={h.hostid} style={{ borderBottom: '1px solid var(--noc-border, #1e293b)' }}>
                      <td style={{ padding: '6px 8px' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(selectedHosts[h.hostid])}
                          onChange={(e) => setSelectedHosts((prev) => ({ ...prev, [h.hostid]: e.target.checked }))}
                        />
                      </td>
                      <td style={{ padding: '6px 8px' }}>
                        <div style={{ fontWeight: 700, color: 'var(--noc-text, #f8fafc)' }}>{h.name}</div>
                        <div style={{ fontSize: 10, color: 'var(--noc-muted, #94a3b8)' }}>
                          {h.groups.join(', ') || 'Sem grupo'} · {h.enabled ? 'Ativo' : 'Desabilitado'}
                        </div>
                      </td>
                      <td style={{ padding: '6px 8px', fontFamily: 'JetBrains Mono, monospace' }}>
                        <div style={{ color: '#38bdf8' }}>{h.primary_ip || '-'}</div>
                        <div style={{ fontSize: 10, color: 'var(--noc-muted, #94a3b8)' }}>{h.interface_type} · {h.device_type}</div>
                      </td>
                      <td style={{ padding: '6px 8px', fontSize: 10.5, color: 'var(--noc-muted, #94a3b8)' }}>
                        {[h.vendor, h.model, h.serial_number ? `S/N: ${h.serial_number}` : '', h.location ? `📍 ${h.location}` : ''].filter(Boolean).join(' · ') || '-'}
                      </td>
                      <td style={{ padding: '6px 8px' }}>
                        {h.existing_device ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <span style={{ fontSize: 10.5, color: '#fbbf24', fontWeight: 600 }}>
                              ⚠️ Já existe: {h.existing_device.name} ({h.existing_device.primary_ip})
                            </span>
                            <select
                              value={conflictAction[h.hostid] || 'merge'}
                              onChange={(e) => setConflictAction((prev) => ({ ...prev, [h.hostid]: e.target.value as 'merge' | 'create' }))}
                              style={{ ...inp, padding: '3px 6px', fontSize: 10.5 }}
                            >
                              <option value="merge">🔀 Mesclar dados no device existente</option>
                              <option value="create">➕ Criar como novo dispositivo</option>
                            </select>
                          </div>
                        ) : (
                          <span style={{ fontSize: 10.5, color: '#4ade80' }}>➕ Novo dispositivo global</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'maps' && (
          <div style={{ flex: 1, minHeight: 0, overflow: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, padding: 8 }}>
            {zbxMaps.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--noc-muted, #94a3b8)' }}>
                Nenhum mapa encontrado neste Zabbix.
              </div>
            ) : (
              zbxMaps.map((m) => (
                <label
                  key={m.sysmapid}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderRadius: 6,
                    border: '1px solid var(--noc-border, #334155)',
                    background: 'var(--noc-input, #0f172a)',
                    marginBottom: 6,
                    cursor: 'pointer'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(selectedMaps[m.sysmapid])}
                      onChange={(e) => setSelectedMaps((prev) => ({ ...prev, [m.sysmapid]: e.target.checked }))}
                    />
                    <strong style={{ color: 'var(--noc-text, #f8fafc)' }}>{m.name}</strong>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)' }}>
                    {m.selements?.length || 0} elemento(s) · {m.links?.length || 0} link(s) ({m.width}×{m.height})
                  </span>
                </label>
              ))
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 4 }}>
          <span style={{ fontSize: 11, color: 'var(--noc-muted, #94a3b8)' }}>
            Selecionados: <strong>{chosenHosts.length}</strong> host(s) · <strong>{chosenMaps.length}</strong> mapa(s)
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={onClose}
              style={{ background: 'var(--noc-input, #1e293b)', color: 'var(--noc-muted, #94a3b8)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}
            >
              Fechar
            </button>
            <button
              type="button"
              disabled={importing || (chosenHosts.length === 0 && chosenMaps.length === 0)}
              onClick={runImport}
              style={{ background: '#059669', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontWeight: 700, cursor: 'pointer' }}
            >
              {importing ? 'Importando...' : '🚀 Importar Selecionados'}
            </button>
          </div>
        </div>
      </div>
    </FloatingModal>
  )
}
