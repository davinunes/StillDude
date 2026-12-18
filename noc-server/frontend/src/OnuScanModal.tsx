import { useEffect, useState } from 'react'
import { FloatingModal } from './FloatingModal'

interface PonSummary {
  pon_index: number
  name: string
  oper_status: string
  total: number
  online: number
  offline: number
}

interface OnuEntry {
  index: string
  if_index?: number
  slot: number
  pon: number
  onu_id: number
  pon_name?: string
  name: string
  serial: string
  mac: string
  status_raw: number
  online: boolean
  status_oid: string
  expected_up?: string
  last_down?: string
  rx_dbm?: number | null
  tx_dbm?: number | null
  olt_rssi_dbm?: number | null
}

interface Props {
  deviceId: number
  deviceName: string
  deviceIp: string
  onClose: () => void
  onCreated?: () => void
}

export function OnuScanModal({ deviceId, deviceName, deviceIp, onClose, onCreated }: Props) {
  const [driver, setDriver] = useState<'auto' | 'fiberhome' | 'cdata' | 'vsol' | 'gigatelco' | 'huawei'>('auto')
  const [detectedDriver, setDetectedDriver] = useState<string>('')
  const [pons, setPons] = useState<PonSummary[]>([])
  const [onus, setOnus] = useState<OnuEntry[]>([])
  const [selected, setSelected] = useState<Record<string, boolean>>({})
  const [ponFilter, setPonFilter] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [ponsCollapsed, setPonsCollapsed] = useState<boolean>(() => localStorage.getItem('noc_onu_pons_collapsed') === '1')

  const togglePonsCollapsed = () => {
    setPonsCollapsed((prev) => {
      const next = !prev
      localStorage.setItem('noc_onu_pons_collapsed', next ? '1' : '0')
      return next
    })
  }

  const runScan = (drv = driver) => {
    setLoading(true)
    setErr(null)
    setMsg(null)
    fetch(`/api/devices/${deviceId}/onu-scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driver: drv })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Falha ao consultar ONUs via SNMP')
        return d
      })
      .then((d) => {
        const list: OnuEntry[] = Array.isArray(d.onus) ? d.onus : []
        const ponList: PonSummary[] = Array.isArray(d.pons) ? d.pons : []
        setDetectedDriver(String(d.driver || drv))
        setPons(ponList)
        setOnus(list)
        setSelected({})
      })
      .catch((e: Error) => setErr(e.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    runScan('auto')
  }, [deviceId])

  const ponOptions = Array.from(new Set(onus.map((o) => `${o.slot}/${o.pon}`)))

  const q = search.trim().toLowerCase()
  const filtered = onus.filter((o) => {
    if (ponFilter && `${o.slot}/${o.pon}` !== ponFilter) return false
    if (q && !`${o.slot}/${o.pon}/${o.onu_id} ${o.name} ${o.serial} ${o.mac}`.toLowerCase().includes(q)) return false
    return true
  })

  const createProbes = async () => {
    const chosen = onus.filter((o) => selected[o.index])
    if (chosen.length === 0) return
    setSaving(true)
    setErr(null)
    setMsg(null)
    let created = 0
    for (const o of chosen) {
      const pName = `ONU ${o.slot}/${o.pon}/${o.onu_id}${o.name ? ` · ${o.name}` : o.serial ? ` · ${o.serial}` : ''}`
      const cfg = {
        oid: o.status_oid,
        operator: 'eq',
        expected: o.expected_up || '1',
        scale: 1,
        unit: '',
        timeout_ms: 2000
      }
      try {
        const res = await fetch('/api/probes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: pName,
            probe_type: 'snmp',
            interval_s: 30,
            config_json: JSON.stringify(cfg)
          })
        })
        const data = await res.json().catch(() => ({}))
        let probeId = data?.id
        if (!res.ok) {
          const all = await fetch('/api/probes').then((r) => r.json()).catch(() => [])
          const found = Array.isArray(all) ? all.find((x: { name: string; id: number }) => x.name === pName) : null
          probeId = found?.id
        }
        if (probeId) {
          await fetch(`/api/devices/${deviceId}/probes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ probe_id: probeId })
          })
          created++
        }
      } catch {
        // ignore individual failure
      }
    }
    setSaving(false)
    setMsg(`✓ ${created} probe(s) de ONU (onuStatus == 1) criada(s) e vinculada(s) à OLT!`)
    onCreated?.()
  }

  const countSel = onus.filter((o) => selected[o.index]).length

  return (
    <FloatingModal
      title={`📡 Busca de ONUs (OLT PON${detectedDriver ? ` · ${detectedDriver.toUpperCase()}` : ''}) — ${deviceName} (${deviceIp})`}
      titleColor="#22d3ee"
      initialWidth={940}
      initialHeight={660}
      minWidth={560}
      minHeight={400}
      zIndex={145}
      onClose={onClose}
    >
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', height: '100%', boxSizing: 'border-box', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
          <select
            value={driver}
            onChange={(e) => {
              const v = e.target.value as 'auto' | 'fiberhome' | 'cdata' | 'vsol' | 'gigatelco' | 'huawei'
              setDriver(v)
              runScan(v)
            }}
            title="Perfil / Driver da OLT"
            style={{ background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 8px', fontSize: 11.5 }}
          >
            <option value="auto">Auto-detectar (sysObjectID)</option>
            <option value="fiberhome">FiberHome (5875)</option>
            <option value="cdata">C-Data (17409)</option>
            <option value="vsol">V-SOL (37950)</option>
            <option value="gigatelco">Gigatelco 1016-OT (33369)</option>
            <option value="huawei">Huawei MA5600/MA5800 (2011)</option>
          </select>
          <select
            value={ponFilter}
            onChange={(e) => setPonFilter(e.target.value)}
            style={{ background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 8px', fontSize: 11.5 }}
          >
            <option value="">Todas as PONs ({onus.length})</option>
            {ponOptions.map((po) => (
              <option key={po} value={po}>Slot/PON {po}</option>
            ))}
          </select>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar ONU por nome, serial/LOID ou MAC..."
            style={{ flex: '1 1 200px', background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 8px', fontSize: 11.5 }}
          />
          <button onClick={() => runScan(driver)} disabled={loading} style={{ background: 'var(--noc-input, #1e293b)', color: '#93c5fd', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 10px', fontSize: 11, cursor: 'pointer' }}>
            {loading ? 'Consultando...' : '↻ Re-escanear'}
          </button>
          <button
            onClick={() => {
              const next = { ...selected }
              for (const o of filtered) next[o.index] = true
              setSelected(next)
            }}
            style={{ background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 6, padding: '5px 8px', fontSize: 11, cursor: 'pointer' }}
          >
            Selecionar Filtradas
          </button>
        </div>

        {pons.length > 0 && (() => {
          const sumOnline = pons.reduce((a, p) => a + p.online, 0)
          const sumOffline = pons.reduce((a, p) => a + p.offline, 0)
          const sumTotal = pons.reduce((a, p) => a + p.total, 0)
          return (
            <div style={{ marginBottom: 8, border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8, background: 'rgba(15, 23, 42, 0.35)' }}>
              <button
                type="button"
                onClick={togglePonsCollapsed}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '5px 10px',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--noc-text, #e2e8f0)',
                  cursor: 'pointer',
                  fontSize: 11
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                  <span>{ponsCollapsed ? '▸' : '▾'}</span>
                  <span style={{ color: '#38bdf8' }}>📊 Resumo por PON ({pons.length} portas)</span>
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ color: '#4ade80', fontWeight: 700 }}>{sumOnline} on</span>
                  <span style={{ color: sumOffline > 0 ? '#f87171' : '#64748b' }}>{sumOffline} off</span>
                  <span style={{ color: '#94a3b8' }}>({sumTotal} total)</span>
                </span>
              </button>
              {!ponsCollapsed && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '4px 8px 8px', maxHeight: 130, overflowY: 'auto' }}>
                  {pons.map((p) => {
                    const up = p.oper_status === 'up'
                    return (
                      <div
                        key={`${p.pon_index}-${p.name}`}
                        style={{
                          background: 'var(--noc-input, #0f172a)',
                          border: `1px solid ${up ? '#15803d' : p.oper_status === 'down' ? '#991b1b' : 'var(--noc-border, #334155)'}`,
                          borderRadius: 6,
                          padding: '4px 8px',
                          fontSize: 10.5,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6
                        }}
                      >
                        <span style={{ width: 7, height: 7, borderRadius: '50%', background: up ? '#22c55e' : p.oper_status === 'down' ? '#ef4444' : '#94a3b8' }} />
                        <strong style={{ fontFamily: 'JetBrains Mono, monospace', color: '#38bdf8' }}>{p.name}</strong>
                        <span style={{ color: '#4ade80', fontWeight: 700 }}>{p.online} on</span>
                        <span style={{ color: p.offline > 0 ? '#f87171' : '#64748b' }}>{p.offline} off</span>
                        <span style={{ color: '#94a3b8' }}>({p.total})</span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })()}

        {err && <div style={{ color: '#f87171', marginBottom: 8 }}>{err}</div>}
        {msg && <div style={{ color: '#34d399', marginBottom: 8, fontWeight: 600 }}>{msg}</div>}

        <div style={{ flex: 1, overflow: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8 }}>
          {loading ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Consultando OLT ({driver.toUpperCase()}) via SNMP...</div>
          ) : filtered.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Nenhuma ONU encontrada.</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
              <thead>
                <tr style={{ background: 'var(--noc-input, rgba(15, 23, 42, 0.9))', color: '#94a3b8', textAlign: 'left', position: 'sticky', top: 0 }}>
                  <th style={{ padding: '7px 8px', width: 28 }}></th>
                  <th style={{ padding: '7px 8px' }}>PON / ID</th>
                  <th style={{ padding: '7px 8px' }}>Nome</th>
                  <th style={{ padding: '7px 8px' }}>Serial / MAC</th>
                  <th style={{ padding: '7px 8px' }}>Rx / Tx (dBm)</th>
                  <th style={{ padding: '7px 8px' }}>Última Queda</th>
                  <th style={{ padding: '7px 8px' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((o) => (
                  <tr key={o.index} style={{ borderBottom: '1px solid var(--noc-border, #1e293b)' }}>
                    <td style={{ padding: '5px 8px' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(selected[o.index])}
                        onChange={(e) => setSelected((prev) => ({ ...prev, [o.index]: e.target.checked }))}
                      />
                    </td>
                    <td style={{ padding: '5px 8px', fontFamily: 'JetBrains Mono, monospace', color: '#67e8f9', fontWeight: 600 }}>
                      {o.pon_name ? `${o.pon_name} #${o.onu_id}` : `${o.slot}/${o.pon}/${o.onu_id}`}
                    </td>
                    <td style={{ padding: '5px 8px' }}>{o.name || '-'}</td>
                    <td style={{ padding: '5px 8px', fontFamily: 'JetBrains Mono, monospace', color: 'var(--noc-text, #cbd5e1)', fontSize: 11 }}>
                      {o.serial || o.mac || '-'}
                      {o.serial && o.mac ? <div style={{ fontSize: 10, color: '#94a3b8' }}>{o.mac}</div> : null}
                    </td>
                    <td style={{ padding: '5px 8px', fontFamily: 'JetBrains Mono, monospace', fontSize: 11 }}>
                      {o.rx_dbm != null || o.tx_dbm != null ? (
                        <span>
                          <span style={{ color: o.rx_dbm != null && o.rx_dbm < -27 ? '#f87171' : '#38bdf8' }}>
                            {o.rx_dbm != null ? `${o.rx_dbm.toFixed(2)}` : '-'}
                          </span>
                          {' / '}
                          <span style={{ color: '#a78bfa' }}>
                            {o.tx_dbm != null ? `${o.tx_dbm.toFixed(2)}` : '-'}
                          </span>
                        </span>
                      ) : '-'}
                    </td>
                    <td style={{ padding: '5px 8px', fontSize: 10.5, color: '#94a3b8' }}>{o.last_down || '-'}</td>
                    <td style={{ padding: '5px 8px' }}>
                      <span
                        style={{
                          padding: '1px 6px',
                          borderRadius: 4,
                          fontSize: 10.5,
                          fontWeight: 600,
                          background: o.online ? '#14532d' : '#450a0a',
                          color: o.online ? '#86efac' : '#fca5a5'
                        }}
                      >
                        {o.online ? 'ONLINE (1)' : `OFFLINE (${o.status_raw})`}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 12 }}>
          <span style={{ fontSize: 11, color: '#94a3b8' }}>
            Exibindo {filtered.length} de {onus.length} ONU(s) · Online: {onus.filter((o) => o.online).length}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={onClose} style={{ background: '#1e293b', color: '#94a3b8', border: '1px solid #334155', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>
              Fechar
            </button>
            <button
              disabled={saving || countSel === 0}
              onClick={createProbes}
              style={{ background: '#0891b2', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontWeight: 600, cursor: 'pointer' }}
            >
              {saving ? 'Criando...' : `➕ Monitorar ${countSel} ONU(s) como Probe`}
            </button>
          </div>
        </div>
      </div>
    </FloatingModal>
  )
}
