import { useState } from 'react'
import { FloatingModal } from './FloatingModal'

interface WalkRow {
  oid: string
  type: string
  value: string
  raw_value?: string
}

interface Props {
  deviceId: number
  deviceName: string
  deviceIp: string
  onClose: () => void
  onServiceCreated?: () => void
}

const PRESETS = [
  { label: 'System', oid: '.1.3.6.1.2.1.1' },
  { label: 'Interfaces', oid: '.1.3.6.1.2.1.2.2.1' },
  { label: 'CPU Load', oid: '.1.3.6.1.2.1.25.3.3.1.2' },
  { label: 'MikroTik Health', oid: '.1.3.6.1.4.1.14988.1.1.3' },
  { label: 'IP Addresses', oid: '.1.3.6.1.2.1.4.20' },
  { label: 'Raiz MIB-2', oid: '.1.3.6.1.2.1' }
]

const inputStyle: React.CSSProperties = {
  background: 'var(--noc-input, #0f172a)',
  color: 'var(--noc-text, #e2e8f0)',
  border: '1px solid var(--noc-border, #334155)',
  borderRadius: 6,
  padding: '6px 8px',
  fontSize: 12,
  boxSizing: 'border-box'
}

export function SnmpWalkModal({ deviceId, deviceName, deviceIp, onClose, onServiceCreated }: Props) {
  const [oidInput, setOidInput] = useState('.1.3.6.1.2.1.1')
  const [rows, setRows] = useState<WalkRow[]>([])
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errMsg, setErrMsg] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [rawMode, setRawMode] = useState(false)
  const [convertingRow, setConvertingRow] = useState<WalkRow | null>(null)
  const [svcName, setSvcName] = useState('')
  const [svcOp, setSvcOp] = useState('exists')
  const [svcExpected, setSvcExpected] = useState('')
  const [svcScale, setSvcScale] = useState(1)
  const [svcUnit, setSvcUnit] = useState('')
  const [bindDevice, setBindDevice] = useState(true)
  const [svcMsg, setSvcMsg] = useState<string | null>(null)

  const runWalk = (targetOid = oidInput) => {
    setLoading(true)
    setErrMsg(null)
    setTruncated(false)
    fetch(`/api/devices/${deviceId}/snmp-walk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oid: targetOid.trim() || '.1.3.6.1.2.1.1', max_rows: 600 })
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || 'Falha no SNMP Walk')
        return d
      })
      .then((d) => {
        setRows(Array.isArray(d.rows) ? d.rows : [])
        setTruncated(Boolean(d.truncated))
      })
      .catch((e: Error) => setErrMsg(e.message))
      .finally(() => setLoading(false))
  }

  const openConvert = (row: WalkRow) => {
    setConvertingRow(row)
    setSvcName(`SNMP ${row.oid.split('.').slice(-2).join('.')}`)
    setSvcOp('exists')
    setSvcExpected('')
    setSvcScale(1)
    setSvcUnit('')
    setBindDevice(true)
    setSvcMsg(null)
  }

  const createService = async () => {
    if (!convertingRow || !svcName.trim()) return
    setSvcMsg(null)
    const cfg = {
      oid: convertingRow.oid,
      operator: svcOp,
      expected: svcExpected.trim(),
      scale: Number(svcScale) || 1,
      unit: svcUnit.trim(),
      timeout_ms: 2000
    }
    const res = await fetch('/api/probes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: svcName.trim(),
        probe_type: 'snmp',
        interval_s: 15,
        config_json: JSON.stringify(cfg)
      })
    })
    const created = await res.json().catch(() => ({}))
    if (!res.ok) {
      setSvcMsg(`Erro: ${created.error || 'falha ao criar serviço'}`)
      return
    }
    if (bindDevice && created?.id) {
      await fetch(`/api/devices/${deviceId}/probes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ probe_id: created.id })
      }).catch(() => {})
    }
    setSvcMsg('✓ Serviço criado' + (bindDevice ? ' e vinculado ao dispositivo!' : '!'))
    onServiceCreated?.()
    setTimeout(() => setConvertingRow(null), 900)
  }

  const q = search.trim().toLowerCase()
  const filtered = q
    ? rows.filter((r) => `${r.oid} ${r.type} ${r.value} ${r.raw_value || ''}`.toLowerCase().includes(q))
    : rows

  const downloadWalk = () => {
    if (filtered.length === 0) return
    const lines = filtered.map((r) => `${r.oid} = ${r.type}: ${rawMode ? (r.raw_value ?? r.value) : r.value}`)
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const safeName = `${deviceName || 'device'}_${deviceIp || 'ip'}`.replace(/[^a-zA-Z0-9._-]+/g, '_')
    a.href = url
    a.download = `snmpwalk_${safeName}.txt`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  return (
    <FloatingModal
      title={`🔎 SNMP Walk — ${deviceName} (${deviceIp})`}
      titleColor="#38bdf8"
      initialWidth={980}
      initialHeight={660}
      minWidth={560}
      minHeight={380}
      zIndex={140}
      onClose={onClose}
    >
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', height: '100%', boxSizing: 'border-box', color: 'var(--noc-text, #e2e8f0)', fontSize: 12 }}>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          {PRESETS.map((pr) => (
            <button
              key={pr.oid}
              onClick={() => {
                setOidInput(pr.oid)
                runWalk(pr.oid)
              }}
              style={{
                background: oidInput === pr.oid ? '#1e3a8a' : 'var(--noc-input, #0f172a)',
                color: '#93c5fd',
                border: '1px solid var(--noc-border, #334155)',
                borderRadius: 6,
                padding: '4px 8px',
                fontSize: 11,
                cursor: 'pointer'
              }}
            >
              {pr.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <input
            value={oidInput}
            onChange={(e) => setOidInput(e.target.value)}
            placeholder="OID parcial ou completo (ex: .1.3.6.1.2.1.1)"
            style={{ ...inputStyle, flex: '1 1 240px', fontFamily: 'JetBrains Mono, monospace' }}
          />
          <button
            disabled={loading}
            onClick={() => runWalk()}
            style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 14px', fontWeight: 600, cursor: 'pointer' }}
          >
            {loading ? 'Consultando...' : '▶ Executar Walk'}
          </button>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar nos resultados (OID ou valor)..."
            style={{ ...inputStyle, flex: '1 1 200px' }}
          />
          <button
            type="button"
            onClick={() => setRawMode((v) => !v)}
            title="Alternar exibição entre texto ASCII legível e valor bruto"
            style={{
              background: rawMode ? '#3b0764' : 'var(--noc-input, #0f172a)',
              color: rawMode ? '#e9d5ff' : '#93c5fd',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 6,
              padding: '6px 10px',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap'
            }}
          >
            {rawMode ? '🔢 Bruto' : '🔤 ASCII'}
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={downloadWalk}
            title="Baixar resultado exibido em arquivo .txt"
            style={{
              background: 'var(--noc-input, #0f172a)',
              color: filtered.length === 0 ? '#64748b' : '#4ade80',
              border: '1px solid var(--noc-border, #334155)',
              borderRadius: 6,
              padding: '6px 10px',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: filtered.length === 0 ? 'not-allowed' : 'pointer',
              whiteSpace: 'nowrap'
            }}
          >
            ⬇️ Baixar (.txt)
          </button>
        </div>

        {errMsg && <div style={{ color: '#f87171', fontSize: 11.5, marginBottom: 6 }}>{errMsg}</div>}
        {truncated && (
          <div style={{ color: '#fbbf24', fontSize: 11, marginBottom: 6 }}>
            Exibindo os primeiros 600 OIDs retornados. Especifique um OID mais profundo para refinar.
          </div>
        )}

        {convertingRow && (
          <div style={{ marginBottom: 10, padding: 10, borderRadius: 8, background: 'rgba(29, 78, 216, 0.14)', border: '1px solid #3b82f6' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <strong style={{ color: '#93c5fd' }}>➕ Converter OID em Serviço: {convertingRow.oid}</strong>
              <button onClick={() => setConvertingRow(null)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>✕</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 0.8fr 0.6fr 0.6fr', gap: 6 }}>
              <input style={inputStyle} value={svcName} onChange={(e) => setSvcName(e.target.value)} placeholder="Nome do Serviço" />
              <select style={inputStyle} value={svcOp} onChange={(e) => setSvcOp(e.target.value)}>
                <option value="exists">Responde (Qualquer)</option>
                <option value="lt">Menor que (&lt;)</option>
                <option value="le">Menor/Igual (&lt;=)</option>
                <option value="gt">Maior que (&gt;)</option>
                <option value="ge">Maior/Igual (&gt;=)</option>
                <option value="eq">Igual (==)</option>
                <option value="ne">Diferente (!=)</option>
                <option value="contains">Contém</option>
              </select>
              <input style={inputStyle} disabled={svcOp === 'exists'} value={svcExpected} onChange={(e) => setSvcExpected(e.target.value)} placeholder="Limite" />
              <input type="number" step="any" style={inputStyle} value={svcScale} onChange={(e) => setSvcScale(Number(e.target.value))} title="Escala" placeholder="Escala" />
              <input style={inputStyle} value={svcUnit} onChange={(e) => setSvcUnit(e.target.value)} placeholder="Unid (%, °C)" />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, cursor: 'pointer' }}>
                <input type="checkbox" checked={bindDevice} onChange={(e) => setBindDevice(e.target.checked)} />
                Vincular automaticamente a {deviceName}
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {svcMsg && <span style={{ fontSize: 11, color: svcMsg.startsWith('Erro') ? '#f87171' : '#34d399', fontWeight: 600 }}>{svcMsg}</span>}
                <button onClick={createService} style={{ background: '#0f766e', color: '#fff', border: 'none', borderRadius: 6, padding: '5px 12px', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}>
                  Salvar Serviço
                </button>
              </div>
            </div>
          </div>
        )}

        <div style={{ flex: 1, overflow: 'auto', border: '1px solid var(--noc-border, #1e293b)', borderRadius: 8 }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>
              {loading ? 'Consultando dispositivo via SNMP...' : 'Clique em "▶ Executar Walk" ou escolha um preset acima.'}
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
              <thead>
                <tr style={{ background: 'rgba(15, 23, 42, 0.9)', color: '#94a3b8', textAlign: 'left', position: 'sticky', top: 0 }}>
                  <th style={{ padding: '7px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>OID</th>
                  <th style={{ padding: '7px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Tipo</th>
                  <th style={{ padding: '7px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)' }}>Valor</th>
                  <th style={{ padding: '7px 10px', borderBottom: '1px solid var(--noc-border, #1e293b)', textAlign: 'right' }}>Ação</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r, idx) => (
                  <tr key={`${r.oid}-${idx}`} style={{ borderBottom: '1px solid var(--noc-border, #1e293b)' }}>
                    <td style={{ padding: '5px 10px', fontFamily: 'JetBrains Mono, monospace', fontSize: 11, color: '#93c5fd' }}>{r.oid}</td>
                    <td style={{ padding: '5px 10px', color: '#94a3b8', whiteSpace: 'nowrap' }}>{r.type}</td>
                    <td style={{ padding: '5px 10px', wordBreak: 'break-word', maxWidth: 340, fontFamily: rawMode ? 'JetBrains Mono, monospace' : undefined }}>
                      {rawMode ? (r.raw_value ?? r.value) : r.value}
                    </td>
                    <td style={{ padding: '5px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        onClick={() => openConvert(r)}
                        style={{ background: '#1e293b', color: '#86efac', border: '1px solid #334155', borderRadius: 5, padding: '3px 8px', fontSize: 10.5, cursor: 'pointer', fontWeight: 600 }}
                      >
                        ➕ Virar Serviço
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </FloatingModal>
  )
}
