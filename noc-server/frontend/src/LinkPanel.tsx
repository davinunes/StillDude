import { useEffect, useState } from 'react'
import { SearchSelect } from './SearchSelect'
import { NotesBox } from './NotesBox'

interface LinkItem {
  id: number
  master_device_id?: number | null
  slave_device_id?: number | null
  src_if_index?: number
  src_if_name: string
  dst_if_name: string
  link_type?: string
  speed_mbps: number
  curve_offset: number
  ddm_enabled?: boolean
  ddm_vendor?: string
  rx_bps: number
  tx_bps: number
  lag_id?: number | null
  lag_name?: string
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
  link: LinkItem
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

export function LinkPanel({ link, onClose, onChanged }: Props) {
  const [ifName, setIfName] = useState(link.src_if_name)
  const [dstIfName, setDstIfName] = useState(link.dst_if_name || '')
  const [ifIndex, setIfIndex] = useState<number>(link.src_if_index || 0)
  const [masterDevId, setMasterDevId] = useState<number>(link.master_device_id || 0)
  const [slaveDevId, setSlaveDevId] = useState<number>(link.slave_device_id || 0)
  const [speed, setSpeed] = useState(link.speed_mbps)
  const [curve, setCurve] = useState(link.curve_offset)
  const [linkType, setLinkType] = useState(link.link_type || 'fiber')
  const [ddmEnabled, setDdmEnabled] = useState(Boolean(link.ddm_enabled))
  const [ddmVendor, setDdmVendor] = useState(link.ddm_vendor || 'auto')
  const [devices, setDevices] = useState<DeviceOpt[]>([])
  const [interfaces, setInterfaces] = useState<DiscoveredIf[]>([])
  const [slaveInterfaces, setSlaveInterfaces] = useState<DiscoveredIf[]>([])
  const [sortBy, setSortBy] = useState<'name' | 'id'>('name')
  const [loadingIfs, setLoadingIfs] = useState(false)
  const [loadingSlaveIfs, setLoadingSlaveIfs] = useState(false)
  const [errMsg, setErrMsg] = useState<string | null>(null)

  useEffect(() => {
    setIfName(link.src_if_name)
    setDstIfName(link.dst_if_name || '')
    setIfIndex(link.src_if_index || 0)
    setMasterDevId(link.master_device_id || 0)
    setSlaveDevId(link.slave_device_id || 0)
    setSpeed(link.speed_mbps)
    setCurve(link.curve_offset)
    setLinkType(link.link_type || 'fiber')
    setDdmEnabled(Boolean(link.ddm_enabled))
    setDdmVendor(link.ddm_vendor || 'auto')
    setInterfaces([])
    setSlaveInterfaces([])
    setErrMsg(null)
  }, [link.id, link.src_if_name, link.dst_if_name, link.src_if_index, link.master_device_id, link.slave_device_id, link.speed_mbps, link.curve_offset, link.link_type, link.ddm_enabled, link.ddm_vendor])

  useEffect(() => {
    fetch('/api/devices')
      .then((r) => r.json())
      .then((list: DeviceOpt[]) => setDevices(list || []))
      .catch(() => {})
  }, [])

  const sortList = (list: DiscoveredIf[]) => {
    const copy = [...list]
    if (sortBy === 'id') copy.sort((a, b) => a.if_index - b.if_index)
    else copy.sort((a, b) => a.name.localeCompare(b.name))
    return copy
  }

  const discoverInterfaces = (devId: number, isSlave: boolean) => {
    if (!devId) return
    if (isSlave) setLoadingSlaveIfs(true)
    else setLoadingIfs(true)
    setErrMsg(null)
    fetch(`/api/devices/${devId}/interfaces`)
      .then(async (r) => {
        if (!r.ok) {
          const t = await r.json().catch(() => ({}))
          throw new Error(t.error || 'Falha na descoberta SNMP')
        }
        return r.json()
      })
      .then((list: DiscoveredIf[]) => {
        if (isSlave) setSlaveInterfaces(list)
        else setInterfaces(list)
        if (list.length === 0) setErrMsg('Nenhuma interface retornada via SNMP')
      })
      .catch((e: Error) => setErrMsg(e.message))
      .finally(() => {
        if (isSlave) setLoadingSlaveIfs(false)
        else setLoadingIfs(false)
      })
  }

  const save = () => {
    fetch(`/api/links/${link.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        src_if_name: ifName,
        dst_if_name: dstIfName,
        src_if_index: ifIndex,
        master_device_id: masterDevId || null,
        slave_device_id: slaveDevId || null,
        link_type: linkType,
        speed_mbps: speed,
        curve_offset: curve,
        ddm_enabled: ddmEnabled,
        ddm_vendor: ddmVendor
      })
    }).then(() => onChanged())
  }

  const remove = () => {
    if (!window.confirm('Remover este cabo/link?')) return
    fetch(`/api/links/${link.id}`, { method: 'DELETE' }).then(() => {
      onClose()
      onChanged()
    })
  }

  const sortedMaster = sortList(interfaces)
  const sortedSlave = sortList(slaveInterfaces)

  return (
    <aside style={{ width: 340, background: 'var(--noc-panel, #0b1220)', borderLeft: '1px solid var(--noc-border, #1e293b)', padding: 14, fontSize: 12, color: 'var(--noc-text, #e2e8f0)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <strong style={{ fontSize: 14, color: '#38bdf8' }}>Propriedades do Link</strong>
        <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 16 }}>✕</button>
      </div>

      {link.lag_id && (
        <div style={{ marginBottom: 10, padding: '6px 8px', borderRadius: 6, background: 'rgba(168, 85, 247, 0.14)', border: '1px solid #a855f7', fontSize: 11, color: '#e9d5ff' }}>
          Membro do LAG: <strong>{link.lag_name || 'LAG'}</strong>
        </div>
      )}

      {(interfaces.length > 0 || slaveInterfaces.length > 0) && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginBottom: 6, fontSize: 11 }}>
          <span style={{ color: 'var(--noc-muted, #94a3b8)' }}>Ordenar:</span>
          <button onClick={() => setSortBy('name')} style={{ background: sortBy === 'name' ? '#1d4ed8' : 'transparent', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 4, padding: '1px 6px', fontSize: 10, cursor: 'pointer' }}>A-Z</button>
          <button onClick={() => setSortBy('id')} style={{ background: sortBy === 'id' ? '#1d4ed8' : 'transparent', color: 'var(--noc-text, #e2e8f0)', border: '1px solid var(--noc-border, #334155)', borderRadius: 4, padding: '1px 6px', fontSize: 10, cursor: 'pointer' }}>SNMP ID</button>
        </div>
      )}

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Dispositivo Master (Origem - Coleta SNMP)</label>
      <SearchSelect
        value={masterDevId}
        placeholder="Selecione um dispositivo..."
        options={devices.map((d) => ({ value: d.id, label: `${d.name} (${d.primary_ip})` }))}
        onChange={(v) => {
          setMasterDevId(Number(v))
          setInterfaces([])
        }}
      />
      <button disabled={!masterDevId || loadingIfs} onClick={() => discoverInterfaces(masterDevId, false)} style={{ marginTop: 6, width: '100%', background: '#1e293b', color: '#93c5fd', border: '1px solid #334155', borderRadius: 6, padding: '5px 8px', fontSize: 11, cursor: 'pointer' }}>
        {loadingIfs ? 'Consultando SNMP...' : 'Descobrir Interfaces Master (SNMP)'}
      </button>

      {sortedMaster.length > 0 && (
        <div style={{ marginTop: 6 }}>
          <SearchSelect
            value={ifIndex}
            placeholder={`Escolha a interface Master (${sortedMaster.length})...`}
            options={sortedMaster.map((it) => ({
              value: it.if_index,
              label: `${it.name} (${it.speed_mbps}M) • ${it.status.toUpperCase()}`,
              color: it.status === 'up' ? '#22c55e' : '#ef4444'
            }))}
            onChange={(v) => {
              const idx = Number(v)
              const found = sortedMaster.find((it) => it.if_index === idx)
              if (found) {
                setIfIndex(found.if_index)
                setIfName(found.name)
                if (found.speed_mbps > 0) setSpeed(found.speed_mbps)
              }
            }}
          />
        </div>
      )}

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 12, marginBottom: 4 }}>Dispositivo Slave (Destino - Descoberta)</label>
      <SearchSelect
        value={slaveDevId}
        placeholder="Opcional: selecione o destino..."
        options={devices.map((d) => ({ value: d.id, label: `${d.name} (${d.primary_ip})` }))}
        onChange={(v) => {
          setSlaveDevId(Number(v))
          setSlaveInterfaces([])
        }}
      />
      <button disabled={!slaveDevId || loadingSlaveIfs} onClick={() => discoverInterfaces(slaveDevId, true)} style={{ marginTop: 6, width: '100%', background: '#1e293b', color: '#86efac', border: '1px solid #334155', borderRadius: 6, padding: '5px 8px', fontSize: 11, cursor: 'pointer' }}>
        {loadingSlaveIfs ? 'Consultando SNMP...' : 'Descobrir Interfaces Slave (SNMP)'}
      </button>

      {sortedSlave.length > 0 && (
        <div style={{ marginTop: 6 }}>
          <SearchSelect
            value={dstIfName}
            placeholder={`Escolha a interface Slave (${sortedSlave.length})...`}
            options={sortedSlave.map((it) => ({
              value: it.name,
              label: `${it.name} (${it.speed_mbps}M) • ${it.status.toUpperCase()}`,
              color: it.status === 'up' ? '#22c55e' : '#ef4444'
            }))}
            onChange={(v) => setDstIfName(String(v))}
          />
        </div>
      )}

      {errMsg && <div style={{ marginTop: 6, fontSize: 11, color: '#f87171' }}>{errMsg}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
        <div>
          <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Interface Origem</label>
          <input style={inputStyle} value={ifName} onChange={(e) => setIfName(e.target.value)} placeholder="ex: sfp1" />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Interface Destino</label>
          <input style={inputStyle} value={dstIfName} onChange={(e) => setDstIfName(e.target.value)} placeholder="ex: eth1" />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
        <div>
          <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Velocidade (Mbps)</label>
          <input type="number" style={inputStyle} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginBottom: 4 }}>Tipo de Meio</label>
          <select style={inputStyle} value={linkType} onChange={(e) => setLinkType(e.target.value)}>
            <option value="fiber">Fibra Óptica</option>
            <option value="utp">Ethernet (UTP)</option>
            <option value="wireless">Wireless / Rádio</option>
          </select>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, cursor: 'pointer' }}>
          <input type="checkbox" checked={ddmEnabled} onChange={(e) => setDdmEnabled(e.target.checked)} />
          Sinal Óptico (DDM)
        </label>
        {ddmEnabled && (
          <select style={{ ...inputStyle, width: 130 }} value={ddmVendor} onChange={(e) => setDdmVendor(e.target.value)}>
            <option value="auto">Auto</option>
            <option value="mikrotik">MikroTik</option>
            <option value="huawei">Huawei</option>
            <option value="cisco">Cisco</option>
            <option value="datacom">Datacom</option>
            <option value="zte">ZTE</option>
          </select>
        )}
      </div>

      <label style={{ display: 'block', fontSize: 11, color: 'var(--noc-muted, #94a3b8)', marginTop: 10, marginBottom: 4 }}>
        Curva Bezier (offset: {curve})
      </label>
      <input type="range" min={-120} max={120} step={5} value={curve} onChange={(e) => setCurve(Number(e.target.value))} style={{ width: '100%' }} />

      <button onClick={save} style={{ marginTop: 14, width: '100%', background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
        Aplicar no Link
      </button>
      <button
        onClick={() => fetch(`/api/links/${link.id}/swap`, { method: 'POST' }).then(() => onChanged())}
        style={{ marginTop: 8, width: '100%', background: 'var(--noc-input, #0f172a)', color: '#93c5fd', border: '1px solid var(--noc-border, #334155)', borderRadius: 6, padding: '7px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
      >
        ⇄ Inverter Pontas (Origem ↔ Destino)
      </button>
      <button onClick={remove} style={{ marginTop: 8, width: '100%', background: '#3f151d', color: '#fca5a5', border: '1px solid #7f1d1d', borderRadius: 6, padding: '7px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
        Excluir Link
      </button>

      <NotesBox entityType="link" entityId={link.id} />
    </aside>
  )
}
