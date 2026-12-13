import { useEffect, useState } from 'react'

interface OnuEntry {
  index: string
  slot: number
  pon: number
  onu_id: number
  name: string
  serial: string
  mac: string
  status_raw: number
  online: boolean
  status_oid: string
}

interface Props {
  deviceId: number
  deviceName: string
  deviceIp: string
  onClose: () => void
  onCreated?: () => void
}

export function OnuScanModal({ deviceId, deviceName, deviceIp, onClose, onCreated }: Props) {
  const [onus, setOnus] = useState<OnuEntry[]>([])
  const [selected, setSelected] = useState<Record<string, boolean>>({})
  const [ponFilter, setPonFilter] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const runScan = () => {
    setLoading(true)
    setErr(null)
    setMsg(null)
    fetch(`/api/devices/${deviceId}/onu-scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driver: 'fiberhome' })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Falha ao consultar ONUs via SNMP')
        return d
      })
      .then((d) => {
        const list: OnuEntry[] = Array.isArray(d.onus) ? d.onus : []
        setOnus(list)
        setSelected({})
      })
      .catch((e: Error) => setErr(e.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    runScan()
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
        expected: '1',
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
    <div
      style={{ position: 'fixed', inset: 0, background: 'rgba(2, 6, 23, 0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 145 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        style={{
          background: 'var(--noc-panel, #0b1220)',
          border: '1px solid var(--noc-border, #334155)',
          borderRadius: 12,
          padding: 18,
          width: 920,
          maxWidth: '96vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          color: 'var(--noc-text, #e2e8f0)',
          fontSize: 12
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div>
            <strong style={{ fontSize: 15, color: '#22d3ee' }}>📡 Busca de ONUs (Fiberhome PON) — {deviceName}</strong>
            <span style={{ marginLeft: 8, fontSize: 11, color: '#94a3b8', fontFamily: 'JetBrains Mono, monospace' }}>{deviceIp}</span>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 18 }}>✕</button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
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
            style={{ flex: '1 1 220px', background: 'var(--noc-input, #0f172a)', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '5px 8px', fontSize: 11.5 }}
          />
          <button onClick={runScan} disabled={loading} style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 6, padding: '5px 10px', fontSize: 11, cursor: 'pointer' }}>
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

        {err && <div style={{ color: '#f87171', marginBottom: 8 }}>{err}</div>}
        {msg && <div style={{ color: '#34d399', marginBottom: 8, fontWeight: 600 }}>{msg}</div>}

        <div style={{ flex: 1, overflow: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8 }}>
          {loading ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Consultando authOnuListTable (FIBERHOME-OLT-COMMON-MIB) via SNMP...</div>
          ) : filtered.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Nenhuma ONU encontrada.</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
              <thead>
                <tr style={{ background: 'rgba(15, 23, 42, 0.9)', color: '#94a3b8', textAlign: 'left', position: 'sticky', top: 0 }}>
                  <th style={{ padding: '7px 8px', width: 28 }}></th>
                  <th style={{ padding: '7px 8px' }}>Slot/PON/ID</th>
                  <th style={{ padding: '7px 8px' }}>Nome</th>
                  <th style={{ padding: '7px 8px' }}>Serial / LOID</th>
                  <th style={{ padding: '7px 8px' }}>MAC</th>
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
                      {o.slot}/{o.pon}/{o.onu_id}
                    </td>
                    <td style={{ padding: '5px 8px' }}>{o.name || '-'}</td>
                    <td style={{ padding: '5px 8px', fontFamily: 'JetBrains Mono, monospace', color: '#cbd5e1' }}>{o.serial || '-'}</td>
                    <td style={{ padding: '5px 8px', fontFamily: 'JetBrains Mono, monospace', color: '#94a3b8' }}>{o.mac || '-'}</td>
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
    </div>
  )
}
