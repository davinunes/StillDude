import { useEffect, useState } from 'react'

export interface LagItem {
  id: number
  name: string
  color: string
  master_device_id?: number | null
  if_index: number
  if_name: string
  rx_bps: number
  tx_bps: number
}

interface DeviceOpt {
  id: number
  name: string
  primary_ip: string
}

interface DiscoveredIf {
  if_index: number
  name: string
  speed_mbps: number
  status: string
}

interface Props {
  lag: LagItem
  onClose: () => void
  onChanged: () => void
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: 'var(--noc-input, #0f172a)',
  color: 'var(--noc-text, #e2e8f0)',
  border: '1px solid var(--noc-border, #334155)',
  borderRadius: 6,
  padding: '6px 8px',
  fontSize: 12,
  boxSizing: 'border-box'
}

export function LagPanel({ lag, onClose, onChanged }: Props) {
  const [name, setName] = useState(lag.name)
  const [color, setColor] = useState(lag.color || '#a855f7')
  const [masterDevId, setMasterDevId] = useState<number>(lag.master_device_id || 0)
  const [ifIndex, setIfIndex] = useState<number>(lag.if_index || 0)
  const [ifName, setIfName] = useState(lag.if_name || '')
  const [devices, setDevices] = useState<DeviceOpt[]>([])
  const [interfaces, setInterfaces] = useState<DiscoveredIf[]>([])
  const [loadingIfs, setLoadingIfs] = useState(false)
  const [errMsg, setErrMsg] = useState<string | null>(null)

  useEffect(() => {
    setName(lag.name)
    setColor(lag.color || '#a855f7')
    setMasterDevId(lag.master_device_id || 0)
    setIfIndex(lag.if_index || 0)
    setIfName(lag.if_name || '')
    setInterfaces([])
    setErrMsg(null)
  }, [lag.id, lag.name, lag.color, lag.master_device_id, lag.if_index, lag.if_name])

  useEffect(() => {
    fetch('/api/devices').then((r) => r.json()).then((d: DeviceOpt[]) => setDevices(d || [])).catch(() => {})
  }, [])

  const discoverInterfaces = () => {
    if (!masterDevId) return
    setLoadingIfs(true)
    setErrMsg(null)
    fetch(`/api/devices/${masterDevId}/interfaces`)
      .then(async (r) => {
        if (!r.ok) {
          const t = await r.json().catch(() => ({}))
          throw new Error(t.error || 'Falha SNMP')
        }
        return r.json()
      })
      .then((list: DiscoveredIf[]) => {
        list.sort((a, b) => a.name.localeCompare(b.name))
        setInterfaces(list)
      })
      .catch((e: Error) => setErrMsg(e.message))
      .finally(() => setLoadingIfs(false))
  }

  const save = () => {
    fetch(`/api/lags/${lag.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        color,
        master_device_id: masterDevId || null,
        if_index: ifIndex,
        if_name: ifName
      })
    }).then(() => onChanged())
  }

  const remove = () => {
    if (!window.confirm(`Desfazer LAG "${lag.name}"?`)) return
    fetch(`/api/lags/${lag.id}`, { method: 'DELETE' }).then(() => {
      onClose()
      onChanged()
    })
  }

  return (
    <aside style={{ width: 325, background: 'var(--noc-panel, #0b1220)', borderLeft: '1px solid var(--noc-border, #1e293b)', padding: 14, fontSize: 12, color: 'var(--noc-text, #e2e8f0)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <strong style={{ fontSize: 14, color: '#c084fc' }}>Link Agregado (LAG)</strong>
        <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
      </div>

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Nome do LAG</label>
      <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} />

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 10, marginBottom: 4 }}>Cor de Destaque</label>
      <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 60, height: 28, border: 'none', background: 'none', cursor: 'pointer' }} />

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 10, marginBottom: 4 }}>Dispositivo Master (SNMP da Interface Agregada)</label>
      <select style={inputStyle} value={masterDevId} onChange={(e) => { setMasterDevId(Number(e.target.value)); setInterfaces([]) }}>
        <option value={0}>Selecione um dispositivo...</option>
        {devices.map((d) => (
          <option key={d.id} value={d.id}>{d.name} ({d.primary_ip})</option>
        ))}
      </select>

      <button disabled={!masterDevId || loadingIfs} onClick={discoverInterfaces} style={{ marginTop: 6, width: '100%', background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 6, padding: '5px 8px', fontSize: 11, cursor: 'pointer' }}>
        {loadingIfs ? 'Consultando SNMP...' : 'Descobrir Interfaces (SNMP)'}
      </button>

      {errMsg && <div style={{ marginTop: 6, fontSize: 11, color: '#f87171' }}>{errMsg}</div>}

      {interfaces.length > 0 && (
        <>
          <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 8, marginBottom: 4 }}>Interface Lógica ({interfaces.length})</label>
          <select style={inputStyle} value={ifIndex} onChange={(e) => {
            const idx = Number(e.target.value)
            const found = interfaces.find((it) => it.if_index === idx)
            if (found) { setIfIndex(found.if_index); setIfName(found.name) }
          }}>
            <option value={0}>Escolha (ex: Eth-Trunk / bonding)...</option>
            {interfaces.map((it) => (
              <option key={it.if_index} value={it.if_index} style={{ color: it.status === 'up' ? '#22c55e' : '#ef4444' }}>
                {it.name} ({it.speed_mbps}M) • {it.status.toUpperCase()}
              </option>
            ))}
          </select>
        </>
      )}

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 10, marginBottom: 4 }}>Interface Lógica (Nome)</label>
      <input style={inputStyle} value={ifName} onChange={(e) => setIfName(e.target.value)} placeholder="ex: Eth-Trunk100" />

      <button onClick={save} style={{ marginTop: 14, width: '100%', background: '#7e22ce', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
        Salvar LAG
      </button>
      <button onClick={remove} style={{ marginTop: 8, width: '100%', background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 6, padding: '7px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
        Desfazer LAG
      </button>
    </aside>
  )
}
