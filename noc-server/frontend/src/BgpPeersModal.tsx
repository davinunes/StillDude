import { useEffect, useState } from 'react'

interface BgpPeer {
  peer_ip: string
  remote_as: number
  as_name?: string
  state: number
  state_label: string
  uptime_s: number
  oid: string
}

interface Props {
  deviceId: number
  deviceName: string
  deviceIp: string
  onClose: () => void
  onCreated?: () => void
}

function fmtUptime(sec: number): string {
  if (!sec || sec <= 0) return '-'
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m ${sec % 60}s`
}

export function BgpPeersModal({ deviceId, deviceName, deviceIp, onClose, onCreated }: Props) {
  const [peers, setPeers] = useState<BgpPeer[]>([])
  const [selected, setSelected] = useState<Record<string, boolean>>({})
  const [names, setNames] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const runScan = () => {
    setLoading(true)
    setErr(null)
    setMsg(null)
    fetch(`/api/devices/${deviceId}/bgp-scan`, { method: 'POST' })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Falha ao consultar BGP4-MIB via SNMP')
        return d
      })
      .then((d) => {
        const list: BgpPeer[] = Array.isArray(d.peers) ? d.peers : []
        setPeers(list)
        const sel: Record<string, boolean> = {}
        const nms: Record<string, string> = {}
        for (const p of list) {
          sel[p.peer_ip] = p.state === 6
          const shortOwner = p.as_name ? p.as_name.split(/\s+/).slice(0, 3).join(' ') : ''
          nms[p.peer_ip] = shortOwner
            ? `Peer ${shortOwner} (AS${p.remote_as})`
            : `Peer ${p.peer_ip}${p.remote_as ? ` (AS${p.remote_as})` : ''}`
        }
        setSelected(sel)
        setNames(nms)
      })
      .catch((e: Error) => setErr(e.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    runScan()
  }, [deviceId])

  const createProbes = async () => {
    const chosen = peers.filter((p) => selected[p.peer_ip])
    if (chosen.length === 0) return
    setSaving(true)
    setErr(null)
    setMsg(null)
    let created = 0
    for (const p of chosen) {
      const pName = (names[p.peer_ip] || `Peer ${p.peer_ip}`).trim()
      const cfg = {
        oid: p.oid,
        operator: 'eq',
        expected: '6',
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
            interval_s: 15,
            config_json: JSON.stringify(cfg)
          })
        })
        const data = await res.json().catch(() => ({}))
        let probeId = data?.id
        if (!res.ok) {
          // Caso já exista probe com mesmo nome, tenta localizar pelo nome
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
    setMsg(`✓ ${created} probe(s) de Peer BGP (state == 6) criada(s) e vinculada(s)!`)
    onCreated?.()
  }

  const countSel = peers.filter((p) => selected[p.peer_ip]).length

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
          width: 820,
          maxWidth: '96vw',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          color: 'var(--noc-text, #e2e8f0)',
          fontSize: 12
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div>
            <strong style={{ fontSize: 15, color: '#38bdf8' }}>🤝 Scan Peers BGP (Huawei / MikroTik) — {deviceName}</strong>
            <span style={{ marginLeft: 8, fontSize: 11, color: '#94a3b8', fontFamily: 'JetBrains Mono, monospace' }}>{deviceIp}</span>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 18 }}>✕</button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: '#94a3b8' }}>
            Consulta <code>BGP4-MIB (.1.3.6.1.2.1.15.3.1.2)</code> e cria probes <code>state == 6 (Established)</code>.
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button onClick={runScan} disabled={loading} style={{ background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 6, padding: '4px 10px', fontSize: 11, cursor: 'pointer' }}>
              {loading ? 'Escaneando...' : '↻ Re-escanear'}
            </button>
            <button
              onClick={() => {
                const next: Record<string, boolean> = {}
                for (const p of peers) next[p.peer_ip] = true
                setSelected(next)
              }}
              style={{ background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 6, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
            >
              Todos
            </button>
            <button
              onClick={() => {
                const next: Record<string, boolean> = {}
                for (const p of peers) next[p.peer_ip] = p.state === 6
                setSelected(next)
              }}
              style={{ background: '#1e293b', color: '#86efac', border: '1px solid #334155', borderRadius: 6, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
            >
              Só Established
            </button>
          </div>
        </div>

        {err && <div style={{ color: '#f87171', marginBottom: 8 }}>{err}</div>}
        {msg && <div style={{ color: '#34d399', marginBottom: 8, fontWeight: 600 }}>{msg}</div>}

        <div style={{ flex: 1, overflow: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8 }}>
          {loading ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Consultando tabela BGP via SNMP...</div>
          ) : peers.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>Nenhum peer BGP encontrado na BGP4-MIB (.1.3.6.1.2.1.15.3.1.2).</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
              <thead>
                <tr style={{ background: 'rgba(15, 23, 42, 0.9)', color: '#94a3b8', textAlign: 'left', position: 'sticky', top: 0 }}>
                  <th style={{ padding: '7px 8px', width: 28 }}></th>
                  <th style={{ padding: '7px 8px' }}>Peer IP</th>
                  <th style={{ padding: '7px 8px' }}>AS Remoto</th>
                  <th style={{ padding: '7px 8px' }}>Estado</th>
                  <th style={{ padding: '7px 8px' }}>Uptime</th>
                  <th style={{ padding: '7px 8px' }}>Nome do Serviço (Probe)</th>
                </tr>
              </thead>
              <tbody>
                {peers.map((p) => (
                  <tr key={p.peer_ip} style={{ borderBottom: '1px solid var(--noc-border, #1e293b)' }}>
                    <td style={{ padding: '5px 8px' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(selected[p.peer_ip])}
                        onChange={(e) => setSelected((prev) => ({ ...prev, [p.peer_ip]: e.target.checked }))}
                      />
                    </td>
                    <td style={{ padding: '5px 8px', fontFamily: 'JetBrains Mono, monospace', color: '#93c5fd' }}>{p.peer_ip}</td>
                    <td style={{ padding: '5px 8px' }}>
                      <div style={{ fontWeight: 600 }}>{p.remote_as ? `AS${p.remote_as}` : '-'}</div>
                      {p.as_name && <div style={{ fontSize: 10, color: '#94a3b8', maxWidth: 190, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={p.as_name}>{p.as_name}</div>}
                    </td>
                    <td style={{ padding: '5px 8px' }}>
                      <span
                        style={{
                          padding: '1px 6px',
                          borderRadius: 4,
                          fontSize: 10.5,
                          fontWeight: 600,
                          background: p.state === 6 ? '#14532d' : '#450a0a',
                          color: p.state === 6 ? '#86efac' : '#fca5a5'
                        }}
                      >
                        {p.state} · {p.state_label}
                      </span>
                    </td>
                    <td style={{ padding: '5px 8px', color: '#94a3b8' }}>{fmtUptime(p.uptime_s)}</td>
                    <td style={{ padding: '5px 8px' }}>
                      <input
                        value={names[p.peer_ip] || ''}
                        onChange={(e) => setNames((prev) => ({ ...prev, [p.peer_ip]: e.target.value }))}
                        style={{
                          width: '100%',
                          background: 'var(--noc-input, #0f172a)',
                          color: 'var(--noc-text, #e2e8f0)',
                          border: '1px solid var(--noc-border, #334155)',
                          borderRadius: 5,
                          padding: '3px 6px',
                          fontSize: 11,
                          boxSizing: 'border-box'
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button onClick={onClose} style={{ background: '#1e293b', color: '#94a3b8', border: '1px solid #334155', borderRadius: 6, padding: '6px 12px', cursor: 'pointer' }}>
            Fechar
          </button>
          <button
            disabled={saving || countSel === 0}
            onClick={createProbes}
            style={{ background: '#0f766e', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontWeight: 600, cursor: 'pointer' }}
          >
            {saving ? 'Criando...' : `➕ Criar ${countSel} Probe(s) & Vincular ao Router`}
          </button>
        </div>
      </div>
    </div>
  )
}
