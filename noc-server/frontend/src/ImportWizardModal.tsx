import { useState } from 'react'

export interface PreviewNode {
  id: number
  kind: 'device' | 'submap' | 'static' | 'network'
  label: string
  x: number
  y: number
}

export interface PreviewLink {
  src_id: number
  dst_id: number
  curve: number
  label?: string
}

export interface MapAnalysis {
  id: number
  name: string
  device_count: number
  submap_count: number
  static_count: number
  network_count: number
  link_count: number
  collapsible_chains: number
  raw_nodes: PreviewNode[] | null
  raw_links: PreviewLink[] | null
  collapsed_nodes: PreviewNode[] | null
  collapsed_links: PreviewLink[] | null
}

export interface DudeAnalysis {
  counts: {
    snmp_profiles: number
    maps: number
    devices: number
    links: number
    networks: number
    statics: number
    probes: number
    services: number
    notifications: number
    notes: number
    parse_errors: number
  }
  maps: MapAnalysis[] | null
}

interface Props {
  fileName: string
  token: string
  analysis: DudeAnalysis
  onClose: () => void
  onCompleted: (summary: Record<string, number>) => void
}

export function ImportWizardModal({ fileName, token, analysis, onClose, onCompleted }: Props) {
  const mapsList = analysis.maps || []
  const [selectedMapIds, setSelectedMapIds] = useState<number[]>(() => mapsList.map((m) => m.id))
  const [previewMapId, setPreviewMapId] = useState<number | null>(() => (mapsList[0]?.id ?? null))
  const [dedupByIp, setDedupByIp] = useState(true)
  const [importLinks, setImportLinks] = useState(true)
  const [importSnmp, setImportSnmp] = useState(true)
  const [importNetworks, setImportNetworks] = useState(true)
  const [importStatics, setImportStatics] = useState(true)
  const [importServices, setImportServices] = useState(true)
  const [importProbes, setImportProbes] = useState(true)
  const [importAlerts, setImportAlerts] = useState(true)
  const [collapseChains, setCollapseChains] = useState(true)
  const [chainMode, setChainMode] = useState<'labels' | 'notes' | 'discard'>('labels')
  const [running, setRunning] = useState(false)
  const [errMsg, setErrMsg] = useState<string | null>(null)

  const toggleMap = (id: number) => {
    setSelectedMapIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const runImport = (ignoreWizard: boolean) => {
    if (!ignoreWizard && selectedMapIds.length === 0) {
      setErrMsg('Selecione ao menos um mapa para importar (ou clique em Ignorar Assistente).')
      return
    }
    setRunning(true)
    setErrMsg(null)
    fetch('/api/import/dude/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        ignore_wizard: ignoreWizard,
        options: {
          selected_map_ids: selectedMapIds,
          dedup_by_ip: dedupByIp,
          import_links: importLinks,
          import_snmp_profiles: importSnmp,
          import_networks: importNetworks,
          import_statics: importStatics,
          import_services: importServices,
          import_alerts: importAlerts,
          import_probes: importProbes,
          collapse_static_chains: collapseChains,
          static_chain_mode: chainMode
        }
      })
    })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(data.error || 'Falha na importação')
        onCompleted(data)
      })
      .catch((e: Error) => {
        setErrMsg(e.message)
        setRunning(false)
      })
  }

  const activePreview = mapsList.find((m) => m.id === previewMapId) || mapsList[0] || null
  const rawNodes = (collapseChains ? activePreview?.collapsed_nodes : activePreview?.raw_nodes) || []
  const rawLinks = (collapseChains ? activePreview?.collapsed_links : activePreview?.raw_links) || []

  const visibleNodes = rawNodes.filter((n) => {
    if (n.kind === 'static' && !importStatics) return false
    if (n.kind === 'network' && !importNetworks) return false
    return true
  })
  const visNodeMap = new Map(visibleNodes.map((n) => [n.id, n]))
  const visibleLinks = importLinks ? rawLinks.filter((l) => visNodeMap.has(l.src_id) && visNodeMap.has(l.dst_id)) : []

  let minX = 0
  let minY = 0
  let vbW = 600
  let vbH = 400
  if (visibleNodes.length > 0) {
    const xs = visibleNodes.map((n) => n.x)
    const ys = visibleNodes.map((n) => n.y)
    minX = Math.min(...xs) - 60
    minY = Math.min(...ys) - 60
    vbW = Math.max(240, Math.max(...xs) - minX + 60)
    vbH = Math.max(180, Math.max(...ys) - minY + 60)
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.82)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 140
      }}
    >
      <div
        style={{
          background: 'var(--noc-panel, #0b1220)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 12,
          padding: 18,
          width: 1120,
          maxWidth: '96vw',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          color: 'var(--noc-text, #e2e8f0)',
          fontSize: 12
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <div>
            <strong style={{ fontSize: 15, color: '#38bdf8' }}>🪄 Assistente Inteligente de Importação (`dude.db`)</strong>
            <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
              Arquivo: <strong style={{ color: '#e2e8f0' }}>{fileName}</strong>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              disabled={running}
              onClick={() => runImport(true)}
              style={{
                background: '#7c2d12',
                color: '#fed7aa',
                border: '1px solid #ea580c',
                borderRadius: 6,
                padding: '6px 12px',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: running ? 'not-allowed' : 'pointer'
              }}
            >
              ⚡ Ignorar Assistente (Importar Tudo)
            </button>
            <button onClick={onClose} disabled={running} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 18 }}>
              ✕
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12, fontSize: 11 }}>
          {[
            ['Mapas', analysis.counts.maps, '#38bdf8'],
            ['Devices', analysis.counts.devices, '#4ade80'],
            ['Cabos', analysis.counts.links, '#93c5fd'],
            ['SNMP', analysis.counts.snmp_profiles, '#c084fc'],
            ['Networks', analysis.counts.networks, '#22d3ee'],
            ['Estáticos', analysis.counts.statics, '#cbd5e1'],
            ['Probes', analysis.counts.probes, '#fde047'],
            ['Services', analysis.counts.services, '#86efac'],
            ['Alertas', analysis.counts.notifications, '#fca5a5']
          ].map(([lbl, val, col]) => (
            <span
              key={String(lbl)}
              style={{
                background: 'var(--noc-input, #0f172a)',
                border: '1px solid var(--noc-border, #1e293b)',
                borderRadius: 6,
                padding: '3px 8px',
                color: '#94a3b8'
              }}
            >
              {lbl}: <strong style={{ color: String(col) }}>{val}</strong>
            </span>
          ))}
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(320px, 1fr) minmax(360px, 1.35fr)', gap: 14, overflow: 'hidden' }}>
          {/* Coluna Esquerda: Seleção e Opções */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto', paddingRight: 4 }}>
            <div style={{ border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, padding: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <strong style={{ color: '#93c5fd', fontSize: 12 }}>1. Submapas a Importar ({selectedMapIds.length}/{mapsList.length})</strong>
                <div style={{ display: 'flex', gap: 8, fontSize: 11 }}>
                  <button onClick={() => setSelectedMapIds(mapsList.map((m) => m.id))} style={{ background: 'none', border: 'none', color: '#38bdf8', cursor: 'pointer', padding: 0 }}>
                    Todos
                  </button>
                  <button onClick={() => setSelectedMapIds([])} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0 }}>
                    Nenhum
                  </button>
                </div>
              </div>
              <div style={{ maxHeight: 165, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {mapsList.map((m) => {
                  const checked = selectedMapIds.includes(m.id)
                  const isPrev = activePreview?.id === m.id
                  return (
                    <div
                      key={m.id}
                      onClick={() => setPreviewMapId(m.id)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '5px 8px',
                        borderRadius: 6,
                        cursor: 'pointer',
                        background: isPrev ? 'rgba(56, 189, 248, 0.14)' : 'var(--noc-input, #0f172a)',
                        border: `1px solid ${isPrev ? '#38bdf8' : 'var(--noc-border, #1e293b)'}`
                      }}
                    >
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', minWidth: 0, flex: 1 }} onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={checked} onChange={() => toggleMap(m.id)} />
                        <span style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.name}</span>
                      </label>
                      <span style={{ fontSize: 10, color: '#94a3b8', whiteSpace: 'nowrap', marginLeft: 8 }}>
                        {m.device_count}d · {m.link_count}c {m.collapsible_chains > 0 ? `· ✨${m.collapsible_chains}` : ''}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>

            <div style={{ border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, padding: 10 }}>
              <strong style={{ color: '#93c5fd', fontSize: 12, display: 'block', marginBottom: 6 }}>2. Regras & Elementos</strong>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', marginBottom: 6, fontWeight: 600, color: '#fde047' }}>
                <input type="checkbox" checked={dedupByIp} onChange={(e) => setDedupByIp(e.target.checked)} />
                Usar IP primário para considerar dispositivo duplicado
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5, fontSize: 11.5 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={importLinks} onChange={(e) => setImportLinks(e.target.checked)} /> Cabos / Links
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={importSnmp} onChange={(e) => setImportSnmp(e.target.checked)} /> Perfis SNMP
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={importNetworks} onChange={(e) => setImportNetworks(e.target.checked)} /> Networks
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={importStatics} onChange={(e) => setImportStatics(e.target.checked)} /> Estáticos
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={importServices} onChange={(e) => setImportServices(e.target.checked)} /> Services
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={importProbes} onChange={(e) => setImportProbes(e.target.checked)} /> Probes
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={importAlerts} onChange={(e) => setImportAlerts(e.target.checked)} /> Alertas
                </label>
              </div>
            </div>

            <div style={{ border: '1px solid #4f46e5', background: 'rgba(79, 70, 229, 0.08)', borderRadius: 8, padding: 10 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 700, color: '#c7d2fe', marginBottom: 6 }}>
                <input type="checkbox" checked={collapseChains} onChange={(e) => setCollapseChains(e.target.checked)} />
                ✨ Achatamento Inteligente de Estáticos (Chain Collapsing)
              </label>
              <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 6 }}>
                Detecta estáticos usados no Dude para fazer curvas ou rotular interfaces (`x3`, `4X5`, `ett110`) e gera um cabo contínuo com curva Bezier.
              </div>
              {collapseChains && (
                <select
                  value={chainMode}
                  onChange={(e) => setChainMode(e.target.value as 'labels' | 'notes' | 'discard')}
                  style={{
                    width: '100%',
                    background: 'var(--noc-input, #0f172a)',
                    color: 'var(--noc-text, #e2e8f0)',
                    border: '1px solid var(--noc-border, #334155)',
                    borderRadius: 6,
                    padding: '5px 8px',
                    fontSize: 11.5
                  }}
                >
                  <option value="labels">Converter textos em rótulos de interface (Origem/Destino)</option>
                  <option value="notes">Converter textos em anotações nos dispositivos</option>
                  <option value="discard">Descartar textos dos estáticos intermediários</option>
                </select>
              )}
            </div>
          </div>

          {/* Coluna Direita: Preview Topológico SVG */}
          <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, overflow: 'hidden', background: '#050814' }}>
            <div style={{ padding: '7px 10px', borderBottom: '1px solid #1e293b', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
              <span>
                👁️ Preview SVG: <strong style={{ color: '#38bdf8' }}>{activePreview?.name || '—'}</strong>
              </span>
              <span style={{ color: '#94a3b8' }}>
                {visibleNodes.length} nós · {visibleLinks.length} cabos
                {collapseChains && activePreview && activePreview.collapsible_chains > 0 ? ` · ✨ ${activePreview.collapsible_chains} cadeia(s) limpa(s)` : ''}
              </span>
            </div>
            <div style={{ flex: 1, minHeight: 260, position: 'relative' }}>
              <svg viewBox={`${minX} ${minY} ${vbW} ${vbH}`} style={{ width: '100%', height: '100%', display: 'block' }}>
                {visibleLinks.map((lk, idx) => {
                  const s = visNodeMap.get(lk.src_id)
                  const d = visNodeMap.get(lk.dst_id)
                  if (!s || !d) return null
                  const mx = (s.x + d.x) / 2
                  const my = (s.y + d.y) / 2
                  const dx = d.x - s.x
                  const dy = d.y - s.y
                  const len = Math.hypot(dx, dy) || 1
                  const cx = mx + (-dy / len) * (lk.curve || 0)
                  const cy = my + (dx / len) * (lk.curve || 0)
                  const pathD = lk.curve ? `M ${s.x} ${s.y} Q ${cx} ${cy} ${d.x} ${d.y}` : `M ${s.x} ${s.y} L ${d.x} ${d.y}`
                  return <path key={idx} d={pathD} fill="none" stroke={lk.curve ? '#a855f7' : '#38bdf8'} strokeWidth={Math.max(1.5, vbW / 420)} strokeOpacity={0.75} />
                })}
                {visibleNodes.map((nd) => {
                  const r = Math.max(4, vbW / 140)
                  const fill =
                    nd.kind === 'device'
                      ? '#22c55e'
                      : nd.kind === 'submap'
                        ? '#818cf8'
                        : nd.kind === 'network'
                          ? '#06b6d4'
                          : '#94a3b8'
                  return (
                    <g key={nd.id} transform={`translate(${nd.x}, ${nd.y})`}>
                      {nd.kind === 'static' ? (
                        <rect x={-r} y={-r * 0.7} width={r * 2} height={r * 1.4} rx={2} fill="#0f172a" stroke="#94a3b8" strokeWidth={1} strokeDasharray="2 2" />
                      ) : (
                        <circle r={r} fill={fill} stroke="#0f172a" strokeWidth={1} />
                      )}
                      <title>{nd.label}</title>
                    </g>
                  )
                })}
              </svg>
            </div>
          </div>
        </div>

        {errMsg && <div style={{ marginTop: 8, color: '#f87171', fontSize: 11.5 }}>{errMsg}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--noc-border, #1e293b)' }}>
          <button
            onClick={onClose}
            disabled={running}
            style={{ background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '7px 14px', fontSize: 12, cursor: 'pointer' }}
          >
            Cancelar
          </button>
          <button
            disabled={running}
            onClick={() => runImport(false)}
            style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 18px', fontSize: 12, fontWeight: 600, cursor: running ? 'not-allowed' : 'pointer' }}
          >
            {running ? '⏳ Importando...' : '🚀 Iniciar Importação Configurada'}
          </button>
        </div>
      </div>
    </div>
  )
}
